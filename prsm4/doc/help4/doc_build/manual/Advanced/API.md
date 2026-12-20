> For AI agents: the complete documentation index is available at /doc/help4/doc_build/llms.txt, the full documentation bundle is available at /doc/help4/doc_build/llms-full.txt.

# Interfacing with PRSM (API)

PRSM 4 provides an HTTP API for reading and modifying an existing map. The map
must first be created in the PRSM 4 web app. Its room ID identifies the map; see
[Sharing](/doc/help4/doc_build/manual/Cloning.md#sharing-a-room). Room IDs are converted to uppercase.
Encode room and element IDs as URL path components.

The base URL depends on where the PRSM 4 API server is deployed. The examples
below use `https://prsm.uk/prsm4/api/map`; this address is routed to the PRSM 4
API server. The local PRSM 4 stack exposes it at
`http://localhost:3002/api/map` by default.

:::warning
A room ID is **not authentication**: anyone who knows it and can reach the API
can read the map and, unless it is read-only, change it. Read-only maps reject
API writes, but the read-only flag is not an access-control mechanism.
:::

Requests and responses use JSON. POST requests have a `spec` object; PATCH
requests have an `update` object. An error response has the form
`{"error":"description"}`.

| Status | Meaning |
| - | - |
| `200` | Success |
| `400` | Invalid request or properties |
| `403` | Map is read-only |
| `404` | Map, factor, link or style not found |
| `409` | Duplicate element ID or directed link |
| `429` | Rate limit exceeded (20 requests per second per IP) |
| `500` | Server error |
| `503` | WebSocket disconnected before a write was confirmed |
| `504` | WebSocket synchronization or write confirmation timed out |

After a timeout or disconnect, a write may already have reached the server.
Read the map before retrying. As with other collaborative edits, concurrent
changes can supersede an API update.

## Map

| Method | Path after the base URL | Result |
| - | - | - |
| GET | `/{room}` | Room, title, viewOnly, version, background, attributeTitles, and summaries of nodes and edges |
| PATCH | `/{room}` | Update `title` and/or `background`; returns room, title and background |
| GET | `/{room}/allFactorsAndLinks` | Full native records in `{ "factors": [...], "links": [...] }` |

The map summary uses `nodes` and `edges` for compatibility with the earlier
API. Each node summary contains `id`, `label`, `x` and `y`; each edge summary
contains `id`, `source`, `target` and, if set, `label`. A map's version is its
PRSM 4 schema version.

```bash
curl https://prsm.uk/prsm4/api/map/ABC-DEF-GHI-JKL

curl -X PATCH https://prsm.uk/prsm4/api/map/ABC-DEF-GHI-JKL \
  -H 'Content-Type: application/json' \
  -d '{"update":{"title":"My map","background":"#ffffff"}}'
```

## Factors and links

Each factor or link is addressed by its ID. IDs must be unique across factors,
links and drawing regions. A POST fails rather than replacing an existing
element. The API returns the created or updated record including its `id`.

| Method | Path after the base URL | Body or effect |
| - | - | - |
| GET | `/{room}/factor/{id}` | Return one factor |
| POST | `/{room}/factor/{id}` | `{"spec":{"label":"A factor"}}` |
| PATCH | `/{room}/factor/{id}` | `{"update":{...}}` |
| DELETE | `/{room}/factor/{id}` | Delete factor, incident links and Collection membership |
| GET | `/{room}/link/{id}` | Return one link |
| POST | `/{room}/link/{id}` | `{"spec":{"source":"factor-id","target":"factor-id"}}` |
| PATCH | `/{room}/link/{id}` | `{"update":{...}}` |
| DELETE | `/{room}/link/{id}` | Delete link |

New factors require a non-empty `label`; `x` and `y` default to zero and
`style` to `group0`. Editable factor properties are `label`, `x`, `y`,
`style`, `overrides`, `note`, `value`, `hidden`, `locked`, and user attributes
such as `att1`. A note is plain text or a Quill delta object with an `ops`
array; it can also be `null`.

Links require `source` and `target` IDs for two distinct existing factors.
Clusters and duplicate directed links are not allowed. The default link style
is `edge0`. Editable link properties are `label`, `source`, `target`, `style`,
`overrides`, `note`, `hidden`, `curve`, and attributes such as `att1`. A curve
is an object with numeric `roundness` and `side` of `1` or `-1`.
Use `source` and `target`, **not** legacy `from` and `to`.

Style IDs must refer to an existing style of the appropriate kind.
`overrides` is an object of Cytoscape style properties, such as
`background-color` for factors or `line-color` for links. An overrides PATCH
merges the supplied properties with existing overrides; set one to `null` to
remove it and fall back to the shared style. Other supplied fields replace
their previous values. IDs and creation/modification timestamps cannot be
supplied; the server records timestamps for API edits.

```bash
BASE=https://prsm.uk/prsm4/api/map/ABC-DEF-GHI-JKL

curl -X POST "$BASE/factor/factor-1" -H 'Content-Type: application/json' \
  -d '{"spec":{"label":"Housing","x":100,"y":50}}'
curl -X POST "$BASE/factor/factor-2" -H 'Content-Type: application/json' \
  -d '{"spec":{"label":"Health","x":250,"y":50}}'
curl -X POST "$BASE/link/link-1" -H 'Content-Type: application/json' \
  -d '{"spec":{"source":"factor-1","target":"factor-2","label":"influences"}}'
curl -X PATCH "$BASE/factor/factor-1" -H 'Content-Type: application/json' \
  -d '{"update":{"overrides":{"background-color":"red","border-width":4}}}'
```

## Styles

| Method | Path after the base URL | Result or body |
| - | - | - |
| GET | `/{room}/styles` | Array of `[id, style]` pairs |
| GET | `/{room}/styles/{id}` | One `[id, style]` pair |
| PATCH | `/{room}/styles/{id}` | `{"update":{"name":"...","css":{...}}}` |

A style contains `kind` (`node` or `edge`), `name`, and a `css` object of
Cytoscape properties. A PATCH can change `name` and individual `css`
properties; it cannot change the ID or kind. As with overrides, `css`
properties are merged and `null` removes a property. Values can be strings,
numbers, or arrays of numbers (for example, `line-dash-pattern`).

```bash
curl -X PATCH "$BASE/styles/group0" -H 'Content-Type: application/json' \
  -d '{"update":{"css":{"background-color":"#ffcccc"}}}'
```

Changing a shared style affects all elements using it unless they have an
override for that property.
