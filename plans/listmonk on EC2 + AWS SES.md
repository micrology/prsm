# Install listmonk on this EC2 host with AWS SES
## Problem
Self-host listmonk for occasional PRSM newsletters, deliver via AWS SES, on this Amazon Linux 2023 EC2 instance.
## Current host (observed)
* Amazon Linux 2023, **aarch64 (ARM)** — need `linux_arm64` binary, not `amd64`
* ~7.6 GiB RAM; **`/` ~9 GiB free (tight)**; **`/data` ~259 GiB free** (preferred for app data)
* **No Docker/Podman** installed
* **PostgreSQL 15** on `127.0.0.1:5432` with other DBs; **PGDATA confirmed** via systemd drop-in: `PGDATA=/data/db/pgsql/data`
* **Apache httpd** already owns **80/443**
* Port **9000** free (listmonk bind target)
* Prefer latest **stable** arm64 release unless you explicitly want v7 beta
* Host convention: large app trees under `/data` (prsm, sites, backups, logs)
## Recommendation: binary, not Docker
**Prefer the official single binary + existing Postgres + Apache reverse proxy.**
Why binary fits this box:
* Docker is not installed; extra engine/surface for one small Go app is unnecessary
* listmonk is a single static binary; only hard dependency is Postgres ≥ 12 (you have 15)
* Apache already terminates HTTP/TLS
* Lower overhead on a multi-service host with tight `/`
Docker later only if you standardize on Compose or want app+DB in one stack on a dedicated host.
## Storage layout (use `/data`, not `/`)
All durable listmonk state and the install tree on `/data`. Only thin system glue on `/`.
* `/data/listmonk/` — binary, config.toml, optional custom static
* `/data/listmonk/uploads/` — media uploads
* `/data/listmonk/logs/` — file logs if not journald-only
* `/data/listmonk/secrets` — DB/admin secrets mode 600; systemd `EnvironmentFile=`
* `/data/backups/listmonk/` — pg_dump and upload archives
* `/data/db/pgsql/data` — existing Postgres PGDATA; listmonk DB files grow here automatically
* `/etc/systemd/system/listmonk.service` — unit only (must live on `/`)
* Optional `/opt/listmonk` → `/data/listmonk` symlink for a conventional path without using root disk
**Postgres:** No PGDATA move or tablespace needed. Create a dedicated role + database on the existing cluster. Dumps and uploads stay under `/data/backups/listmonk` and `/data/listmonk`. Download/extract the release under `/data/listmonk` (or `releases/` + `current` symlink); do not leave install artifacts on `/`.
## Architecture
```text
Internet → Apache :443 (TLS + vhost) → 127.0.0.1:9000 listmonk
                                              ↓
                    local Postgres PGDATA=/data/db/pgsql/data (db listmonk)
listmonk SMTP → email-smtp.<region>.amazonaws.com:587 (STARTTLS)
SES bounces/complaints → SNS HTTPS → https://<host>/webhooks/service/ses
```
## Decisions you must make before install
1. **Public hostname** for listmonk (TLS, Root URL, unsub/tracking, SES bounce webhook).
2. **Sending domain / From address** — domain verified in SES.
3. **SES region** — matches SMTP endpoint, DKIM, SNS.
4. **Admin UI access** — ideally IP/VPN allowlist for `/admin` and private `/api`; public paths for unsub/tracking/webhooks.
5. **Stable vs beta** listmonk (default: latest stable arm64).
## Implementation plan
### Phase 0 — AWS / DNS (parallel with server work)
1. DNS A/AAAA (or ALB) for the hostname.
2. SES domain identity, Easy DKIM, SPF (`include:amazonses.com`), DMARC (`p=none` first).
3. SES SMTP credentials from SES console (not ordinary IAM access keys).
4. Request SES production access early (occasional newsletters, consent, bounce/complaint handling).
5. Security groups: 80/443 as needed; do **not** expose 9000 or 5432. Outbound SES on **587** (avoid port 25 on EC2).
### Phase 1 — Postgres (dedicated DB; data already on `/data`)
1. Create listmonk role + database; store password in `/data/listmonk/secrets` (mode 600).
2. Confirm `pg_hba` / listen stay local-only (`127.0.0.1` already).
3. Do **not** reuse an existing app database.
4. No Postgres relocate — PGDATA is already `/data/db/pgsql/data`.
### Phase 2 — listmonk binary on `/data`
1. System user `listmonk`; dirs `/data/listmonk`, `uploads`, `logs`, `/data/backups/listmonk`; ownership `listmonk:listmonk`.
2. Download **linux_arm64** release into `/data/listmonk` (or `releases/`); verify checksum if published.
3. `listmonk --new-config` → `/data/listmonk/config.toml`:
    * `app.address = "127.0.0.1:9000"`
    * `[db]` → local credentials
    * media path → `/data/listmonk/uploads` (confirm in Admin → Media after login)
4. From `/data/listmonk`: `LISTMONK_ADMIN_USER=… LISTMONK_ADMIN_PASSWORD=… ./listmonk --install`.
5. systemd unit on `/`: `WorkingDirectory=/data/listmonk`, `ExecStart=/data/listmonk/listmonk --config /data/listmonk/config.toml`, `After=postgresql.service`, `EnvironmentFile=/data/listmonk/secrets`.
6. Enable/start; `curl -sS http://127.0.0.1:9000/health`.
### Phase 3 — Apache reverse proxy + TLS
1. Vhost → `http://127.0.0.1:9000` with `Host`, `X-Forwarded-Proto`, `X-Forwarded-For`; TLS via this host’s existing cert process.
2. Settings → General **Root URL** = `https://<hostname>` (no `:9000`).
3. Optional: restrict `/admin` and private `/api`; keep public `/subscription/*`, `/link/*`, `/campaign/*`, `/webhooks/service/*`.
### Phase 4 — SES SMTP in listmonk
* Host `email-smtp.<region>.amazonaws.com`, port **587**, STARTTLS, LOGIN, SES SMTP user/pass
* From on verified identity; rate limits slightly below SES send rate
* Test while sandboxed to a verified inbox; check DKIM/SPF headers
### Phase 5 — Bounces and complaints
1. Settings → Bounces: processing + webhooks + SES; soft 2/none, hard 1/blocklist, complaint 1/blocklist.
2. SNS topic → HTTPS `https://<hostname>/webhooks/service/ses` (raw delivery off); allow topic ARN in listmonk.
3. SES identity notifications: Bounce + Complaint → topic, include original headers.
4. Test with SES simulators: bounce@, ooto@, complaint@simulator.amazonses.com.
### Phase 6 — PRSM hygiene
1. Lists, privacy/unsub copy, double opt-in if needed.
2. Import only with lawful basis; warm up after leaving sandbox.
3. Uploads under `/data/listmonk/uploads`.
4. Nightly `pg_dump` + uploads → `/data/backups/listmonk/`, then off-box (S3). Never long-term dumps on `/` or `/tmp`.
5. Upgrade: dump → stop → replace binary under `/data/listmonk` → `--upgrade` → start.
6. Document admin and secret paths for the team.
## Split of work
**On this EC2 (agent can drive):** Postgres role/DB; arm64 binary + systemd on `/data`; Apache vhost once hostname/certs known; SMTP/bounce config once SES secrets exist; local tests.
**AWS/DNS (you or IAM admin):** domain DNS; SES verify/DKIM/SPF/DMARC; SMTP credentials; production access; SNS; security groups; From domain policy.
## Risks and notes
* **aarch64:** always `linux_arm64`.
* **Shared Postgres/Apache:** isolate DB credentials; add vhost carefully.
* **SES sandbox:** no real PRSM mail until production access.
* **AGPLv3** if you modify/network-serve listmonk code.
* **Port 25:** avoid; use SES **587**.
* **Disk:** app, uploads, logs, backups, and PGDATA all on `/data`; only systemd unit on `/`.
## Suggested execution order
1. Confirm hostname + From domain + SES region.
2. DNS + SES identity + SMTP creds + production access request.
3. Postgres DB + binary on `/data` + systemd + localhost health.
4. Apache TLS vhost + Root URL.
5. SMTP test → SNS bounces → simulator tests.
6. Import list and first small campaign after sandbox exit.
## Out of scope unless asked
* Installing Docker
* Replacing Apache with Caddy/nginx
* Moving Postgres to RDS
* Full deliverability warm-up beyond SES + DNS + bounces
