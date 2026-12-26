# moving Wempo's Forum off Cloudflare (the 2028 plan)

wempo's forum is free software (AGPL), and it's gonna stay that way all the
way down. the goal: by 2028 the **real** forum at wempos-forum.com runs on
a FLOSS stack that anybody else could run too, not just a copy of the code
that happens to need a proprietary host. cloudflare stays a fine place to
run it until then; it just stops being a requirement :3

this page is the plan. nothing here has been bought or signed up for.
anything that costs money (a server, a managed host) needs Wempo's OK first.

## where we are

- the database is Cloudflare D1 and we **stay on it for now**. no migration
  until the port below is done and tested.
- **step 1 is done:** all api and worker code reaches the database through
  `forumDb(env)` in `api/core/forum-db.ts` (the `ForumDb`, `ForumStatement`
  and `ForumResult` types). D1 is the default driver and satisfies the
  interface as-is, so nothing changed at runtime. `tests/forum-db-port.test.ts`
  fails if anyone goes back to the raw `env.FORUM_DB` binding or names the D1
  types in `api/`.
- the whole test suite runs on a local `node:sqlite` fake of D1
  (`tests/helpers/d1.ts`). it never talks to a remote database, and the
  same guard test fails if a test file mentions `--remote` or the Cloudflare
  API.

## dependency register

every external service the forum leans on today, and what replaces it.

| today | what it does | FLOSS replacement | phase |
|---|---|---|---|
| Workers runtime (`worker.ts`) | runs the api and serves pages | the same code on Node (or workerd, which is open source) behind Caddy | migration period |
| D1 `FORUM_DB` | the main database, shared with Wempo Accounts | PostgreSQL | adapter done, moves in the migration period |
| D1 `SEARCH_DB` (optional) | full-text search index | PostgreSQL `tsvector`/GIN in the same database | with the DB move |
| Workers Assets `ASSETS` | the static files in `public/` | Caddy `file_server` | migration period |
| Durable Object `AnubisRuntime` | Anubis captcha (compiled to WebAssembly) | stock Anubis as a normal service, or the same WASM in-process | migration period |
| Durable Object `LiveHub` (optional) | live updates: holds every open tab's WebSocket and says when something changed (`api/live/`) | nothing at first (without the binding tabs poll), later the same class on workerd or a small WebSocket service | migration period |
| `[[ratelimits]]` bindings (12) | per-route rate limits | an in-process or Postgres-backed limiter behind a small `RateLimiter` port | migration period |
| Cron trigger (daily 03:17, optional every minute) | maintenance, digests, cleanup | systemd timers calling the same scheduled handler | migration period |
| Workers AI + AI Gateway | auto-translate, WempoGPT, WemposClaude, Clef sorter | a replaceable backend behind the AI engine: a local open-weights model (m2m100 and friends) via an OpenAI-compatible server such as vLLM or llama.cpp. AI stays report-only | migration period |
| `caches.default` (edge cache) | 5 min cache for guest pages | Caddy cache module or an in-memory cache | migration period |
| service binding `ACCOUNTS_WORKER` | sign-in handoff to Wempo Accounts | plain HTTPS call with the same one-time code | migration period (Accounts moves too) |
| Wempo Accounts worker + the shared D1 | identity and sign-in | same move: Postgres, same service | migration period |
| R2 (images, not wired up yet) | uploads | S3-compatible object storage: Garage or MinIO | when images land |
| Workers Builds, Workers Logs, Access | build and release, logs, the old anubis-origin tunnel | CI that builds a container image, journald or Loki for logs | migration period |
| Cloudflare DNS and proxy | wempos-forum.com DNS, TLS, DDoS | any DNS host (a FLOSS-friendly registrar), Caddy for TLS | at cutover (6.x) |
| jsDelivr | pinned, SRI-checked browser libraries | already swappable: `public/js/vendor-cdn.js`; can be vendored back onto our own origin | any time |
| Tenor (GIF search, `TENOR_API_KEY`) | GIF picker | this is Google's service, so a proprietary tie. swap for a self-hosted or FLOSS GIF source, or drop it | before 2028 |
| email (Resend, `RESEND_API_KEY`) | optional recovery email: confirm links, password reset links, security notices | one small adapter, `api/core/mailer.ts`, plain text over one HTTPS call; swap for SMTP (self-hosted or any provider) | before 2028 |
| GitHub (source, CI) | hosting this repo | already AGPL and mirrored by `git clone`. a Forgejo mirror is a nice-to-have | optional |

nothing in the app code may call a Cloudflare API directly from business
logic. runtime bits go through a small port like `forumDb`.

**keep the ports small.** `ForumDb` is three methods (`prepare`, `batch`,
`exec`) plus `bind/first/all/run` on a statement, and that's it. no query
builder, no ORM, no generic "database framework". a new port only appears
when a second implementation is really needed.

**a replacement only counts if it checks out.** before a row in the table
above is marked done, it needs these four answers written next to it:

| check | question |
|---|---|
| license | is it FLOSS, and AGPL-compatible? |
| maintained | is there a recent release and more than one active maintainer? note the date you checked |
| independently deployable | can we run it ourselves on a plain Linux box with no vendor account? |
| management layer | if a provider can run it for us, is **their** control plane (dashboard, orchestrator, billing glue) open source too, or only the software they manage? |

first-pass answers (2026-12-17, from upstream project pages; re-check on
adoption, nothing here is an audit):

| replacement | license | maintained | self-deployable | management layer |
|---|---|---|---|---|
| PostgreSQL | PostgreSQL License | very active | yes | n/a (self-run) |
| Caddy | Apache-2.0 | active | yes | n/a |
| Garage (S3 storage) | AGPL-3.0 | active, smaller team: verify | yes | n/a |
| MinIO (alternative) | AGPL-3.0 | **verify before adopting**: its community edition has had licensing and maintenance changes | yes | n/a |
| Anubis | MIT | active | yes | n/a |
| llama.cpp / vLLM (AI backend) | MIT / Apache-2.0 | very active | yes | n/a |
| Coolify (optional panel) | Apache-2.0 | active | yes | open: Coolify Cloud runs the same open code |
| Elestio / ManageStacks / OpenHosst / Reployed | the managed apps are open source | n/a | n/a | **not shown to be open**: fails until proven otherwise |

## target stack

- a Linux server (Debian or Fedora Server), updated by unattended upgrades
- **Caddy** for HTTPS and the reverse proxy (automatic Let's Encrypt)
- the forum and Wempo Accounts as containers (Docker or Podman, Compose files in
  `deploy/`)
- **PostgreSQL** with pgBackRest or `pg_dump` plus WAL archiving
- **Garage or MinIO** for uploads
- **systemd timers** for scheduled jobs
- logs to journald, metrics with Prometheus if we want them
- everything defined in this repo, so any host can rebuild it from scratch

## database: PostgreSQL or SQLite/libSQL?

short answer: **PostgreSQL is the destination.** libSQL/SQLite stays a
possible stepping stone, not the finish line.

| | PostgreSQL | SQLite / libSQL (self-hosted `sqld`) |
|---|---|---|
| license | PostgreSQL License (FLOSS) | public domain / MIT |
| writes | many at once (MVCC) | one writer at a time |
| closeness to D1 | needs real SQL porting | basically the same SQL, easy |
| ops | a real server, but extremely well understood | tiny, but the self-hosted server story is younger |
| managed hosting | everywhere, on every host | rare |
| search | `tsvector`/GIN, good | FTS5, what we use today |
| tools | pg_dump, pgBackRest, logical replication, huge ecosystem | fewer |

why Postgres wins for the main instance: a forum is write-heavy at spikes,
managed Postgres exists at nearly every host (which is the whole point of
being able to move), and the backup and replication tooling is mature. the
cost is porting our SQLite-flavoured SQL once.

how much is that? rough count of files that use SQLite-only features
(2026-12-17, `grep`): FTS5/MATCH in 88 api files and 7 migrations,
`INSERT OR IGNORE/REPLACE` in 17, `strftime/datetime` in 14, `json_each`
and friends in 10, `RETURNING` in 8, `COLLATE NOCASE` in 4, `GLOB` in 2,
`last_row_id` in 20, and `AUTOINCREMENT` in 25 migrations. that's real work
but bounded and greppable. (the MATCH count is loose: the pattern also hits
ordinary words, so treat it as an upper bound.)

## from D1 to Postgres (the data path)

1. **adapter (done).** all code talks to `ForumDb`.
2. **dialect layer.** add a `postgres` driver that maps `?` to `$n`, turns
   `meta.changes` and `meta.last_row_id` into `rowCount` and `RETURNING id`,
   and wraps `batch()` in a transaction. the SQLite-only constructs above get
   a small SQL-fragment helper (`nowExpr()`, `upsert()`, `ftsMatch()`), one
   per construct, migrated in reviewable batches like step 1.
3. **schema.** translate `migrations/*.sql` into a Postgres migration set
   (generated, then hand-checked). both sets are tested in CI against the
   same suite: the node:sqlite fake and a throwaway Postgres container.
4. **data.** the D1 export writes plain SQL. a script loads it into a scratch
   SQLite file (we already have `d1-export/load_d1_dump.py` for the local
   load), then copies table by table into Postgres and resets sequences.
   row counts and checksums are compared for every table. migrations are
   checked by name, same as the D1 ritual.
5. **prove it with a test.** a real migration test, not a spot check, runs
   in CI against a seeded D1-shaped database (and, locally, against the
   prod export): it migrates, then compares old and new for primary keys
   (ids unchanged, sequences reset past the max), timestamps (same
   instants, same unit), every foreign-key relationship (no orphans, same
   row counts per parent), boolean and NULL handling, unicode text, and
   **legacy rows**: the old shapes that earlier migrations left behind
   (removed-feature tables like tags and private notes that we kept on
   purpose, rows from before later columns existed). it also checks the
   per-table row counts and a checksum.
6. **rehearse.** restore from a fresh export into a scratch Postgres at
   least three times. time it. write down the downtime.
7. **cutover.** read-only mode on the Worker, final export, import, point
   DNS, watch. the old Worker stays one DNS flip away until we trust the
   new one. session tokens are stored as one-way hashes, so existing logins
   either carry over or members sign in again (decided then).
8. **Wempo Accounts** moves in the same window, since the two share the
   database.

## exit tests

a plan on paper doesn't count. every quarter from 2027 on (and before any
cutover) somebody proves a complete deployment can be rebuilt **without a
Cloudflare account**:

1. on a clean machine, follow `deploy/README.md` only
2. restore the newest backup into it
3. run the full test suite against it, and click through sign-in, posting,
   search and an admin page
4. write the date, the time it took, and everything that needed a
   workaround into `deploy/exit-tests.md`. a failure is a bug with the same
   priority as a broken release.

until the Postgres driver exists, the exit test covers what is already
possible: building the container image, running the suite locally, and
restoring a D1 export into a scratch database.

## hosting acceptance criteria

these are formal, not preferences. a managed host or panel is only
acceptable for the main instance if it passes **all three**; a failure on
any one is a no, however nice the dashboard is.

- **H1, open management layer.** the provider's own control plane (the thing
  that provisions, updates and backs up our servers) is open source under a
  FLOSS license we can read and run. hosting open-source apps doesn't count:
  a proprietary orchestrator is still a proprietary dependency.
- **H2, reproducible deployment files.** everything needed to rebuild the
  service lives in files we hold (Compose, Caddyfile, systemd units, backup
  script, config). no click-ops that exist only in their dashboard.
- **H3, full-service migration path.** we can move the whole running
  service (app, database, uploads, secrets, scheduled jobs, DNS) to another
  operator, and we have actually done it once in a rehearsal.

the table below is checked against H1 to H3.

## phases

- **done (2026-12):** adapter, this plan, a `deploy/` skeleton, the first
  Postgres driver, tests stay local.
- **the 5.x → 6.x migration period (started 2026-12-17, Wempo's call):** one
  move only, **D1 → Turso** (hosted libSQL, so the same SQLite SQL). the
  forum keeps running as a Cloudflare Worker and reaches Turso through the
  `ForumDb` port. it ends when wempos-forum.com runs 6.x reading Turso.
- **2027:** everything else in the register (runtime, assets, rate limits,
  cron, AI, Accounts) moves on the original track: a container image,
  Compose + Caddy + backup config in `deploy/`, a staging copy with no
  Cloudflare account. Postgres stays the long-term database; the Postgres
  driver and translator already on main carry on from here.
- **2028:** Cloudflare account access is removable without anything falling
  over.

## the 5.x → 6.x migration period (Wempo, 2026-12-17)

- **scope: the database only.** "the only migration is the d1 to a more
  limitless provider" (Wempo). D1's free plan caps rows read per day (we hit
  5M on 12-17); the rest stays on Cloudflare for now.
- it **starts now**. Wempo can't keep maintaining 5.x while it runs, so 5.x
  gets **no more feature or polish releases**. what's on prod stays up as it
  is. a 5.x patch only happens if Wempo asks for one himself (prod down, a
  security hole). the period ends with **6.x on prod, reading Turso**.
- every release, the sign-up and the cutover still need Wempo's OK in his
  own words.
- **the host doesn't have to be FLOSS, it has to be untethered** (Wempo):
  a standard format, a full export, and an easy move to another host or to
  self-hosting. Turso passes: a database exports as a plain SQLite file, and
  libSQL's server (`sqld`) is open source (MIT), so the same data runs on
  our own box.
- why Turso (picked by Wempo on 2026-12-17, limits checked that day on each
  provider's own page): prod D1 is 164 MB and reads about 1-2M rows on a
  normal day (~35M a month, up to 7.3M on the worst day). the Worker stays
  on the free Workers plan, never the paid one.
- **on hold (2026-12-17 23:33 UTC):** signing up showed that Turso now runs
  under Supabase's terms of service (Supabase announced buying Turso in
  October 2026). those terms offer no data processing addendum on the free
  plan and speak of business use. until Wempo decides that's OK, nothing
  real goes to Turso: no sign-up, no member data. everything below runs on
  beta and local copies only. the exit path is unchanged (SQLite export,
  self-hostable `sqld`), and if Turso is dropped, the same driver talks to
  our own `sqld`.
- **decided 2026-12-18 (Wempo): the forum stays on D1.** no Turso, no
  self-hosted sqld move. the libSQL driver, `turso:*`/`libsql:*` scripts,
  the usage guard and the guide stay on main, switched off (nothing uses
  them unless `TURSO_DATABASE_URL` is set). Accounts PR #18 stays an
  unmerged draft. everything below is kept as notes, not a plan.
- **self-hosting instead (Wempo, 23:45 UTC: "what if i just host the
  turso")**: run our own `sqld` on his Mac or a VPS, same driver, no Turso
  account. how-to, keys/tokens and `pnpm turso:push` for the import:
  [docs/self-host-libsql.md](self-host-libsql.md).

  | option (free plan) | verdict | why |
  | --- | --- | --- |
  | [Turso](https://turso.tech/pricing) | **picked** | 5 GB, 500M rows read and 10M rows written a month, same SQL, so almost no port. catch: going over any monthly quota blocks the databases until the next month, so we guard usage ourselves (below) |
  | [Aiven](https://aiven.io/docs/platform/concepts/free-plan) Postgres | runner-up | always-on 1 GB, no usage cap, but needs the whole Postgres port first and has no pooler |
  | [Supabase](https://supabase.com/pricing) Postgres | no | 500 MB, 5 GB egress a month (images live in the DB today), no backups, plus the Postgres port |
  | [Neon](https://neon.com/pricing) | no | 100 compute-hours a month; our traffic never idles, so ~180 needed |
  | [Prisma Postgres](https://www.prisma.io/pricing) | no | 200k operations a month, about 3 days of ours |
  | [Hyperdrive](https://developers.cloudflare.com/workers/platform/pricing/) | n/a | 100k queries a day account-wide on free; prod plus beta peak near that |

- the catches, handled in code (all on main 2026-12-17):
  - **driver:** `api/core/forum-db-libsql.ts`. `forumDb(env)` uses Turso
    when `TURSO_DATABASE_URL` is set and D1 when it's empty, so the switch is
    one variable each way. the whole suite runs on both
    (`FORUM_TEST_DRIVER=libsql node --test`). Wempo Accounts shares the
    database, so it gets the same switch
    ([Accounts PR #18](https://github.com/Wempo-s-Silly-Projects/wempo-accounts/pull/18),
    draft: Accounts main auto-deploys, so it merges on cutover night only).
  - **subrequests:** on the free Workers plan one request can make 50
    outbound fetches, and every Turso call over HTTP is one. each request
    gets its own view of the client that counts calls and remembers config
    reads; search checks visibility in one batch. in libsql test mode
    `call()` fails any request over 40 calls (worst route today: 28,
    `/api/me/export`).
  - **monthly cap:** `api/core/turso-usage.ts` reads the org's usage from
    the Turso Platform API every 15 minutes (no database reads), warns from
    80%, and at 95% turns on the quota hold (migration 0124), which shows
    the maintenance page (upkeep scene) instead of letting Turso block the
    database. below 90% (a new month) it lifts the hold.
  - **migrations:** `wrangler d1 migrations` doesn't reach Turso, so
    `pnpm turso:migrate` applies `migrations/*.sql` by name into the same
    `d1_migrations` table, one transaction per file, and checks the name is
    there afterwards (NAME-PRESENCE). `--dir ../wempo-accounts/migrations`
    does Accounts.
  - **backups:** `turso db export wempo-forum --output-file <dated>.db`
    nightly on Wempo's Mac (launchd), kept 14 days, so Turso is never the
    only copy. Turso's own point-in-time restore on free is 1 day.

### cutover runbook (only after Wempo's OK on the terms and the night)

dry run done 2026-12-17 on a local copy of the prod export: load ~5 s,
integrity ok, 0 FK violations, 23 pending migrations applied in 0.5 s, every
existing table kept its row count.

1. **on turso.tech** (Wempo): sign up (free plan), install the CLI
   (`brew install tursodatabase/tap/turso`), `turso auth login`.
2. **rehearse on beta first**: same steps with the beta export and a
   `wempo-forum-beta` database, secrets on the beta environment only.
3. **freeze**: set `MAINTENANCE_MODE=moving` on the forum Worker (Blaxel
   carries the boxes; writes stop). Accounts goes read-only behind it.
4. **export**: `pnpm exec wrangler d1 export wempo-forum-data --remote
   --output wempo-forum.sql` (a fresh one, taken after the freeze).
5. **build + check locally**: `pnpm turso:load wempo-forum.sql
   wempo-forum.db`, then `pnpm turso:migrate --url file:wempo-forum.db`,
   `pnpm turso:migrate --url file:wempo-forum.db --dir
   ../wempo-accounts/migrations`, then `pnpm turso:check
   file:wempo-forum.db`.
6. **import**: `turso db import wempo-forum.db` (the database is named
   after the file). then `pnpm turso:check <libsql url>
   file:wempo-forum.db` must say the row counts match on every table.
7. **secrets** (typed in, never pasted into chat or files):
   - `turso db show wempo-forum --url` → `TURSO_DATABASE_URL`
   - `turso db tokens create wempo-forum` → `TURSO_AUTH_TOKEN`
   - `turso auth api-tokens mint usage-guard` → `TURSO_PLATFORM_TOKEN`
   - your Turso org slug → `TURSO_ORG`
   - forum: `pnpm exec wrangler secret put <NAME>` for each (stdin
     prompt). Accounts needs only the first two.
8. **ship**: the forum release with the driver (Wempo's OK, the normal
   release gate) and Accounts PR #18 merged.
9. **unfreeze**: unset `MAINTENANCE_MODE`, click through sign-in, a post, a
   reply, an image, a DM.
- **rollback**: delete `TURSO_DATABASE_URL` from both Workers. they go
  straight back to D1, which still holds everything up to the freeze.
  writes made on Turso after the unfreeze would need copying back (`turso
  db export` + `pnpm turso:check` to see the diff), so roll back early or
  not at all.
- while the database moves (freeze writes → D1 export → import into Turso →
  row counts, integrity and spot checks from the data path above) the site
  shows a **maintenance page with an animation of Blaxel** (our mascot,
  drawn fresh as SVG for this page: the `blaxel.png` in wempo-accounts has
  no licence or source on record, so it isn't copied) carrying posts,
  members, images and the rest over to the new home. it has a second
  **maintenance scene** (Blaxel doing upkeep with a wrench) for any other
  planned downtime during the period ("smiramemce" in Wempo's message meant
  maintenance).
- how it's built (main 4d83c0c, see `docs/automatic-maintenance.md`):
  - `public/maintenance.html` behind the Worker's maintenance switch:
    `MAINTENANCE_MODE=moving` shows the move, `on`/`true`, the automatic
    monitor or the quota hold show upkeep. it needs no database, so it works
    mid-move.
  - CSS animation with a still frame for `prefers-reduced-motion`. copy is
    ChatGPT's pick ("{siteName} is moving your data to a fresh new
    home:3", "Check back soon.", no progress bar), under `maintenance.*` in
    every locale. no innerHTML, AGPL headers.
  - it gets used in every cutover rehearsal, so the real night isn't its
    first run.

## managed hosting options

Wempo wants someone else to run the servers, with a stack that is FLOSS and
reproducible. judged on the three criteria above (H1 open management layer,
H2 reproducible deploy files, H3 full-service migration path). the
"platform FLOSS?" column is H1 and "reproducible?" is H2. H3 can only be
proven by a rehearsal, so no option passes it yet. sources are the providers' own pages, read
2026-12-17. this is research, not an audit, and nothing was signed up for.

| option | runs our app? | platform FLOSS? | reproducible? | verdict |
|---|---|---|---|---|
| **Coolify Cloud** (or self-hosted Coolify) | yes, any Docker/Compose app, plus Postgres and S3 backups | **yes**, Apache-2.0, and Coolify Cloud runs the same open code | yes: you own the servers, apps are plain Docker | **best fit** if we want a panel. note you still rent and patch the VPS yourself |
| **Dokploy** | yes | mostly (Apache-2.0, but a `/proprietary` folder is source-available) | yes, Compose | fine, but the mixed license is a mark against it |
| **Elestio** | yes, "custom docker-compose" CI/CD, plus managed Postgres | the apps are open source, but we found no sign that Elestio's own management layer is FLOSS | the Compose files are yours, you can bring your own VM | good operations, **fails the FLOSS-platform check unless verified** |
| **Nhost** | only partly: it is a backend (Postgres, Hasura, auth, storage) with "Run" for custom containers | **yes**, MIT, self-hostable via docker-compose | yes | wrong shape: it would want our API reshaped around Hasura and its auth. not a fit |
| **LibOps** | no: templates exist only for library apps (Islandora, Drupal, WordPress, OJS, Omeka, ArchivesSpace) | its tooling (`sitectl`, `cloud-compose`) is open Docker Compose and Terraform | yes | right idea, wrong audience. we can copy the pattern (a Compose repo plus Terraform), not the service |
| **Omega8 (BOA)** | no: hosts Drupal, Backdrop, Grav, Textpattern | BOA is FLOSS (free on its LTS branch) | yes | great reproducibility story, but it doesn't run a Node/Postgres app |
| **Perimattic ManageStacks** | no: runs a catalog of unmodified open-source apps (from $11/mo each) on AWS, Azure or GCP | the catalog apps are open source; the platform itself isn't shown to be | data export at any time | can't host our custom forum. Postgres only |
| **OpenHosst** | probably (git repo to a container server) | not verified | not verified | marketing page only, unverified. skip unless it earns it |
| **Reployed** | unknown | not verified | not verified | no usable source found, skip |
| managed Postgres + our containers (Scalingo, Clever Cloud, or any EU host with Postgres) | yes | no, the platforms are proprietary, but the components are standard buildpacks, Docker and Postgres | yes, so it is easy to leave | acceptable fallback: keeps Postgres and Docker the only dependencies |

my pick, in order:

1. **our own deploy repo, run on a rented plain VPS** (Caddy + Compose +
   Postgres + Garage + systemd). zero platform lock-in, and it is the
   baseline everything else gets compared against.
2. **add Coolify** on top (self-hosted or Coolify Cloud) if Wempo wants a
   panel and rollbacks instead of ssh. it is Apache-2.0 and the apps stay
   plain Docker, so dropping it costs nothing.
3. a **managed host that gives us just a VM or just Postgres** is fine, as
   long as everything else stays in `deploy/` so another operator could
   rebuild it.

what we won't do: sign up for a platform whose control plane isn't FLOSS and
call that independence.

## what goes in the repo so any host can rebuild it

`deploy/` (a skeleton lands with this plan, not runnable yet, because the
forum still runs only as a Worker):

- `compose.yaml`: forum, accounts, Caddy, Postgres, Garage
- `Caddyfile`: HTTPS and routing
- `backup.sh` and a systemd timer: nightly dump, upload to object storage,
  and a documented restore
- `README.md`: the rebuild steps, written so a stranger can follow them

## the independence acceptance test (final milestone)

the last thing that has to pass before we say "independent". two halves,
because running the code elsewhere is only half the job:

- **software portability:** the code, schema and data run somewhere else.
- **operational portability:** we can also **operate, maintain, restore and
  update** it there.

the test: starting from **a clean machine, a fresh checkout, the documented
secrets and configuration, and a copy of the migrated backups**, the team
brings the complete production-equivalent forum online, then restores a
backup and ships an update, **without**:

- Cloudflare credentials,
- proprietary deployment services,
- any undocumented manual step (if somebody had to remember it, it fails),
- access to the original hosting provider.

pass means all of it: the site is up, sign-in works through Wempo Accounts,
a restore from backup works, an update (new image, migrations, restart)
works.

**it has to be run by someone who didn't write the instructions.** the
person (or agent) who built the deployment carries assumptions in their
head that never made it onto the page, so they can't be the one who tests
it. a fresh Claude session with no context counts, as long as it gets only
the repo, the documented secrets and the backups, and nobody answers
questions out of band. every question it has to ask is a docs bug.

rules for every run of this test:

- **no shortcuts and no help from the author.** no undocumented tricks, no
  "oh just run this".
- **log everything that goes wrong.** every missing prerequisite, ambiguous
  step and failed command goes into `deploy/exit-tests.md`.
- **fix the docs, then run it again** with another fresh session. a run
  that needed fixes doesn't count as a pass.
- **verify the result, not the commands.** running every step without
  errors proves nothing. the tester checks the forum actually works: pages
  load, sign-in works, a post can be made, search answers, a backup
  restores and an update applies.
- **CI runs it too.** `deploy/acceptance/run.sh` does the clean-machine
  install, restore, update and smoke checks for the
  [self-hosted forum](self-hosting.md) on SQLite, every Monday and whenever a
  change touches it (`.github/workflows/self-host-acceptance.yml`).

### restore is its own test

a fresh install that comes up proves nothing about backups. so restoring
is tested **separately from deploying**: one job builds and starts an empty
forum, a different job takes a backup of a seeded forum, wipes a second
machine, restores onto it, and then checks the data. a deployment test that
passes while the restore test fails is still a failing milestone.

### what the CI job checks

`deploy/acceptance/run.sh` proves each of these in a clean Debian container.
Cloudflare's names and addresses are blocked for the running forum, and any
try counts as a failure. the installer is the one exception: it downloads
Node, the forum's packages, Caddy and Go from their own sites, and some of
those (the package registry, for one) sit behind Cloudflare's network. it
needs no Cloudflare account for that. sign-in here is the forum's own, not
Wempo Accounts.

- sign-in works and the session survives a restart
- creating a post, then reading it back
- uploading an attachment, then fetching it
- database backup, then restore into an empty database
- foreign-key and data-integrity checks after a restore (no orphans, row
  counts and checksums match)
- background jobs run and notifications are delivered
- restarting every service loses no state

**CI uses disposable test data only.** seeded fake members and posts, made
fresh on every run. never production credentials, never a real export,
never live user data. the prod export stays on Wempo's machines.

the quarterly exit tests above are rehearsals for this one, and the same
rules apply to them.

## done means

ChatGPT's acceptance list, tightened (the independence test above is the
last item):

- wempos-forum.com serves the self-hosted instance
- accounts and sessions are handled safely, and Wempo Accounts works with no Cloudflare
- every table migrated and verified (counts and checksums)
- uploads live on storage we control
- email and notifications work with no proprietary service (recovery email goes through the swappable `api/core/mailer.ts`)
- AI features run against a replaceable backend and stay report-only
- backups and restores work with no Cloudflare, and have been rehearsed
- a fresh install from this repo's instructions works on a clean machine
- the Cloudflare account can be closed without taking the forum down
- the independence acceptance test passes
