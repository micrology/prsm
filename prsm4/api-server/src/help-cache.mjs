/**
 * SQLite-backed cache for PRSM Help Assistant Q&A.
 *
 * Cache key is the normalised standalone / reformulated search query (UNIQUE),
 * not the raw chat utterance. Follow-ups are rephrased before lookup/store so
 * keys stay meaningful. raw_question keeps what the user typed for the dashboard.
 *
 * Entries with outcome=insufficient_context are still stored (for the dashboard)
 * but are skipped on answer lookup so a failed retrieval is not replayed forever.
 *
 * Store failures are logged and must never break the user-facing request.
 *
 * Uses Node's built-in `node:sqlite` (DatabaseSync) so production does not need
 * the native npm `sqlite3` package or its glibc-linked prebuilds.
 */
import path from 'node:path'
import {fileURLToPath} from 'node:url'
import {DatabaseSync} from 'node:sqlite'

const DEFAULT_DB_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../helpCache.db')

/** @type {DatabaseSync | null} */
let db = null
/** @type {string | null} */
let dbPath = null

/**
 * Resolve HELP_CACHE_LOCATION to a SQLite file path.
 * Accepts a `.db` file path, or a legacy LevelDB directory path (appends `.db`).
 * @param {string | undefined} location
 * @returns {string}
 */
export function resolveHelpCachePath(location = process.env.HELP_CACHE_LOCATION) {
	if (!location) return DEFAULT_DB_PATH
	if (location.endsWith('.db') || location.endsWith('.sqlite') || location.endsWith('.sqlite3')) {
		return path.resolve(location)
	}
	return path.resolve(`${location}.db`)
}

/**
 * Normalise a standalone / reformulated query for use as a cache key.
 * Trims, strips wrapping quotes, collapses whitespace, lowercases.
 * @param {unknown} query
 * @returns {string}
 */
export function normaliseStandaloneQuery(query) {
	let text = String(query ?? '').trim()
	if (!text) return ''

	// Strip one layer of matching wrapping quotes the rephraser sometimes adds.
	const wrappers = [
		['"', '"'],
		["'", "'"],
		['“', '”'],
		['‘', '’'],
	]
	for (const [open, close] of wrappers) {
		if (text.startsWith(open) && text.endsWith(close) && text.length >= open.length + close.length + 1) {
			text = text.slice(open.length, -close.length).trim()
			break
		}
	}

	return text.replace(/\s+/g, ' ').toLowerCase()
}

/**
 * @param {unknown} value
 * @returns {Array<{name?: string, url?: string|null}>}
 */
function parseSources(value) {
	if (!value) return []
	try {
		const parsed = typeof value === 'string' ? JSON.parse(value) : value
		return Array.isArray(parsed) ? parsed : []
	} catch {
		return []
	}
}

/**
 * @param {any} row
 * @returns {{
 *   question: string,
 *   standaloneQuery: string,
 *   rawQuestion: string|null,
 *   response: string,
 *   sources: Array<{name?: string, url?: string|null}>,
 *   room: string|null,
 *   askedAt: string|null,
 *   outcome: string,
 * }}
 */
function mapRow(row) {
	const standalone = String(row.standalone_query ?? row.question ?? '')
	const raw = row.raw_question != null && String(row.raw_question) !== '' ? String(row.raw_question) : null
	return {
		// Primary display / cache key (standalone reformulated query)
		question: standalone,
		standaloneQuery: standalone,
		rawQuestion: raw && raw !== standalone ? raw : null,
		response: String(row.response ?? ''),
		sources: parseSources(row.sources_json),
		room: row.room ? String(row.room) : null,
		askedAt: row.asked_at ? String(row.asked_at) : null,
		outcome: String(row.outcome || 'unknown'),
	}
}

/**
 * Ensure schema supports standalone_query + raw_question (migrate older DBs).
 * @param {DatabaseSync} database
 */
function ensureSchema(database) {
	database.exec(`CREATE TABLE IF NOT EXISTS help_cache (
			id               INTEGER PRIMARY KEY,
			question         TEXT    NOT NULL,
			standalone_query TEXT,
			raw_question     TEXT,
			response         TEXT    NOT NULL,
			sources_json     TEXT    NOT NULL DEFAULT '[]',
			room             TEXT,
			asked_at         TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
			outcome          TEXT    NOT NULL DEFAULT 'unknown'
		)`)

	const columns = database.prepare('PRAGMA table_info(help_cache)').all()
	const names = new Set(columns.map((c) => c.name))

	if (!names.has('standalone_query')) {
		database.exec('ALTER TABLE help_cache ADD COLUMN standalone_query TEXT')
	}
	if (!names.has('raw_question')) {
		database.exec('ALTER TABLE help_cache ADD COLUMN raw_question TEXT')
	}

	// Backfill from legacy `question` column (was the cache key).
	database.exec(
		`UPDATE help_cache
		    SET standalone_query = COALESCE(NULLIF(standalone_query, ''), question),
		        raw_question = COALESCE(NULLIF(raw_question, ''), question)
		  WHERE standalone_query IS NULL
		     OR standalone_query = ''
		     OR raw_question IS NULL
		     OR raw_question = ''`,
	)

	database.exec('CREATE INDEX IF NOT EXISTS idx_help_cache_asked_at ON help_cache(asked_at)')
	// Unique cache key: reformulated / standalone query
	database.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_help_cache_standalone ON help_cache(standalone_query)')
}

/**
 * Open helpCache.db (creating it if absent) and ensure the schema exists.
 * @param {{path?: string}} [options]
 * @returns {Promise<DatabaseSync | null>}
 */
export async function initHelpCache(options = {}) {
	if (db) return db

	const targetPath = resolveHelpCachePath(options.path ?? process.env.HELP_CACHE_LOCATION)

	try {
		const database = new DatabaseSync(targetPath)
		database.exec('PRAGMA journal_mode = WAL')
		database.exec('PRAGMA busy_timeout = 5000')
		ensureSchema(database)

		db = database
		dbPath = targetPath
		return db
	} catch (error) {
		console.error(`Help cache unavailable at ${targetPath}:`, error?.message || error)
		return null
	}
}

/**
 * @returns {string}
 */
export function getHelpCacheLocation() {
	return dbPath || resolveHelpCachePath()
}

/**
 * Look up a cached answer by standalone / reformulated query text.
 * By default skips outcome=insufficient_context (still stored for analytics).
 * @param {string} standaloneQuery
 * @param {{includeUnusable?: boolean}} [options]
 * @returns {Promise<object | null>}
 */
export async function getCachedHelp(standaloneQuery, options = {}) {
	try {
		const database = await initHelpCache()
		const key = normaliseStandaloneQuery(standaloneQuery)
		if (!database || !key) return null
		const includeUnusable = options.includeUnusable === true
		const row = database
			.prepare(
				`SELECT * FROM help_cache
			  WHERE standalone_query = ?
			     OR (standalone_query IS NULL AND question = ?)
			  LIMIT 1`,
			)
			.get(key, key)
		if (!row) return null
		const mapped = mapRow(row)
		if (!includeUnusable && mapped.outcome === 'insufficient_context') return null
		return mapped
	} catch (error) {
		console.error('Failed to read help cache:', error?.message || error)
		return null
	}
}

/**
 * Insert or replace a cached help answer keyed by standalone query.
 * @param {{
 *   standaloneQuery?: string,
 *   rawQuestion?: string | null,
 *   question?: string,
 *   response: string,
 *   sources?: Array<{name?: string, url?: string|null}>,
 *   room?: string | null,
 *   outcome?: string,
 *   askedAt?: string | null,
 * }} entry
 * @returns {Promise<boolean>}
 */
export async function putCachedHelp(entry) {
	try {
		const database = await initHelpCache()
		if (!database) return false

		const standaloneQuery = normaliseStandaloneQuery(entry.standaloneQuery ?? entry.question ?? '')
		const rawQuestion = String(entry.rawQuestion ?? entry.question ?? standaloneQuery).trim()
		const response = String(entry.response ?? '')
		if (!standaloneQuery || !response) return false

		const sourcesJson = JSON.stringify(Array.isArray(entry.sources) ? entry.sources : [])
		const room = entry.room || null
		const outcome = entry.outcome || 'unknown'
		const askedAt = entry.askedAt || new Date().toISOString()

		// Keep legacy `question` column in sync with the cache key for older tools.
		database
			.prepare(
				`INSERT INTO help_cache
			   (question, standalone_query, raw_question, response, sources_json, room, asked_at, outcome)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?)
			 ON CONFLICT(standalone_query) DO UPDATE SET
			   question = excluded.question,
			   raw_question = excluded.raw_question,
			   response = excluded.response,
			   sources_json = excluded.sources_json,
			   room = excluded.room,
			   asked_at = excluded.asked_at,
			   outcome = excluded.outcome`,
			)
			.run(standaloneQuery, standaloneQuery, rawQuestion, response, sourcesJson, room, askedAt, outcome)
		try {
			database.exec('PRAGMA wal_checkpoint(PASSIVE)')
		} catch {
			/* ignore checkpoint failures */
		}
		return true
	} catch (error) {
		console.error('Failed to write help cache:', error?.message || error)
		return false
	}
}

/**
 * List all cached entries, newest first.
 * @returns {Promise<object[]>}
 */
export async function listHelpCache() {
	try {
		const database = await initHelpCache()
		if (!database) return []
		const rows = database.prepare('SELECT * FROM help_cache ORDER BY asked_at DESC, id DESC').all()
		return rows.map(mapRow)
	} catch (error) {
		console.error('Failed to list help cache:', error?.message || error)
		return []
	}
}

/**
 * Delete one cached entry by standalone query (or legacy question text).
 * @param {string} standaloneQuery
 * @returns {Promise<boolean>}
 */
export async function deleteHelpCacheKey(standaloneQuery) {
	try {
		const database = await initHelpCache()
		const key = normaliseStandaloneQuery(standaloneQuery)
		const raw = String(standaloneQuery ?? '').trim()
		if (!database || (!key && !raw)) return false
		const result = database
			.prepare(
				`DELETE FROM help_cache
			  WHERE standalone_query = ?
			     OR standalone_query = ?
			     OR question = ?
			     OR question = ?`,
			)
			.run(key, raw, key, raw)
		return (result?.changes ?? 0) > 0
	} catch (error) {
		console.error('Failed to delete help cache key:', error?.message || error)
		return false
	}
}

/**
 * @returns {Promise<void>}
 */
export async function closeHelpCache() {
	if (!db) return
	const handle = db
	db = null
	dbPath = null
	handle.close()
}
