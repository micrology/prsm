# Deploy PRSM 4 alongside legacy PRSM

These instructions assume Apache's HTTPS virtual host serves the repository
root `/data/prsm` and reads its `.htaccess` (`AllowOverride` permits at least
`FileInfo`). Confirm the actual `DocumentRoot`, virtual host, service user and
Node executable on the server before applying them. Do not change the legacy
`/wss` or `/api/` proxy rules, services, `dist/`, or `dbDir`.

| Component | PRSM 4 | Legacy (unchanged) |
| --- | --- | --- |
| App | `/prsm4.html`, assets under `/dist4/` | `/prsm.html`, assets under `/dist/` |
| WebSocket | `/wss4/` → `127.0.0.1:1235` | `/wss` → port 1234 |
| API | `/prsm4/api/` → `127.0.0.1:3002/api/` | `/api/` → port 3001 |
| Database | `/data/prsm/dbDir4` | `/data/prsm/dbDir` |
| Help cache | `/data/prsm/prsm4/helpCache.db` | legacy cache |

These are separate databases. Existing online legacy rooms are **not**
automatically copied: export a legacy map to a file and import it into PRSM 4.
Do not point both servers at the same LevelDB directory, or copy a live
database. PRSM 4 changes are independent of the legacy map. PRSM 4 rooms
previously created through the legacy `/wss` server also remain in the legacy
database and will not appear automatically in `dbDir4`.

## 1. Build on the server

After committing, pushing and pulling the repository, from `/data/prsm`:

```bash
node --version
npm ci --prefix prsm4
npm ci --prefix prsm4/api-server
npm ci --prefix prsm4/doc/help4
npm --prefix prsm4 run deploy
```

Use a supported current Node release (Node 24 LTS recommended) with npm and
enough disk space. These commands build only `dist4/` and the PRSM 4 manual;
they do not rebuild legacy PRSM. The manual's build output is
`prsm4/doc/help4/doc_build/`. Keep Apache's existing compression configuration
enabled; `.htaccess` enables `mod_deflate` when available.

## 2. Install separate services

The sample units use `/usr/bin/node`, user `ec2-user`, and the paths in the
table. Check `command -v node` and `/usr/bin/node --version`; if different,
edit **both installed units** to use the absolute path of the intended Node
executable. Ensure that user can read the application and write to `dbDir4`
and `prsm4/` (for the help cache). Check disk space and back up data regularly.

The API retrieves the existing `prsm/api-server/config` secret from AWS
Secrets Manager at startup. The `ec2-user` service credentials or EC2 instance
role must permit that secret, Bedrock and the configured knowledge base.
Do not put credentials in the unit files. The PRSM 4 help cache is separate;
the knowledge base must contain PRSM 4 documentation for version-specific help.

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
virtual host, add this line **before** the existing legacy `ProxyPass /wss`
and `ProxyPass /api/` lines:

```apache
Include /data/prsm/prsm4/deploy/apache-prsm4.conf
```

Ordering matters: Apache matches proxy rules in order, and `/wss` also matches
the beginning of `/wss4/`. The included file contains the two PRSM 4 proxy
rules and an alias for the manual. Adjust the alias path if the checkout is
elsewhere. Enable Apache modules `proxy`, `proxy_http`, `proxy_wstunnel`,
`alias`, `rewrite` and `headers`, and verify that the Apache user can read
`dist4/` and the manual. The root `.htaccess` directs only the PRSM 4 entry
pages and `/dist4/` assets to the new build; existing legacy rewrites remain.

Before a graceful reload, check the configuration. If this fails, correct it
without reloading:

```bash
sudo apachectl configtest
sudo systemctl reload httpd
```

## 4. Verify and roll back

Open `https://prsm.uk/prsm4.html`, create a test map, add a factor and link,
then open the same room in another browser. Confirm synchronization, reload,
and verify the map persisted. Check the browser network panel for assets under
`/dist4/`, the WebSocket under `/wss4/`, and AI requests under `/prsm4/api/`.
Try a note and the Help Assistant when AWS access is configured. Open the PRSM 4
manual and its images. Check `https://prsm.uk/prsm.html` and a legacy room,
including collaboration and AI, still work as before.

The map API and WebSocket room IDs are not authentication. Anyone with a room
ID and network access can read it and, unless it is read-only, modify it.
Do not use sensitive maps without suitable access controls.

To disable the trial, remove the PRSM 4 `Include`, run `apachectl configtest`
and reload Apache, then stop only the two PRSM 4 services. The legacy proxy
and services remain in place. Keep `dbDir4` and its backups unless deliberately
retiring the trial.
