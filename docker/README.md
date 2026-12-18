# PRSM Docker / Podman packaging

Container definitions for self-hosting PRSM without a full bare-metal install. For product context and the recommended self-host path, see the root [README](../README.md#2-running-prsm-on-your-own-network) and the user manual page *Running PRSM locally or on an intranet*.

## Contents

```text
docker/
├── compose.yaml                 # Pull & run published images
├── docker-httpd/Dockerfile      # Static UI + help (prsm-httpd)
├── docker-y-websocket/Dockerfile # Yjs server (prsm-y-websocket)
└── ws-server/db                 # Default host bind for map persistence
```

## Images

| Image | Role | Port |
| --- | --- | --- |
| `docker.io/micrology/prsm-httpd` | Serves built frontend (`dist/`) and help (`doc/help/doc_build/`) via `http-server` | **8080** |
| `docker.io/micrology/prsm-y-websocket` | Collaboration server from [`ws-server/`](../ws-server/) with `YPERSISTENCE=/db/dbDir` | **1234** |

Base image for both: `node:24-slim`.

**Not included:** the API / AI server (`api-server/`). Chat, Help Assistant, and the HTTP map API need a separate deployment.

## Run (recommended)

From this directory, with [Podman](https://podman.io/) + `podman-compose` (or Docker Compose):

```bash
cd docker
podman machine init && podman machine start   # first time / if needed
podman-compose up -d
```

Then open [http://localhost:8080](http://localhost:8080).

```bash
podman-compose down                 # stop
podman-compose pull && podman-compose up -d   # refresh images
```

Docker Compose equivalents (`docker compose …`) work the same way.

### Ports and firewall

- **8080** — web UI  
- **1234** — WebSocket sync (required for multi-user rooms)

Remap in `compose.yaml` if needed (`host:container`).

### Map persistence

`compose.yaml` bind-mounts `./ws-server/db` → `/db` on the websocket container so rooms survive restarts. Change `source:` to another host path if you prefer. Without a volume, data is lost when the container is removed.

### Debugging

```bash
podman exec -it docker_htppd_1 bash    # shell in the httpd container (name may vary)
```

## Build images yourself

From the **repository root**, build frontend + help with AI disabled (required for the httpd image; `api-server` is not in the container stack), then build the images:

```bash
npm run build-for-docker   # sets features.ai=false only for this build, then restores package.json

# httpd
docker build -f docker/docker-httpd/Dockerfile -t micrology/prsm-httpd .
docker run -d -p 8080:8080 --name prsm-httpd micrology/prsm-httpd

# websocket
docker build -f docker/docker-y-websocket/Dockerfile -t micrology/prsm-y-websocket .
docker run -d -p 1234:1234 --name prsm-y-websocket micrology/prsm-y-websocket
```

`build-for-docker` (`utils/build-for-docker.mjs`) produces `dist/` and `doc/help/doc_build/` with AI UI gated off. Do not use a normal production `deploy`/`build` (AI on) as the source for the httpd image.

### PRSM 4

PRSM 4 has its own image and manual. The legacy image and its build remain unchanged.
Install the PRSM 4 and manual dependencies and build it from the repository root:

```bash
npm ci --prefix prsm4
npm ci --prefix prsm4/doc/help4
npm --prefix prsm4 run deploy
docker build -f docker/docker-httpd/Dockerfile.prsm4 -t prsm4-httpd .
docker run --rm -p 8080:8080 prsm4-httpd
```

Open `http://localhost:8080/prsm/prsm4.html`. Run the websocket service separately
on port 1234; configure `YPERSISTENCE` if maps must survive server restarts. The
same websocket service can serve both versions: PRSM 4 uses a separate document
namespace. The PRSM 4 manual is still a draft and is built without the legacy
manual's AWS knowledge-base synchronization.

Multi-arch publish (maintainers): root `npm run rebuild-docker` runs `build-for-docker` then pushes both images:

```bash
npm run rebuild-docker
```

## See also

- [`ws-server/README.md`](../ws-server/README.md) — env variables, LevelDB, backups  
- [`doc/README.md`](../doc/README.md) — building the help tree copied into `prsm-httpd`
