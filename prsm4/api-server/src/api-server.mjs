/********************************server.js***********************
 * Express server that provides API access to a map
 *  and also acts as a proxy to the Bedrock API:
 * Exposes an endpoint /api/chat that accepts POST requests with a user message
 * and optional system prompt, forwards them to Bedrock, and returns the response.
 *
 * Requires the following environment variables:
 * - BEDROCK_API_KEY: Your Bedrock API key
 * - AWS_REGION: AWS region where Bedrock is hosted (default: eu-west-2)
 * - MODEL_ID: Bedrock model ID to use (default: eu.anthropic.claude-haiku-4-5-20251001-v1:0)
 * These are obtained from the AWS Secrets Manager
 *
 * Run this as a service: prsm4-api-server.service:
 *
 * /etc/systemd/system/prsm4-api-server.service
 *
 * for status, use:
 * journalctl -f -u prsm4-api-server
 ****************************************************************
 *
 * or locally:
 * npm run local
 ***************************************************************/

import express from 'express'
import cors from 'cors'
import {mapRouter} from './map-api.mjs'
import {createHttpTerminator} from 'http-terminator'
import {BedrockAgentRuntimeClient, RetrieveCommand} from '@aws-sdk/client-bedrock-agent-runtime'
import rateLimit from 'express-rate-limit'
import {loadSecrets} from './secrets.mjs'
import {
	initHelpCache,
	getCachedHelp,
	putCachedHelp,
	closeHelpCache,
	getHelpCacheLocation,
	normaliseStandaloneQuery,
} from './help-cache.mjs'

process.title = 'api-server'

const websocket = process.env.PRSM4_WEBSOCKET_URL ||
	(process.env.NODE_ENV === 'dev' ? 'ws://localhost:1235' : 'wss://www.prsm.uk/wss')

const cacheResults = process.env.DONT_CACHE_HELP !== 'true'
const ROOM_ID_RE = /^[A-Z]{3}-[A-Z]{3}-[A-Z]{3}-[A-Z]{3}$/
const HELP_OUTCOMES = new Set(['ok', 'out_of_scope', 'insufficient_context', 'unknown'])

// use local websocket server if in development mode
if (process.env.NODE_ENV === 'dev') console.log('Running in development mode')
/**
 * Map env/service labels to Bedrock tier values.
 * @param {string} tier
 * @returns {string}
 */
function normaliseServiceTier(tier) {
	if (!tier) return 'default'
	const lowerTier = tier.toLowerCase()
	if (lowerTier === 'standard') return 'default'
	if (lowerTier === 'default' || lowerTier === 'flex' || lowerTier === 'priority' || lowerTier === 'reserved') {
		return lowerTier
	}
	return 'default'
}
const qualityModelId = process.env.MODEL_ID || 'eu.anthropic.claude-haiku-4-5-20251001-v1:0'
const cheapModelId = 'qwen.qwen3-235b-a22b-2507-v1:0'
const CHAT_SERVICE_TIER = process.env.CHAT_SERVICE_TIER || 'standard'
const HELP_SERVICE_TIER = process.env.HELP_SERVICE_TIER || 'standard'
const REPHRASE_SERVICE_TIER = process.env.REPHRASE_SERVICE_TIER || 'flex'
const HELP_STRUCTURED_OUTPUT_ENABLED = process.env.HELP_STRUCTURED_OUTPUT !== 'false'
const agentClient = new BedrockAgentRuntimeClient({
	region: process.env.AWS_REGION || 'eu-west-2',
})

const app = express()
const PORT = process.env.PORT || 3001

// Rate limiting and concurrency control
const globalLimiter = rateLimit({
	windowMs: 1000, // 1 second
	limit: 20, // 20 requests per second per IP
	standardHeaders: true,
	legacyHeaders: false,
	message: {
		error: 'Too many requests per second (>20), please slow down and try again.',
	},
})

const chatLimiter = rateLimit({
	windowMs: 60 * 1000, // 1 minute
	limit: 5, // 5 chat requests per minute per IP
	standardHeaders: true,
	legacyHeaders: false,
	message: {
		error: 'Too many chat requests, please slow down and try again shortly.',
	},
})
app.set('trust proxy', 1) // trust first proxy, if behind a proxy
let inFlightChatRequests = 0
const MAX_IN_FLIGHT_CHAT = 10

// Middleware
const allowedOrigins = ['https://prsm.uk', 'http://localhost', 'http://127.0.0.1']
if (process.env.NODE_ENV === 'dev') allowedOrigins.push(/^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/)
app.use(cors({origin: allowedOrigins}))
app.use(express.json())
app.use(globalLimiter)

// Check that all incoming requests have a valid room id., and note it for use in the handlers

app.all(
	[
		'/api/chat/:room',
	],
	(req, res, next) => {
		try {
			checkRoom(req.params.room)
			next()
		} catch (error) {
			res.status(400).json({error: error.message})
		}
	},
)
// Proxy endpoint for Bedrock chat
app.post('/api/chat/:room', chatLimiter, async (req, res) => {
	// Bedrock configuration from environment variables
	const region = process.env.AWS_REGION || 'eu-west-2'
	const bedrockApiKey = process.env.BEDROCK_API_KEY
	logAPICalls(`Using chat for room ${req.params.room}`)

	if (!bedrockApiKey) {
		console.error('ERROR: BEDROCK_API_KEY environment variable is not set')
		return res.status(500).json({error: 'LLM API key is not set'})
	}

	if (inFlightChatRequests >= MAX_IN_FLIGHT_CHAT) {
		return res.status(503).json({error: 'Server is busy, please retry later.'})
	}

	inFlightChatRequests += 1
	try {
		const {message, systemPrompt} = req.body
		if (!message) {
			return res.status(400).json({error: 'Message is required'})
		}
		// reject excessively long prompts
		const maxPromptLength = parseInt(process.env.MAX_PROMPT_LENGTH) || 30000
		if (message.length + (systemPrompt?.length || 0) > maxPromptLength) {
			return res.status(400).json(`Message is too long. Please limit to ${maxPromptLength} characters.`)
		}
		const conversation = [
			{
				role: 'user',
				content: [{text: message}],
			},
		]
		const chatSystemPrompt = `${systemPrompt ? `${systemPrompt}\n\n` : ''}> ***This text has been generated by AI. It needs to be checked carefully.***\nFormat your answer using Markdown.`
		const payload = withServiceTier(
			{
				modelId: qualityModelId,
				messages: conversation,
				system: [
					{
						text: chatSystemPrompt,
					},
				],
				inferenceConfig: {maxTokens: parseInt(process.env.MAX_TOKENS) || 512, temperature: 0.5},
			},
			CHAT_SERVICE_TIER,
		)

		const url = `https://bedrock-runtime.${region}.amazonaws.com/model/${qualityModelId}/converse`
		const response = await fetch(url, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${bedrockApiKey}`,
			},
			body: JSON.stringify(payload),
		})

		if (!response.ok) {
			const errorText = await response.text()
			console.error('Bedrock API error:', errorText)
			return res.status(response.status).json({error: errorText})
		}

		const data = await response.json()
		if (data.usage) {
			logAPICalls(
				`Token usage - input: ${data.usage.inputTokens}, output: ${data.usage.outputTokens}, total: ${data.usage.totalTokens}`,
			)
		}
		const responseText = data.output.message.content[0].text

		res.json({response: responseText})
	} catch (error) {
		console.error('Server error:', error)
		res.status(500).json({error: error.message})
	} finally {
		inFlightChatRequests -= 1
	}
})

/**
 * Help Assistant Endpoint
 * Uses RAG to answer questions based on the PRSM manual
 */
app.post('/api/helpAssistant', chatLimiter, async (req, res) => {
	const {messages, room: rawRoom} = req.body
	const region = process.env.AWS_REGION || 'eu-west-2'
	const bedrockApiKey = process.env.BEDROCK_API_KEY
	const kbId = process.env.KNOWLEDGE_BASE_ID || 'PXDZJOQZPQ'
	const room = normaliseOptionalRoom(rawRoom)

	if (!bedrockApiKey) {
		console.error('ERROR: BEDROCK_API_KEY environment variable is not set')
		return res.status(500).json({error: 'LLM API key is not set'})
	}

	try {
		const lastUserMessage = messages[messages.length - 1].content[0].text

		// STEP 0: Build a standalone search query (rephrase follow-ups with conversation context)
		let standaloneQuery = lastUserMessage
		if (messages.length > 1) {
			const rephrasePayload = withServiceTier(
				{
					modelId: cheapModelId, // Use Qwen here to save money,
					messages: [
						...messages.slice(0, -1),
						{
							role: 'user',
							content: [
								{
									text: `Based on the conversation above, write a specific search query to find information for the user's last request: "${lastUserMessage}". Return ONLY the search query text, no other text.`,
								},
							],
						},
					],
					inferenceConfig: {maxTokens: 50, temperature: 0},
				},
				REPHRASE_SERVICE_TIER,
			)

			const rephraseRes = await fetch(
				`https://bedrock-runtime.${region}.amazonaws.com/model/${cheapModelId}/converse`,
				{
					method: 'POST',
					headers: {'Content-Type': 'application/json', Authorization: `Bearer ${bedrockApiKey}`},
					body: JSON.stringify(rephrasePayload),
				},
			)
			if (rephraseRes.ok) {
				const rephraseData = await rephraseRes.json()
				standaloneQuery = extractConverseText(rephraseData) || standaloneQuery
			} else {
				const rephraseErrorText = await rephraseRes.text()
				logAPICalls(
					`Rephrase call failed (${rephraseRes.status}); falling back to last user message. ${rephraseErrorText}`,
				)
			}
		}

		standaloneQuery = normaliseStandaloneQuery(standaloneQuery)
		if (!standaloneQuery) return res.status(400).json({error: 'Message is required'})

		const cacheNote =
			normaliseStandaloneQuery(lastUserMessage) !== standaloneQuery ? ` (raw: ${lastUserMessage})` : ''

		// STEP 0b: Cache lookup (skips serving insufficient_context; those stay in DB for the dashboard)
		let skipPrimaryGenerate = false
		if (cacheResults) {
			const cached = await getCachedHelp(standaloneQuery, {includeUnusable: true})
			if (cached && cached.outcome !== 'insufficient_context') {
				logAPICalls(`Help Assistant cache hit for standalone query: ${standaloneQuery}${cacheNote}`)
				return res.json({
					response: cached.response,
					// Manual-only answers must not expose sources; drop legacy cached manual entries too.
					sources: citableResearchSources(cached.sources),
				})
			}
			if (cached?.outcome === 'insufficient_context') {
				// Do not serve the failed answer; jump to the PRSM retry path if possible.
				logAPICalls(
					`Help Assistant cache skip (insufficient_context) for standalone query: ${standaloneQuery}.`,
				)
				skipPrimaryGenerate = true
			} else {
				logAPICalls(`Help Assistant cache miss for standalone query: ${standaloneQuery}.`)
			}
		}

		const helpCtx = {region, bedrockApiKey, kbId, messages}
		/** @type {{responseText: string, sources: object[], outcome: string} | null} */
		let result = null

		if (!skipPrimaryGenerate) {
			result = await answerHelpQuery(standaloneQuery, helpCtx)
			if (cacheResults) {
				await cacheHelpResult({
					standaloneQuery,
					rawQuestion: lastUserMessage,
					result,
					room,
				})
			}
		}

		// On insufficient_context (live or previously cached), retry once with raw + " using PRSM".
		const needsRetry = skipPrimaryGenerate || result?.outcome === 'insufficient_context'
		if (needsRetry) {
			const retryQuery = buildPrsmRetryQuery(lastUserMessage, standaloneQuery)
			if (retryQuery) {
				logAPICalls(
					`Help Assistant insufficient_context; retrying once with: ${retryQuery}` +
						` (was: ${standaloneQuery})`,
				)

				if (cacheResults) {
					const cachedRetry = await getCachedHelp(retryQuery)
					if (cachedRetry) {
						logAPICalls(`Help Assistant cache hit for retry query: ${retryQuery}`)
						return res.json({
							response: cachedRetry.response,
							sources: citableResearchSources(cachedRetry.sources),
						})
					}
				}

				const retryResult = await answerHelpQuery(retryQuery, helpCtx)
				if (cacheResults) {
					// Keep any original insufficient_context row for the dashboard; store the
					// retry under its own key only (lookup already skips insufficient rows).
					await cacheHelpResult({
						standaloneQuery: retryQuery,
						rawQuestion: lastUserMessage,
						result: retryResult,
						room,
					})
				}
				result = retryResult
			} else if (!result) {
				// Prior insufficient_context but no distinct retry query — re-run primary.
				result = await answerHelpQuery(standaloneQuery, helpCtx)
				if (cacheResults) {
					await cacheHelpResult({
						standaloneQuery,
						rawQuestion: lastUserMessage,
						result,
						room,
					})
				}
			}
		}

		res.json({
			response: result.responseText,
			sources: citableResearchSources(result.sources),
		})
	} catch (error) {
		console.error('Help Assistant Error:', error)
		const status = Number.isInteger(error?.status) ? error.status : 500
		res.status(status).json({error: error.message})
	}
})

// Endpoints for API access to PRSM 4 map data
app.use('/api/map', mapRouter(websocket))

let server // server instance
let httpTerminator // terminator instance
/**
 * Start the server after loading secrets
 */
async function start() {
	// Load secrets first
	await loadSecrets()
	await initHelpCache()
	// Start the server
	server = app.listen(PORT, process.env.HOST || undefined, () => {
		console.log(
			`Proxy server running on http://localhost:${PORT} using websocket server at ${websocket}, 
			models ${qualityModelId} and ${cheapModelId} and 
			helpCache at ${getHelpCacheLocation()}`,
		)
	})
	httpTerminator = createHttpTerminator({server})
}
start()

/****** Utilities  ************/

// Graceful shutdown on Ctrl-C and systemctl stop
process.on('SIGINT', () => {
	console.log('\nReceived SIGINT, shutting down...')
	handleShutdown()
})
process.on('SIGTERM', () => {
	console.log('\nReceived SIGTERM, shutting down...')
	handleShutdown()
})
async function handleShutdown() {
	await httpTerminator.terminate()
	try {
		await closeHelpCache()
		console.log('Help cache closed')
	} catch (err) {
		console.error('Error closing help cache:', err?.message || err)
	}
	console.log('HTTP server closed')
	process.exit(0)
}

/**
 * Check that a room identifier is properly formed
 * @param {string} room
 * @throws {Error} if room is invalid
 */
function checkRoom(room) {
	if (!room || !ROOM_ID_RE.test(room)) {
		throw new Error(`Invalid room identifier: ${room}`)
	}
}

/**
 * Optional room from help assistant body: valid AAA-BBB-CCC-DDD or null.
 * @param {unknown} room
 * @returns {string | null}
 */
function normaliseOptionalRoom(room) {
	if (typeof room !== 'string') return null
	const normalised = room.trim().toUpperCase()
	return ROOM_ID_RE.test(normalised) ? normalised : null
}
 /**
 * time stamp and output message to console
 * @param {string} message
 */
function logAPICalls(message) {
	const timestamp = new Date().toLocaleString()
	console.log(`[${timestamp}] ${message}`)
}
/**
 * Add service tier to payload when provided.
 * @param {Object} payload
 * @param {string} tier
 * @returns {Object}
 */
function withServiceTier(payload, tier) {
	if (!tier) return payload
	return {...payload, serviceTier: {type: normaliseServiceTier(tier)}}
}

/**
 * Extract text from a Converse API response.
 * @param {Object} converseResponse
 * @returns {string}
 */
function extractConverseText(converseResponse) {
	const content = converseResponse?.output?.message?.content || []
	return content
		.filter((block) => typeof block?.text === 'string')
		.map((block) => block.text)
		.join('\n')
		.trim()
}


/**
 * Whether a KB retrieval result is from the PRSM user manual (vs research material).
 * @param {object} result
 * @returns {boolean}
 */
function isManualRetrievalResult(result) {
	const meta = result?.content?.metadata || result?.metadata || {}
	const s3Uri = result?.location?.s3Location?.uri || ''
	const sourceUri = String(meta['x-amz-bedrock-kb-source-uri'] || '')
	return (
		meta.doc_type === 'manual' ||
		s3Uri.toLowerCase().endsWith('.md') ||
		sourceUri.toLowerCase().endsWith('.md')
	)
}

/**
 * Sources shown to the user are research citations only (must have a real URL).
 * Drops manual / legacy cache entries such as `{ name: 'Manual Source', url: null }`.
 * @param {Array.<{name?: string, url?: string|null}>|null|undefined} sources
 * @returns {Array.<{name: string, url: string}>}
 */
function citableResearchSources(sources) {
	if (!Array.isArray(sources)) return []
	const cleaned = sources
		.filter((source) => source && typeof source.url === 'string' && /^https?:\/\//i.test(source.url.trim()))
		.map((source) => ({
			name: source.name || 'Research Source',
			url: source.url.trim(),
		}))
	return Array.from(new Map(cleaned.map((s) => [s.name, s])).values())
}

/**
 * Build a one-shot retry search query from the raw user utterance.
 * Returns '' when it would not differ from the already-tried standalone query.
 * @param {string} rawQuestion
 * @param {string} alreadyTriedStandalone
 * @returns {string}
 */
function buildPrsmRetryQuery(rawQuestion, alreadyTriedStandalone) {
	const raw = String(rawQuestion ?? '').trim()
	if (!raw) return ''
	const withPrsm = /\bprsm\b/i.test(raw) ? raw : `${raw.replace(/[?.!\s]+$/u, '')} using PRSM`
	const normalised = normaliseStandaloneQuery(withPrsm)
	if (!normalised || normalised === normaliseStandaloneQuery(alreadyTriedStandalone)) return ''
	return normalised
}

/**
 * Persist a help answer; failures are logged only.
 * @param {{
 *   standaloneQuery: string,
 *   rawQuestion: string,
 *   result: {responseText: string, sources: object[], outcome: string},
 *   room: string | null,
 * }} args
 */
async function cacheHelpResult({standaloneQuery, rawQuestion, result, room}) {
	const written = await putCachedHelp({
		standaloneQuery,
		rawQuestion,
		response: result.responseText,
		sources: result.sources,
		room,
		outcome: result.outcome,
	})
	if (written) {
		logAPICalls(
			`Cached response for standalone query: ${standaloneQuery} (outcome=${result.outcome})` +
				(normaliseStandaloneQuery(rawQuestion) !== normaliseStandaloneQuery(standaloneQuery)
					? ` raw=${rawQuestion}`
					: ''),
		)
	} else {
		logAPICalls(`Failed to cache response for standalone query: ${standaloneQuery}`)
	}
}

/**
 * Retrieve KB context and generate a structured help answer for one search query.
 * @param {string} retrievalQuery
 * @param {{
 *   region: string,
 *   bedrockApiKey: string,
 *   kbId: string,
 *   messages: object[],
 * }} ctx
 * @returns {Promise<{responseText: string, sources: object[], outcome: string}>}
 */
async function answerHelpQuery(retrievalQuery, ctx) {
	const {region, bedrockApiKey, kbId, messages} = ctx

	const retrieveCommand = new RetrieveCommand({
		knowledgeBaseId: kbId,
		retrievalQuery: {text: retrievalQuery},
		retrievalConfiguration: {
			vectorSearchConfiguration: {numberOfResults: 5},
		},
	})

	const retrieveResponse = await agentClient.send(retrieveCommand)
	const retrievalResults = retrieveResponse.retrievalResults || []
	const context = retrievalResults
		.map((r, index) => {
			const label = isManualRetrievalResult(r)
				? 'SOURCE: PRSM USER MANUAL'
				: 'SOURCE: RESEARCH MATERIAL'
			return `[Source Index: ${index}] --- ${label} ---\n${r.content.text}\n`
		})
		.join('\n\n')

	const systemPrompt = buildHelpSystemPrompt(context)
	const finalPayload = withServiceTier(
		{
			modelId: qualityModelId,
			messages,
			system: [{text: systemPrompt}],
			inferenceConfig: {
				maxTokens: parseInt(process.env.MAX_TOKENS) || 2048,
				temperature: 0.2,
			},
			...(HELP_STRUCTURED_OUTPUT_ENABLED
				? {
						outputConfig: {
							textFormat: {
								type: 'json_schema',
								structure: {
									jsonSchema: {
										name: 'prsm_help_response',
										description:
											'Structured response for PRSM help assistant with cited source indices and outcome.',
										schema: JSON.stringify({
											type: 'object',
											properties: {
												answer_markdown: {type: 'string'},
												used_source_indexes: {
													type: 'array',
													items: {type: 'integer'},
												},
												outcome: {
													type: 'string',
													enum: ['ok', 'out_of_scope', 'insufficient_context', 'unknown'],
												},
											},
											required: ['answer_markdown', 'used_source_indexes', 'outcome'],
											additionalProperties: false,
										}),
									},
								},
							},
						},
					}
				: {}),
		},
		HELP_SERVICE_TIER,
	)

	const url = `https://bedrock-runtime.${region}.amazonaws.com/model/${qualityModelId}/converse`
	let finalResponse = await fetch(url, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			Authorization: `Bearer ${bedrockApiKey}`,
		},
		body: JSON.stringify(finalPayload),
	})
	if (!finalResponse.ok && HELP_STRUCTURED_OUTPUT_ENABLED) {
		const unstructuredPayload = withServiceTier(
			{
				modelId: qualityModelId,
				messages,
				system: [{text: systemPrompt}],
				inferenceConfig: {
					maxTokens: parseInt(process.env.MAX_TOKENS) || 2048,
					temperature: 0.2,
				},
			},
			HELP_SERVICE_TIER,
		)
		finalResponse = await fetch(url, {
			method: 'POST',
			headers: {
				'Content-Type': 'application/json',
				Authorization: `Bearer ${bedrockApiKey}`,
			},
			body: JSON.stringify(unstructuredPayload),
		})
	}
	if (!finalResponse.ok) {
		const errorText = await finalResponse.text()
		console.error('Bedrock API error:', errorText)
		const err = new Error(errorText)
		err.status = finalResponse.status
		throw err
	}

	const finalData = await finalResponse.json()
	if (finalData.usage) {
		logAPICalls(
			`Token usage - input: ${finalData.usage.inputTokens}, output: ${finalData.usage.outputTokens}, total: ${finalData.usage.totalTokens}`,
		)
	}

	const fullAiResponse = extractConverseText(finalData)
	const {responseText, usedIndices, outcome: parsedOutcome} = parseHelpAssistantResponse(fullAiResponse)
	if (!responseText) {
		const err = new Error('Model response was empty')
		err.status = 502
		throw err
	}

	// Map only USED research sources for the client (never cite the user manual)
	const sources = usedIndices
		.map((index) => {
			const result = retrievalResults[index]
			if (!result || isManualRetrievalResult(result)) return null
			const metadata = result.content?.metadata || result.metadata || {}
			return {
				name:
					metadata.display_name ||
					metadata['x-amz-bedrock-kb-source-uri'] ||
					'Research Source',
				url: metadata.url || result.location?.webLocation?.url || null,
			}
		})
		.filter(Boolean)

	const uniqueSources = citableResearchSources(sources)
	const outcome = normaliseHelpOutcome(parsedOutcome, responseText, usedIndices)
	return {responseText, sources: uniqueSources, outcome}
}

/**
 * @param {string} context
 * @returns {string}
 */
function buildHelpSystemPrompt(context) {
	return `You are the PRSM Help Assistant, a technical expert for the PRSM Participatory System Mapping web application.

Your primary goal is to provide instructions based on the standard user interface and general features. You are also able to provide general guidance aboout how to conduct Participatory System Mapping.

### INTENT-BASED FILTERING (CRITICAL)
Before answering, determine the user's intent:

1. **PRACTICAL "HOW-TO" QUERIES:** (e.g., "How do I...", "Where is the button for...", "Steps to...")
   - **RULE:** You must EXCLUSIVELY use information labeled '[SOURCE: PRSM USER MANUAL]'. 
   - **ACTION:** Ignore all chunks labeled '[SOURCE: RESEARCH MATERIAL]'. Do not include definitions, theories, or academic background. Just give the steps.

2. **CONCEPTUAL/THEORETICAL QUERIES:** (e.g., "What is a link?", "Why use mapping?", "Explain the theory of...")
   - **RULE:** Use both 'MANUAL' and 'CONCEPTUAL' sources.
   - **ACTION:** Provide the theoretical definition from the research material, but follow it up by explaining how that specific concept is implemented or represented within the PRSM application using the manual.

### CONSTRAINTS
- **API EXCLUSION:** You are STRICTLY FORBIDDEN from mentioning or referencing the "PRSM API" or technical API endpoints unless the user specifically asks a question containing the word "API". 
- **SOURCE TRUTH:** Use only the provided Context. If the information is missing, state clearly that you do not know.
- **USER FOCUS:** Always prioritize providing instructions that a user can follow through the UI, even if you know there are API endpoints that could also achieve the same result. The user is not a developer and does not have access to the API.
- **PRIORITIZE MANUAL:** Always prioritize information from the PRSM manual, as this is the official source of truth for how to use the application. If other sources offer conflicting information, always default to the manual's guidance.

### RESPONSE GUIDELINES
1. **Focus:** Prioritize UI-based workflows and manual instructions.
2. For practical queries, strictly provide a numbered list of steps and nothing else.
3. **No question restatement:** Do NOT start with a title, heading, or paraphrase of the user's question (e.g. do not answer "How do I create a link?" with "# How to Create a Link"). Begin directly with the answer or first step. Use Markdown headers only for distinct subsections later in longer answers, never as an opening restatement.
4. **Formatting:** Always use clean Markdown. Prefer lists and short paragraphs over decorative titles.
5. **Examples:** Provide code snippets only when they illustrate configuration or non-API technical setups described in the manual.
6. **Clarity:** Ensure instructions are clear and actionable for users of all technical levels.
7. **Continuations:** Offer to provide more detail or cover additional topics if the user is interested.
8. **Citations:** Record the numeric indices of the sources you actually extracted information from. If you ignored a source because it was the wrong doc_type, do NOT include its index. Never print bare index lists such as [0, 1, 2] in the answer body.
9. **Output:** Put the user-facing answer in Markdown only. Do not include a Sources section or source index numbers in the answer text; citations are collected separately by the response format.
10. **Outcome:** Set outcome to one of: "ok" (usable in-scope answer grounded in context), "out_of_scope" (not about PRSM or participatory system mapping), "insufficient_context" (in-scope topic but context is missing so you cannot answer), or "unknown" only if you truly cannot classify.

### MANUAL CONTEXT
<context>${context}</context>`
}

/**
 * Parse structured help response with fallback to free-form citation markers.
 * @param {string} fullAiResponse
 * @returns {{responseText: string, usedIndices: number[], outcome: string|null}}
 */
function parseHelpAssistantResponse(fullAiResponse) {
	const responseText = fullAiResponse?.trim() || ''
	if (!responseText) return {responseText: '', usedIndices: [], outcome: null}

	const structured = tryParseStructuredHelpResponse(responseText)
	if (structured) {
		const cleaned = stripCitationMarkers(structured.responseText)
		return {
			responseText: cleaned.responseText,
			usedIndices: uniqueNonNegativeInts([...structured.usedIndices, ...cleaned.usedIndices]),
			outcome: structured.outcome,
		}
	}

	const cleaned = stripCitationMarkers(responseText)
	return {...cleaned, outcome: null}
}

/**
 * Try to parse a structured JSON help response, including fenced ```json blocks.
 * @param {string} responseText
 * @returns {{responseText: string, usedIndices: number[], outcome: string|null}|null}
 */
function tryParseStructuredHelpResponse(responseText) {
	const candidates = [responseText]
	const fenced = responseText.match(/```(?:json)?\s*([\s\S]*?)```/i)
	if (fenced?.[1]) candidates.unshift(fenced[1].trim())

	for (const candidate of candidates) {
		try {
			const parsed = JSON.parse(candidate)
			if (typeof parsed?.answer_markdown === 'string') {
				return {
					responseText: parsed.answer_markdown.trim(),
					usedIndices: normaliseSourceIndexes(parsed.used_source_indexes),
					outcome: typeof parsed.outcome === 'string' ? parsed.outcome : null,
				}
			}
		} catch {
			// try next candidate
		}
	}
	return null
}

/**
 * Normalise model outcome or apply a conservative heuristic fallback.
 * @param {string | null | undefined} outcome
 * @param {string} responseText
 * @param {number[]} usedIndices
 * @returns {string}
 */
function normaliseHelpOutcome(outcome, responseText, usedIndices) {
	const raw = typeof outcome === 'string' ? outcome.trim().toLowerCase() : ''
	if (HELP_OUTCOMES.has(raw)) return raw

	const text = String(responseText || '').toLowerCase()
	const noSources = !usedIndices || usedIndices.length === 0
	const dontKnow =
		/\bi (do not|don't|cannot|can't) know\b/.test(text) ||
		/\bnot (enough|sufficient) (information|context)\b/.test(text) ||
		/\bi('m| am) (not )?able to (answer|help)\b/.test(text)
	if (noSources && dontKnow) return 'insufficient_context'
	if (noSources && /\bout of scope\b|\bnot related to prsm\b/.test(text)) return 'out_of_scope'
	return noSources ? 'unknown' : 'ok'
}

/**
 * Remove free-form citation markers from answer text and collect their indices.
 * Handles USED_SOURCES tags and bare trailing index lists the model sometimes emits.
 * @param {string} responseText
 * @returns {{responseText: string, usedIndices: number[]}}
 */
function stripCitationMarkers(responseText) {
	let text = responseText
	const usedIndices = []

	text = text.replace(/USED_SOURCES:\s*\[([^\]]*)\]/gi, (_, body) => {
		usedIndices.push(...parseIndexList(body))
		return ''
	})

	// e.g. "Sources: [0, 1, 3]" or a final line that is only "[0, 1, 3]"
	text = text.replace(/(?:^|\n)\s*(?:Sources?\s*:\s*)?\[\s*\d+(?:\s*,\s*\d+)*\s*\]\s*$/i, (match) => {
		const body = match.match(/\[([^\]]*)\]/)?.[1] || ''
		usedIndices.push(...parseIndexList(body))
		return ''
	})

	return {
		responseText: text.trim(),
		usedIndices: uniqueNonNegativeInts(usedIndices),
	}
}

/**
 * @param {unknown} value
 * @returns {number[]}
 */
function normaliseSourceIndexes(value) {
	if (!Array.isArray(value)) return []
	return uniqueNonNegativeInts(value.map((index) => (typeof index === 'string' ? parseInt(index, 10) : index)))
}

/**
 * @param {string} body
 * @returns {number[]}
 */
function parseIndexList(body) {
	return uniqueNonNegativeInts(
		String(body)
			.split(',')
			.map((num) => parseInt(num.trim(), 10)),
	)
}

/**
 * @param {number[]} indexes
 * @returns {number[]}
 */
function uniqueNonNegativeInts(indexes) {
	return [...new Set(indexes.filter((n) => Number.isInteger(n) && n >= 0))]
}

