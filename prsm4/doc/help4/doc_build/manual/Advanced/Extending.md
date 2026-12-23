> For AI agents: the complete documentation index is available at /doc/help4/doc_build/llms.txt, the full documentation bundle is available at /doc/help4/doc_build/llms-full.txt.

# Extending PRSM 4

This page is for developers who want to understand, run, modify or extend
PRSM 4. For an end-user overview of the application, see the
[Introduction](/doc/help4/doc_build/manual/Introduction.md).

## Source code

PRSM 4 is developed in the same
[GitHub repository](https://github.com/micrology/prsm) as the legacy
application, but has its own code, dependencies, build output and services
under `prsm4/`. Do not assume that a legacy file with a similar name is used by
PRSM 4.

Clone the repository with:

```bash
git clone https://github.com/micrology/prsm.git
cd prsm
```

If a particular PRSM 4 development branch or release is required, check the
repository instructions or select the relevant branch or tag after cloning.
The main [repository README](https://github.com/micrology/prsm/blob/cyto/README.md)
is the starting point for development and contains the current commands for
both the legacy application and PRSM 4. Directory-specific README files take
precedence for their components; in particular:

- the [PRSM 4 API README](https://github.com/micrology/prsm/blob/cyto/prsm4/api-server/README.md)
  explains the API, AI services, configuration, rate limits and help cache;
- the [PRSM 4 deployment README](https://github.com/micrology/prsm/blob/cyto/prsm4/deploy/README.md)
  explains production installation and running PRSM 4 alongside legacy PRSM.

## Architecture

PRSM 4 is a browser application written in vanilla JavaScript. It does not use
a UI framework. The main browser entry page is `prsm4/html/prsm4.html`, which
loads `prsm4/src/app/app.js`.

```text
Browser: prsm4/html/ + prsm4/src/ + prsm4/css/
    |
    | Yjs changes and awareness messages over WebSocket
    v
prsm4/ws-server/  -- persistent room state in a separate LevelDB database
    ^
    | optional clients for the same Yjs rooms
prsm4/api-server/ -- map API, AI requests and Help Assistant

Parcel builds the browser application into dist4/
Rspress builds the user manual into prsm4/doc/help4/doc_build/
```

Important dependencies include:

- [Cytoscape](https://js.cytoscape.org/) for drawing and interacting with
  factors, links, regions and collections;
- [Yjs](https://github.com/yjs/yjs) and
  [y-websocket](https://github.com/yjs/y-websocket) for shared map state,
  persistence and participant awareness;
- [Parcel](https://parceljs.org/) for browser builds;
- [Rspress](https://rspress.dev/) for this manual.

The room data is not a second copy of the Cytoscape graph. `MapStore` owns the
shared Yjs data; the binding modules translate it into Cytoscape elements.
Changes should normally be made to the store so that undo, collaboration,
server persistence, import/export and the API remain consistent.

## Repository layout

PRSM 4 code is organised as follows:

| Path | Purpose |
| - | - |
| `prsm4/src/app/` | Application lifecycle and user-facing features such as rooms, collaboration, files, notes, analysis, sharing and AI assistance |
| `prsm4/src/graph/` | The native map store, Cytoscape binding, editing, styles, layouts, regions, tables and graph calculations |
| `prsm4/src/shared/` | Shared browser helpers and HTML sanitisation |
| `prsm4/html/` | Browser entry pages, including `prsm4.html`, `table4.html` and `note4.html` |
| `prsm4/css/` | PRSM 4 stylesheets |
| `prsm4/api-server/` | Express API and AWS Bedrock integration |
| `prsm4/ws-server/` | WebSocket collaboration server |
| `prsm4/doc/help4/docs/` | Editable MDX source for this manual |
| `prsm4/doc/jsdoc4/` | Generated JavaScript API documentation |
| `prsm4/examples/` | Example maps and sample API clients |
| `prsm4/tests/` | Unit, integration, local-stack and browser test files |
| `dist4/` | Generated browser build; do not edit it directly |

The PRSM 4 frontend starts at
`prsm4/src/app/app.js`. Start there when following how a feature is assembled.
For map operations, the most important modules include:

- `src/graph/store.js`: shared native map schema and undo;
- `src/graph/binding.js`: synchronisation from the Yjs store to Cytoscape;
- `src/graph/graph.js`: Cytoscape elements and styles;
- `src/graph/editing.js`: editing modes and graph mutations;
- `src/app/map-file.js`: PRSM file import and export;
- `src/app/collab.js`: awareness, participants and cursors;
- `src/app/room.js`: room IDs and WebSocket selection.

Paths in this list are relative to `prsm4/`.

## Install and build

PRSM 4 requires Git, Node.js and npm. Use a current supported Node.js release;
the help package requires Node.js 20.9 or newer, and a current LTS release is
recommended.

Install the frontend and API dependencies from the repository root:

```bash
npm ci --prefix prsm4
npm --prefix prsm4 run api:install
```

Install the manual dependencies if you are changing documentation:

```bash
npm ci --prefix prsm4/doc/help4
```

Build the browser application into `dist4/` with:

```bash
npm --prefix prsm4 run build
```

Build the application and manual together with:

```bash
npm --prefix prsm4 run deploy
```

`prsm4/package.json` is the authoritative list of frontend, test and local
development commands. Note that root-level npm scripts mainly describe the
legacy application. Use the scripts with `--prefix prsm4` when working on
PRSM 4.

## Run the local stack

The PRSM 4 local launcher starts its frontend watcher, WebSocket server, API
server and static proxy independently of the legacy stack:

```bash
npm --prefix prsm4 run start:all-locally
```

Then open [http://localhost:4174/prsm4.html](http://localhost:4174/prsm4.html).
The local WebSocket server uses
port 1235 and the API uses port 3002. The launcher stores PRSM 4 rooms
separately from legacy rooms. Stop only the PRSM 4 stack with:

```bash
npm --prefix prsm4 run stop:all-locally
```

The API loads AWS configuration at startup. AI and Help Assistant features
therefore require the credentials and Bedrock/Secrets Manager configuration
described in the API README. The local stack serves and watches the frontend,
but changes to the API server or local launcher require restarting the stack.

For a production setup, including reverse-proxy rules, service files, the
separate database and compatibility with a legacy installation, follow the
PRSM 4 deployment README rather than the legacy installation instructions.

## Change or add a feature

For a typical frontend feature:

1. Find the nearest existing feature module under `prsm4/src/app/` or
   `prsm4/src/graph/`.
2. Add persistent map state through `MapStore` rather than keeping the
   authoritative value only in Cytoscape or a DOM element.
3. Keep rendering, user-interface wiring and file/API serialization in their
   existing layers.
4. Use Yjs `MapStore` transactions for changes that need collaboration and
   undo.
5. Add focused unit or integration tests under `prsm4/tests/`.
6. Build and run the relevant tests before submitting the change.

Run the PRSM 4 test suite with:

```bash
npm --prefix prsm4 test
```

The more complete local-stack test, which checks startup, persistence and
shutdown, is:

```bash
npm --prefix prsm4 run test:local
```

PRSM 4 targets the last two versions of Chrome, Firefox, Safari and Edge as
declared in `prsm4/package.json`. Use the repository's JavaScript, CSS and
documentation conventions: ES modules, `camelCase` functions and variables,
`PascalCase` classes, CSS classes rather than inline styles, and JSDoc for
public functions.

Generate the JavaScript reference with:

```bash
npm --prefix prsm4 run jsdoc
```

Generated files such as `dist4/`, `prsm4/doc/help4/doc_build/` and
`prsm4/doc/jsdoc4/` should be rebuilt from their sources rather than edited
directly.

## API and agent-assisted development

PRSM 4 exposes a programmatic map API through `prsm4/api-server/`. Its native
format is the PRSM 4 Yjs map format, not the legacy Vis.js data format.
The manual's [API page](/doc/help4/doc_build/manual/Advanced/API.md) contains usage examples, and the
[API README](https://github.com/micrology/prsm/blob/cyto/prsm4/api-server/README.md)
is the operational reference.

The source of truth for endpoint paths, request bodies and responses is
[`openapi.yaml`](https://github.com/micrology/prsm/blob/cyto/prsm4/api-server/openapi.yaml).
In a configured public deployment it is also available at
[https://prsm.uk/prsm4/openapi.yaml](https://prsm.uk/prsm4/openapi.yaml).
Prefer this specification when generating
API clients or asking a coding agent to implement an integration.

Rspress also generates [`llms.txt`](https://prsm.uk/doc/help4/doc_build/llms.txt)
and [`llms-full.txt`](https://prsm.uk/doc/help4/doc_build/llms-full.txt) from
the PRSM 4 manual. `llms-full.txt` contains the consolidated manual text and is
the preferred document to provide to an agent that needs broad PRSM 4 context.
Its contents are generated from
`prsm4/doc/help4/docs/`; edit the MDX sources, then rebuild the manual:

```bash
npm --prefix prsm4 run build:help
```

For a coding task involving the API, provide both `llms-full.txt` for product
and workflow context and `openapi.yaml` for the exact API contract. For a
frontend change, direct the agent to the relevant source files and tests as
well; generated documentation is useful context, but it does not replace
reading the implementation.

:::warning
Room identifiers are not authentication credentials. The current map API and
WebSocket server do not provide a user authentication mechanism, so do not
expose private rooms or sensitive maps until suitable access controls have
been added.
:::
