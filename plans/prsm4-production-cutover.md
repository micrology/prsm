# PRSM 4 production cutover plan

Status: planning. No production changes are authorized by this document alone.

## Objectives and agreed decisions

- Replace legacy PRSM with PRSM 4 while retaining existing maps and room IDs.
- Old `prsm.html?room=...` links must open the corresponding PRSM 4 map,
  preserving query parameters. Test both `prsm.uk` and `www.prsm.uk`.
- The existing PRSM 4 `dbDir4` contains disposable test maps. Do not preserve
  them or resolve room-ID collisions against that database. Do not delete it
  now: confirm the actual path and discard it only as part of the rehearsed
  transition.
- Use **lazy conversion** of legacy maps when first opened in PRSM 4. Retain
  an untouched legacy backup and the legacy documents needed for conversion.
- Migrate legacy recent-map and project lists locally in each browser, and
  support legacy `.prsml` lists, where feasible. Do not collect user details
  or upload lists to the server.
- No compatibility aliases or redirects are required for legacy API or manual
  URLs. The known API user has been informed of the change.
- Maintain the current twice-daily backup principle: a warm copy followed by a
  short WebSocket-server stop and final copy.
- There is no user contact list. Do not depend on direct advance notification.
  An in-app notice may reach users who load the legacy app before cutover, but
  cannot reach already-open tabs.

## Key constraints

- The existing trial deployment uses `/data/prsm` for the legacy checkout,
  `/data/prsm4` for the PRSM 4 checkout, `/data/prsm/dbDir` for the legacy
  database and `/data/prsm/dbDir4` for the PRSM 4 trial database. Confirm all
  actual paths and installed configuration on the server before acting.
- The legacy and PRSM 4 clients use different WebSocket paths and document
  prefixes (`prsm` and `prsm4`). Keep the PRSM 4 document prefix even if
  files and directories are renamed. The PRSM 4 server currently migrates a
  legacy document only when it is present in the **same database**; see
  [the server migration code](../prsm4/ws-server/src/utils.js).
- LevelDB must not be opened by two processes at once. Never copy a live
  LevelDB and assume the result is consistent. A warm copy is only the first
  phase of the existing backup procedure; the final copy requires writers to
  be stopped.
- Previous PRSM 4 testing may have written PRSM 4 documents into the **legacy
  database**, independently of the disposable `dbDir4`. Inventory these
  separately: existing PRSM 4 documents can take precedence over a same-room
  legacy document. Discarding `dbDir4` alone does not resolve that case.
  Determine how to ensure legacy maps win without overwriting legacy records,
  including unusual room names, and rehearse the solution.
- Repository cleanup, data migration, public routing and physical server
  directory moves are independent changes. Avoid combining them unnecessarily.
  The working recommendation is to keep the new checkout at `/data/prsm4`
  through cutover and defer any server-directory rename.

## Phase 1: inventory and migration fidelity

1. Inspect the real production Apache virtual hosts and aliases, both
   WebSocket and API units, service users, ports, database paths, process
   ownership, installed backup and restore scripts, root cron, snapshot
   schedule, disk space and backup retention. Record discrepancies from the
   repository's [trial deployment guide](../prsm4/deploy/README.md) and
   [backup guide](../ws-server/BACKUP-README.md).
2. Obtain a consistent, access-controlled legacy database snapshot using a
   verified backup. Work on a separate copy; never inspect the live LevelDB
   with a second process. Inventory document names, room IDs, schema versions,
   possible namespace ambiguities, PRSM 4 documents already in the legacy
   database, and counts. Keep reports limited to operational metadata and
   aggregate counts where possible; do not publish map content or room IDs.
3. Audit conversion of representative legacy maps: factors, links and their
   user attributes, labels, notes, descriptions, styles, positions, colours,
   visibility, pins, images, drawings, history, read-only state, portals and
   other supported metadata. Compare actual content, not just record counts.
4. Investigate and fix legacy **link attributes**: the current
   [converter](../prsm4/src/graph/legacy.js) explicitly copies factor
   `att...` fields but does not appear to do the same for links. Verify that
   the PRSM 4 data model, UI, file import/export and API can retain and use
   them; test the complete round trip.
5. Measure how many legacy maps use freehand strokes and other unsupported
   drawing features. Identify other conversion warnings, dropped data and
   errors. Fix unacceptable losses; document any remaining limitations and
   obtain an explicit decision before cutover. Retain original data for
   recovery, and make warnings visible without exposing map content.
6. Add focused regression tests, including malformed records, unusual IDs,
   concurrent first access, conversion failures, persistence across restart,
   and retry without replacing or partially corrupting a map.

**Exit:** fidelity report and fixes reviewed; remaining losses explicitly
accepted; namespace issues in the source database have a tested resolution.

### Phase 1 findings: 2 January 2027

These are preliminary findings from a copy of the 07:00 GMT timestamped
legacy backup, not a guarantee about later production changes. The copy
matched the backup by checksum and was opened separately from the live
database. An isolated restore and restart test has since been performed as
described below; the production restore script has not been tested.

- The snapshot contains 6,859 documents: 6,813 non-empty legacy maps,
  45 empty documents and one map whose conversion fails. No schema-version-2
  documents or `prsm4`-prefixed legacy document names were detected in this
  snapshot; repeat the inventory on the final cutover snapshot. Integration
  tests cover migration of an unusual room ID and a detected native-document
  namespace conflict failing closed. They do not solve the ambiguity of
  legacy room IDs beginning with `4` in a future snapshot.
- Link attributes occur in 166 rooms. The converter has been changed to retain
  them; focused migration, persistence, file, table-model and API tests cover
  the change.
- 89 maps produced freehand warnings, covering 349 strokes. 322 maps
  produced one or more other warnings; categories include unsupported V1
  underlay, missing link endpoints, rotated objects, unsupported drawings and
  drawing groups. Warning categories can overlap, and these counts do not
  establish whether each affected item is recoverable. The user chose to
  retain unsupported drawing data without requiring it to be displayed;
  verify retention and warning visibility before cutover. This decision does
  not resolve missing links or other non-drawing fidelity warnings.
- 27 maps contain 30 portal factors. The user confirmed that real users have
  used portals and requested PRSM 4 support. Legacy single-click opens the
  destination map in another tab; double-click edits the factor.
- Portal implementation hypothesis: preserving and displaying portal factors,
  and allowing users to create, edit and follow them, will keep existing
  cross-map navigation useful because destination room IDs survive migration
  and users can continue managing them. Success means migrated and newly
  created portals navigate correctly, survive save and collaboration, and
  remain usable in read-only maps without disrupting ordinary factor editing.
  Cross-server portals and changing unrelated drawing support are out of scope.
  Support has been implemented, tested and reviewed by the user; the build
  has been committed and pulled to production.
- One map contains two null factor records and one link. Its conversion fails
  with an explicit server error rather than replacing the map with an empty
  result. An integration test verifies that the legacy data survives restart
  and migration can be retried after repair. Investigate recovery from
  earlier backups; do not automatically discard the invalid records.
- Production inspection confirmed that the legacy WebSocket service runs as
  `root` with `/data/prsm/dbDir`, while PRSM 4 runs as `ec2-user` with
  `/data/prsm/dbDir4`. The installed legacy backup script matches the legacy
  checkout, and root cron invokes it at 07:00 and 19:00 server time. Its
  logging alone does not prove a successful restorable backup.
- The production PRSM Apache host includes the PRSM 4 configuration ahead of
  the legacy proxies. A separate CRESS virtual host also references the legacy
  WebSocket/API services; assess that dependency before changing routes.
- An isolated server loaded five representative maps spanning six categories
  from a separate copy of the backup, migrated them and reopened them after
  restart. Compared source data stayed unchanged and converted data persisted.
  This does not test the installed restore script, a complete database restore,
  or visual fidelity.
- Aggregate comparisons across all 6,813 convertible maps found no mismatches
  in the checked factor, link and map fields after the importer's JSON
  normalization. This is not a visual comparison and does not establish
  complete style fidelity.
- 2,999 factors in 18 maps have non-finite source coordinates. JSON conversion
  changes these values to null and import replaces affected coordinates with
  zero; a migration warning now reports the affected factor count. The source
  remains available for recovery, but the original locations cannot be
  inferred from these coordinates. Existing already-migrated maps will not
  acquire this new warning automatically.
- 2,855 links in 126 maps refer to absent factors and are omitted, with a
  warning. Of these, 46 lack the source, 76 lack the target, and 2,733 lack
  both. The original link records remain in the legacy source. Investigate
  recovery and agree treatment before cutover.
- The converter reports unmapped per-link smoothing in 364 maps (1,756
  surviving links). Some match the standard map-wide curve; others specify
  different roundness values or curved-clockwise/counterclockwise types.
  They currently fall back to the map-wide curve, and newly converted maps
  now warn that their appearance may differ, excluding cubic curves whose
  explicit settings match the map-wide default. Assess the actual visual
  impact before cutover.
  Three maps also contain 184 elements with unknown style references that
  fall back to base styles; newly converted maps now warn about that fallback,
  but their appearance still needs review. Eleven maps had 119 link-ID
  remapping operations to avoid ID collisions. Newly converted maps warn when
  link IDs change; check any external references before accepting this.
- Unmapped `image` shapes were reported in 27 maps. Among source factors with
  that shape, 29 are portals and none are non-portals; the portal icon is
  handled separately. This does not by itself establish full visual fidelity.
- The malformed map is also malformed in the earliest retained timestamped
  file backup, from 18 December 2026. An aggregate comparison with that
  backup found no eligible older factor records for the 5,588 missing endpoint
  occurrences and no finite older values for the 3,446 invalid coordinate
  axes. The comparison cross-check found 14,479 matching factor IDs in the
  affected maps and no malformed earlier factor records in those maps.
  Older completed EBS snapshots exist but have not been restored or inspected.
  Creating and mounting a recovery volume would incur cost and needs a
  separate operational decision.
- Still required: visual comparisons, treatment of missing links, positions,
  curves and unknown styles, a tested namespace strategy including unusual
  room IDs, further failure-path testing, verification of the actual restore
  procedure, and explicit acceptance of remaining losses. Phase 1 is **not yet
  complete**.

## Phase 2: old-client safety and user-facing transition

1. Design and test the cutover barrier. Stop the legacy WebSocket service to
   close established connections, and reject new connections to `/wss` on
   both production hostnames. Do **not** redirect old WebSocket traffic to
   `/wss4` or let it continue against a writable legacy service.
2. Prevent external clients from changing legacy documents through the PRSM 4
   WebSocket endpoint or another exposed route. The PRSM 4 client currently
   reads a legacy room during initialization, including for new rooms; update
   that flow as necessary while retaining server-side lazy conversion.
   Migration failures must fail closed rather than initialize an empty map.
3. Rehearse with two clients on the same legacy room: keep B's old tab open,
   cut over, reload A into PRSM 4 and edit; then try editing and reconnecting B.
   Verify B cannot write to either source or migrated documents, A sees no
   mixed-version edits, and A's changes persist. Also test multiple old tabs,
   the legacy table view, sleeping/reconnecting browsers, both hostnames, new
   rooms, simultaneous first opens, and stop/start behaviour.
4. Test what an old disconnected tab actually displays and whether its
   unsynchronised work can be saved to a native file and recovered in PRSM 4.
   Do not promise recovery or an automatic warning until demonstrated.
   Reloading may discard unsynchronised in-memory work.
5. If practical, place a privacy-preserving transition notice in the legacy
   app before cutover. It can only help users who load code containing it; it
   cannot force already-open tabs to update. Provide clear guidance to reload
   and, if verified, save unsynchronised work first.

**Exit:** old-client barrier and recovery behaviour demonstrated in a rehearsal;
remaining unavoidable risk accepted.

## Phase 3: lists, links and repository preparation

1. Implement a one-off client-side migration from the legacy `recents`
   local-storage entry into PRSM 4's `prsm4MapList`, preserving map titles,
   room IDs and project membership where valid. Merge rather than overwrite
   existing PRSM 4 lists, avoid duplicates, handle malformed or unavailable
   storage, and mark completion only after a successful save. Preserve the
   legacy entry for recovery.
2. Support import of legacy `.prsml` lists where possible, alongside the
   existing PRSM 4 format. Test representative legacy files, duplicate
   projects and map names, unusual room IDs, invalid inputs and repeat import.
   Explain any unsupported cases.
3. Account for browser-origin boundaries: local storage on `www.prsm.uk`
   and `prsm.uk` is separate. Test the actual hostnames and redirect strategy;
   a page on one origin cannot directly read the other origin's storage.
4. Prepare the `cyto` branch cleanup as a separate reviewable change: remove
   legacy-only files, promote PRSM 4 sources to the repository root, and
   rename appropriate `...4` files/directories. Inventory and retain shared
   scripts, configs, tests, licenses, static assets and deployment utilities.
   Update imports, build targets, lockfiles, scripts, docs and service paths.
   Do not blindly rename internal data formats, document prefixes or URLs.
5. During final trial testing, continue serving `https://prsm.uk/prsm4.html`
   and all assets and service routes that release requires. Test the cleaned
   checkout from a fresh install and build, including the manual, upload
   utility, tests, local development and deployment.
6. Configure the eventual legacy map entry route to serve or redirect to
   PRSM 4, preserving query parameters and room identity. Test browser reload,
   bookmarks, shared links, portals, read-only maps and existing PRSM 4 links.
   Avoid an unnecessary simultaneous public URL rename; no legacy manual or
   API compatibility is required. If PRSM 4 manual URLs are changed, update
   their references and Bedrock source metadata.

**Exit:** list migration, link behaviour and cleaned release work in a
production-like staging environment. Deploy the tested release separately;
do not move production directories yet.

## Phase 4: backup, restore and deployment rehearsal

1. Adapt the existing two-phase backup and restore scripts to the **actual**
   PRSM 4 database path and service name. Verify ownership, permissions,
   logging, retention, disk capacity and the real cron schedule. Preserve
   legacy backups separately from PRSM 4 backups.
2. Check failure paths: a failed first or final sync, failed stop or restart,
   concurrent backup, interrupted run, and insufficient disk space must be
   reported. A failed backup must not be presented as a successful snapshot.
   Ensure services are left in a known state, and serialize against cutover.
3. Rehearse backup and restore to an isolated database and service, including
   a room converted lazily after cutover and a native PRSM 4 edit. Confirm
   that the restored map persists and that restoring does not touch live
   data. Measure the actual service pause.
4. Rehearse the full transition using a recent consistent legacy snapshot and
   a separate copy of the proposed release. Include source-namespace cleanup,
   a fresh destination database, route switching, first-open conversion, tests,
   backup, abort and rollback. Record timings, required disk space, commands,
   ownership, operator checks and failure outcomes in a reviewed runbook.
5. Prepare and verify an immutable pre-cutover legacy backup, separate
   configuration backups and a rollback release. Test a restore, not merely
   backup creation. Agree retention and how to preserve PRSM 4 edits if
   rollback occurs after users return.

**Exit:** a named tested release, reviewed cutover/rollback runbook, successful
isolated restore and acceptable rehearsal timings. No production write or
deletion before these gates.

## Phase 5: production cutover

Perform during a maintenance window, following the tested runbook rather than
unreviewed ad-hoc commands.

1. Confirm the release, actual paths, disk space, services, cron/snapshot
   schedule and recovery points. Suspend or serialize scheduled backups so
   they cannot restart a server or copy the wrong database during cutover.
2. Put the site into maintenance mode and stop both WebSocket services and
   other writers. Terminate old connections and ensure `/wss` is blocked on
   both hostnames. Verify writers have actually stopped.
3. Take and verify the final consistent legacy backup. Preserve it separately.
   Create the PRSM 4 production database from a consistent copy of the legacy
   database, applying the tested treatment of any PRSM 4 documents already
   in that source. Do not merge in `dbDir4` test maps. Only discard the
   confirmed trial database using the reviewed procedure.
4. Point the PRSM 4 service to the prepared database and start it while
   public access remains blocked. Test a representative set of rooms,
   warnings, concurrent first access, new rooms and restart persistence.
   Confirm old clients cannot modify legacy documents.
5. Install and validate Apache and service configuration; switch the public
   map route and PRSM 4 routes. Test the configuration before a graceful
   reload. Re-enable access only after checks pass.
6. Verify old map links and parameters, both hostnames, collaboration,
   converted and newly created maps, save/open, table view, manual, API and
   Help Assistant. Confirm AWS knowledge-base permissions and check logs.
7. Run and verify a manual PRSM 4 backup, restore it in isolation if feasible,
   reinstate the tested twice-daily schedule and observe the next scheduled
   run. Monitor errors and disk usage.

**Abort:** if a gate fails before public access, leave writes blocked, preserve
all databases and logs, and follow the rehearsed rollback procedure.

## Phase 6: rollback and eventual cleanup

- Before PRSM 4 is opened to users, stop it and restore the old routing and
  services against the untouched final legacy database.
- After PRSM 4 has accepted edits, first block writes, stop the service and
  preserve a consistent PRSM 4 database and backup. Reverting to legacy will
  not include those edits. Do not discard them or promise an automatic merge;
  determine recovery/reconciliation separately.
- Verify the restored service and backup schedule after rollback. Keep the
  legacy and PRSM 4 backups isolated and clearly identified.
- After an agreed observation and rollback period, verify backup and restore
  again before retiring legacy services or considering server-directory and
  public-URL renames. Retain legacy backups for the agreed period.

## Remaining decisions and approvals

- Confirm the precise treatment of PRSM 4-prefixed documents already in the
  legacy database once inventory and unusual-ID analysis are complete.
- Accept or address fidelity limitations revealed by the audit.
- Confirm maintenance timing, rollback window and backup-retention period.
- Confirm final production database location and whether internal/public
  `4`-suffixed names should be changed immediately or later. The recommended
  default is to defer changes that are not needed for a safe cutover.
- Approve the reviewed production runbook and any destructive operation
  separately; this plan does not itself execute them.
