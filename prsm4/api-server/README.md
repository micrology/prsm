# PRSM 4 API server

This independent copy of the API server supports native PRSM 4 map data.

Express service that sits beside the PRSM frontend and websocket server. It provides:

1. **Map HTTP API** — read and modify live Yjs rooms (factors, links, styles, map metadata)
2. **AI chat proxy** — forwards factor/link/map LLM requests to **AWS Bedrock**
3. **Help Assistant** — RAG answers grounded in the PRSM user manual (Bedrock Knowledge Base + optional local cache)

Parent project overview: [../../README.md](../../README.md). Collaboration backend: [../ws-server/](../ws-server/).

## Layout

```text
api-server/
├── src/
│   ├── api-server.mjs    # Main Express app (production entry)
│   ├── map-api.mjs       # PRSM 4 map endpoints
│   ├── secrets.mjs       # Load config from AWS Secrets Manager
│   ├── mergeWithAI.mjs   # CLI: merge several rooms with an LLM
│   ├── app.mjs           # Small browser test client for /api/chat
│   └── index.html        # Page that loads app.mjs (Parcel)
├── testAPI.sh            # Smoke-test script for map + AI endpoints
├── prsm4-api-server.service
├── utils/                # Ops helpers (e.g. help-cache dump)
└── package.json
```

## Prerequisites

- Node.js 24+ (uses built-in `node:sqlite` for the help cache; same generation as the rest of PRSM)
- A running **PRSM 4 websocket server** (`wss://…` in production, `ws://localhost:1235` in dev)
- For AI features: AWS account access to Bedrock (and optionally Secrets Manager + a Knowledge Base)

Install from this directory, or from the repository root:

```bash
cd prsm4/api-server && npm ci
# or from repo root:
npm --prefix prsm4 run api:install
```

## Running locally

The API always calls `loadSecrets()` on startup (see [Secrets](#secrets-and-configuration)). Ensure AWS credentials can read secret `prsm/api-server/config`, **or** pre-set the required environment variables and adapt `secrets.mjs` if you need a secrets-free local path.

```bash
# Dev mode: uses ws://localhost:1235 and PORT 3001
npm run local

# Same binary without NODE_ENV=dev (production websocket URL)
npm run serve
```

From the repository root, `npm --prefix prsm4 run start:all-locally` starts the
PRSM 4 websocket server, this API on port 3002, and the Parcel frontend together.
The map API is available directly on port 3002; the launcher passes its selected
websocket port to the API.

Optional tiny UI for chat experiments:

```bash
npm run dev          # Parcel serves src/index.html on port 4000
npm run build:app    # Build that page into dist/
```

## Production (systemd)

Sample unit: [`prsm4-api-server.service`](prsm4-api-server.service). Install under `/etc/systemd/system/`, adjust paths/user and proxy routing, then:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now prsm4-api-server
journalctl -f -u prsm4-api-server
```

The production reverse proxy exposes this service under `/prsm4/api/`, separate
from the legacy `/api/`. See the [deployment guide](../deploy/README.md).

## Secrets and configuration

### AWS Secrets Manager

On start, [`src/secrets.mjs`](src/secrets.mjs) loads secret id **`prsm/api-server/config`** in `AWS_REGION` (default `eu-west-2`) and copies keys into `process.env` **only if** that env var is not already set. Existing environment variables win.

### Environment variables

| Variable | Default / notes | Purpose |
| --- | --- | --- |
| `PORT` | `3001` | HTTP listen port |
| `NODE_ENV` | — | Set to `dev` to use `ws://localhost:1235` instead of production WSS |
| `PRSM4_WEBSOCKET_URL` | `wss://prsm.uk/wss4` (dev: `ws://localhost:1235`) | PRSM 4 websocket server URL |
| `AWS_REGION` | `eu-west-2` | Bedrock + Secrets Manager region |
| `BEDROCK_API_KEY` | required for AI | Bearer token for Bedrock Runtime Converse |
| `MODEL_ID` | `eu.anthropic.claude-haiku-4-5-20251001-v1:0` | Primary (quality) chat / help model |
| `KNOWLEDGE_BASE_ID` | `2VGCC61YTE` | Bedrock KB for Help Assistant retrieval |
| `HELP_CACHE_LOCATION` | `prsm4/helpCache.db` | SQLite file for help answers + metadata |
| `DONT_CACHE_HELP` | — | Set `true` to disable writing/using the help cache |
| `MAX_TOKENS` | `512` (chat) | Max output tokens for chat Converse calls |
| `MAX_PROMPT_LENGTH` | `30000` | Max combined user + system prompt length (chat) |
| `CHAT_SERVICE_TIER` | `standard` | Bedrock service tier for map chat |
| `HELP_SERVICE_TIER` | `standard` | Bedrock service tier for help answers |
| `REPHRASE_SERVICE_TIER` | `flex` | Tier for follow-up query rephrasing |
| `HELP_STRUCTURED_OUTPUT` | enabled unless `false` | Structured output path for help responses |

A cheaper model id is hard-coded for rephrase/merge-style work (`qwen.qwen3-235b-a22b-2507-v1:0` in current code).

### Rate limits

- Global: 20 requests / second / IP
- Chat + help: 5 requests / minute / IP
- Max concurrent chat handlers: 10 (then HTTP 503)

CORS origins: `https://prsm.uk`, `http://localhost`, `http://127.0.0.1`.

## HTTP API

Map room IDs are normalized to uppercase. Maps must already exist in the PRSM 4
websocket store. Room IDs are not credentials; this API has no authentication.
Read-only maps reject writes, but that flag is not an access-control mechanism.

Document names on the wire are `prsm4` + room code (same convention as the frontend).
The AI chat endpoint still requires the standard `AAA-BBB-CCC-DDD` room format.
See the [API manual](../doc/help4/docs/manual/Advanced/API.mdx) for request
fields, examples, validation and response formats.
The [OpenAPI 3.2 specification](openapi.yaml) describes the map and AI endpoints.
When deployed with the supplied Apache configuration, it is available at
https://prsm.uk/prsm4/openapi.yaml.

The paths below are the API server's direct paths. In production, prefix them
with `/prsm4` (for example, `/prsm4/api/map/:room`).

### AI

| Method | Path | Body | Notes |
| --- | --- | --- | --- |
| `POST` | `/api/chat/:room` | `{ "message", "systemPrompt"? }` | Bedrock Converse; returns `{ response }` |
| `POST` | `/api/helpAssistant` | `{ "messages": [ … Bedrock-style turns … ], "room"? }` | RAG help; returns `{ response, sources }`. Optional `room` (`AAA-BBB-CCC-DDD`) is stored with cache metadata only. |

### Map metadata

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/api/map/:room` | Title, background, viewOnly, version, attribute titles, id/label lists |
| `PATCH` | `/api/map/:room` | Body `{ "update": { "title"?, "background"? } }` |
| `GET` | `/api/map/:room/allFactorsAndLinks` | Native factor + link objects |

### Factors

| Method | Path | Body |
| --- | --- | --- |
| `GET` | `/api/map/:room/factor/:factor` | — |
| `POST` | `/api/map/:room/factor/:factor` | `{ "spec": { "label": "…", … } }` |
| `PATCH` | `/api/map/:room/factor/:factor` | `{ "update": { … } }` |
| `DELETE` | `/api/map/:room/factor/:factor` | Also deletes incident links |

### Links

| Method | Path | Body |
| --- | --- | --- |
| `GET` | `/api/map/:room/link/:link` | — |
| `POST` | `/api/map/:room/link/:link` | `{ "spec": { "source", "target", … } }` |
| `PATCH` | `/api/map/:room/link/:link` | `{ "update": { … } }` |
| `DELETE` | `/api/map/:room/link/:link` | — |

### Styles

| Method | Path | Body |
| --- | --- | --- |
| `GET` | `/api/map/:room/styles` | All native Cytoscape styles |
| `GET` | `/api/map/:room/styles/:style` | One style |
| `PATCH` | `/api/map/:room/styles/:style` | `{ "update": { … } }` |

Map mutations open a short-lived Yjs client, sync, apply changes, and wait for
the websocket server to echo the update before disconnecting. Sync or update
confirmation timeouts return HTTP 504; the write may still have been applied.
Concurrent browser editors see updates through the same websocket room.

## Help cache (SQLite)

Help Assistant answers are cached in SQLite (Node built-in `node:sqlite`, no native npm driver) to avoid repeat Bedrock calls. The cache key is the **normalised standalone / reformulated search query** (trim, strip wrapping quotes, collapse whitespace, lowercase; after follow-up rephrasing when needed). The raw user utterance is stored alongside when it differs. Each row also has answer, sources, optional room id, timestamp, and outcome (`ok` | `out_of_scope` | `insufficient_context` | `unknown`).

Lookup runs after rephrase and before the expensive KB + quality-model path. Rows with `outcome=insufficient_context` are **kept** for the dashboard but **not** returned as answers. When the model reports `insufficient_context`, the server retries **once** with the raw question plus ` using PRSM` (if that yields a different key), and caches the retry under that key.

The PRSM 4 local stack uses its own cache in the stack state directory. For a
standalone server, the default is `prsm4/helpCache.db`; set
`HELP_CACHE_LOCATION` to choose another file. Ops helpers from the repository root:

```bash
node doc/help/scripts/listKeys.mjs [db-path]
node doc/help/scripts/deleteKey.mjs [db-path] "exact question text"
prsm4/api-server/utils/dump_help_cache.sh
```

## CLI: merge maps with AI

[`src/mergeWithAI.mjs`](src/mergeWithAI.mjs) is copied from the legacy server
and operates on legacy rooms, not PRSM 4 maps.

```bash
NODE_ENV=dev MODEL_ID='…' node src/mergeWithAI.mjs 'AAA-BBB-CCC-DDD' 'EEE-FFF-GGG-HHH'
```

See the file header for `CONTEXT`, `MAX_TOKENS`, `DEBUG`, and related env vars. Requires the same Bedrock secrets as the server.

## How the frontend reaches this service

- Production chat: `https://prsm.uk/prsm4/api/chat/…`
- Production Help Assistant: `https://prsm.uk/prsm4/api/helpAssistant`
- Local stack: requests go through its HTTP proxy to port 3002.

## Licence

Part of PRSM. See [../License.md](../License.md).
