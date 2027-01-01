# Deploy PRSM 4 alongside legacy PRSM

Keep the live legacy checkout at `/data/prsm` on its current branch. Deploy
`cyto` from a **separate clone at `/data/prsm4`**; do not switch branches or
pull `cyto` in the legacy checkout. The sample Apache configuration serves
PRSM 4 directly from the separate clone, without changing the legacy
`.htaccess`. Confirm the actual HTTPS virtual host, service user and Node
executable before applying these instructions. Do not change the legacy
`/wss` or `/api/` proxy rules, services, `dist/`, or `dbDir`.

| Component | PRSM 4 | Legacy (unchanged) |
| --- | --- | --- |
| Checkout | `/data/prsm4` on `cyto` | `/data/prsm` on its current branch |
| App | `/prsm4.html`, assets under `/dist4/` | `/prsm.html`, assets under `/dist/` |
| WebSocket | `/wss4/` → `127.0.0.1:1235` | `/wss` → port 1234 |
| API | `/prsm4/api/` → `127.0.0.1:3002/api/` | `/api/` → port 3001 |
| API specification | `/prsm4/openapi.yaml` | — |
| Database | `/data/prsm/dbDir4` | `/data/prsm/dbDir` |
| Help cache | `/data/prsm4/prsm4/helpCache.db` | legacy cache |

These are separate databases. Existing online legacy rooms are **not**
automatically copied: export a legacy map to a file and import it into PRSM 4.
Do not point both servers at the same LevelDB directory, or copy a live
database. PRSM 4 changes are independent of the legacy map. PRSM 4 rooms
previously created through the legacy `/wss` server also remain in the legacy
database and will not appear automatically in `dbDir4`.

## 1. Clone and build on the server

Commit and push the PRSM 4 changes to `origin/cyto` first. On the server,
create a separate directory and clone **as `ec2-user`**, not as root:

```bash
if [ -e /data/prsm4 ]; then
  echo "STOP: /data/prsm4 already exists; inspect it before proceeding."
else
  sudo install -d -o ec2-user -g ec2-user -m 755 /data/prsm4 &&
    git clone --branch cyto --single-branch https://github.com/micrology/prsm.git /data/prsm4 &&
    git -C /data/prsm4 branch --show-current &&
    git -C /data/prsm4 status --short
fi
```

The branch must be `cyto`. If `/data/prsm4` already exists, stop and inspect
it rather than replacing it. The clone command must succeed before continuing.
For later updates, check for local changes and then use
`git -C /data/prsm4 pull --ff-only origin cyto`; do not pull in `/data/prsm`.
After checking the clone, change to `/data/prsm4` and build:

```bash
cd /data/prsm4
node --version
npm ci --prefix prsm4
npm ci --prefix prsm4/api-server
npm ci --prefix prsm4/doc/help4
npm --prefix prsm4 run deploy
```

Use a supported current Node release (Node 24 LTS recommended) with npm and
enough disk space. These commands build only `/data/prsm4/dist4/` and
`/data/prsm4/prsm4/doc/help4/doc_build/`; they do not rebuild legacy PRSM.

## 2. Install separate services

The sample units use `/usr/bin/node`, user `ec2-user`, and the paths in the
table. Check `command -v node` and `/usr/bin/node --version`; if different,
edit **both installed units** to use the absolute path of the intended Node
executable. Ensure that user can read the separate clone and write to
`/data/prsm/dbDir4` and `/data/prsm4/prsm4/` (for the help cache). Check disk
space and back up data regularly.

The API retrieves the existing `prsm/api-server/config` secret from AWS
Secrets Manager at startup. The `ec2-user` service credentials or EC2 instance
role must permit that secret, Bedrock and the configured knowledge base.
Do not put credentials in the unit files. The PRSM 4 help cache is separate;
the knowledge base must contain PRSM 4 documentation for version-specific help.

PRSM 4 uses knowledge base `2VGCC61YTE` in `eu-west-2`. After changing the
manual, refresh it from a development machine (not the server) with AWS
credentials that can write to the `prsm-help4` bucket and sync the knowledge base:

```bash
npm ci --prefix prsm4/doc/help4
npm --prefix prsm4 run upload:help
```

This builds the manual, uploads its current pages, deletes any other objects in
the bucket and waits for the sync. Cached answers do not expire: after a
significant change to the manual, remove the affected entries from the help cache.

```bash
test ! -e /data/prsm/dbDir4 && sudo install -d -o ec2-user -g ec2-user -m 750 /data/prsm/dbDir4
sudo install -m 644 prsm4/ws-server/prsm4-websocket-server.service /etc/systemd/system/
sudo install -m 644 prsm4/api-server/prsm4-api-server.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now prsm4-websocket-server.service
sudo systemctl enable --now prsm4-api-server.service
systemctl status prsm4-websocket-server.service prsm4-api-server.service
curl -fsS http://127.0.0.1:1235/
```

If `dbDir4` already exists, do not run the directory creation command: inspect
its contents, ownership and permissions first and preserve any existing data.
Check `journalctl -u prsm4-websocket-server -u prsm4-api-server` on failure.
Both services listen only on loopback; do not expose ports 1235 or 3002 in
the EC2 security group. They do not restart either legacy service.

## 3. Add Apache routing

Back up the active Apache virtual-host configuration. Inside the **HTTPS**
virtual host, add this line **before** the existing legacy `ProxyPass` and
`Alias` lines:

```apache
Include /data/prsm4/prsm4/deploy/apache-prsm4.conf
```

Ordering matters: Apache matches proxy rules in order, and `/wss` also matches
the beginning of `/wss4/`. The included file contains the two PRSM 4 proxy
rules and aliases for the PRSM 4 entry pages, assets, manual and OpenAPI specification. Adjust all
paths in the include and both units if the checkout is elsewhere. Enable
Apache modules `proxy`, `proxy_http`, `proxy_wstunnel`, `alias`, `headers`,
`mime`, `filter`, `deflate`, and `rewrite`, and verify that the Apache user can
traverse `/data/prsm4` and read the built files. The include supplies headers
and compression for PRSM 4 and disables `.htaccess` overrides in the separate
checkout; the legacy `.htaccess` and its rewrites remain unchanged.

Before a graceful reload, check the configuration. If this fails, correct it
without reloading:

```bash
sudo apachectl configtest && sudo systemctl reload httpd
```

For an existing installation using this include, pull the updated file and run
the same config test and reload; `npm run deploy` does not reload Apache.

## 4. Verify and roll back

Open `https://prsm.uk/prsm4.html`, create a test map, add a factor and link,
then open the same room in another browser. Confirm synchronization, reload,
and verify the map persisted. Check the browser network panel for assets under
`/dist4/`, the WebSocket under `/wss4/`, and AI requests under `/prsm4/api/`.
Try a note and the Help Assistant when AWS access is configured. Open the PRSM 4
manual and its images, and reload a manual page. Check `https://prsm.uk/prsm.html`
and a legacy room, including collaboration and AI, still work as before.
Verify that the public OpenAPI specification matches the checked-out file:

```bash
curl -fsS https://prsm.uk/prsm4/openapi.yaml | cmp - /data/prsm4/prsm4/api-server/openapi.yaml
```

The map API and WebSocket room IDs are not authentication. Anyone with a room
ID and network access can read it and, unless it is read-only, modify it.
Do not use sensitive maps without suitable access controls.

To disable the trial, remove the PRSM 4 `Include`, run `apachectl configtest`
and reload Apache, then stop only the two PRSM 4 services. The legacy proxy
and services remain in place. Keep `dbDir4` and its backups unless deliberately
retiring the trial.
