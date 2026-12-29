<!--
Copyright 2026 ItsWempo
SPDX-License-Identifier: AGPL-3.0-or-later
SPDX-FileCopyrightText: 2026 ItsWempo
-->

# exit test log

one entry per run of the drills in [docs/off-cloudflare.md](../docs/off-cloudflare.md).
a failed run stays in this file. the criteria are never weakened to make a
run pass.

## 2026-12-17: logical backup/restore, mechanics only (drill 1 of 3)

**who ran it:** the same Claude session that wrote the plan. so this does
**not** count as the independent clean-machine test. it only proves the
commands work.

**what it is:** a throwaway PostgreSQL 16 cluster, synthetic data (200 users,
2000 posts, 3000 replies, unicode text, a self-referencing foreign key),
never any production data.

**commands:** `pg_dump -Fc` (what `deploy/backup.sh` does, minus
`docker compose exec`), `dropdb`, `createdb`, then
`pg_restore --clean --if-exists --exit-on-error` into a new database.

**results:**

- same counts before and after (200 users, 5000 posts) and an identical md5
  over every row (`80309e0b3976ce1e6464b9fe876d444e`)
- 0 orphan authors, 0 orphan parent links
- the foreign key is still enforced after the restore
- the identity counter continued from the max id (5000, then 5001)
- the data was still there after a service restart
- dump, drop and restore took 0.15 s at this size

**not covered, still open:**

- the real forum schema. its SQL is SQLite-dialect and can't load into
  Postgres yet (see the SQL port in the plan).
- the full test suite on Postgres. same reason.
- `backup.sh` itself, which needs the Compose stack (not runnable yet).
- drill 2, full deployment recovery. needs container images.
- an independent run by a fresh session with no context.

**gaps found:** none in the commands. one environment note: a Postgres
server refuses to run as root, so the drill ran it as the `postgres` OS user.

## 2026-12-17: Postgres driver against a real throwaway PostgreSQL 16

`FORUM_PG_TEST_URL=<throwaway db> node --test tests/forum-db-postgres-live.test.ts`:
**5/5 pass.** It covers binding, `last_row_id` via the added `RETURNING *`,
booleans stored as 1/0, `count(*)` coming back as a number (pg returns
strings unless told otherwise; `tests/helpers/pg.ts` fixes that), case-
insensitive `LIKE`, `INSERT OR IGNORE` on a duplicate, both `strftime` ports
against JS time, a foreign-key error rejecting, a failed batch rolling back,
and 20 concurrent batches with no lost writes. Synthetic tables only, the
database was thrown away after.

Still open: the forum's own schema and the full suite on Postgres (the SQL
port), drill 2 (full deployment recovery), and the fresh-agent run.

## 2026-12-26: self-host unit tests and repo checks

**not** a clean-machine drill: the installer and `forumctl` were not run.
Local data in temp folders only. Node 22.24.0 (the installer pins 26.15.1).
The results below are from two runs; the second is after rebasing on `d5a0a5a`.

First run, on `3667ff5`:

- the four test files added today (database, migrations, assets, ctl): 18 of
  20 passed. Both failures were real bugs, now fixed: `raw()` dropped a
  repeated column name, and a refused backup left its unpacked copy (secrets
  included) in the data folder. Then 20/20.
- `shellcheck deploy/*.sh`: **failed** (SC2337 in install.sh; SC2034 and
  SC2012 in forumctl.sh).

Second run, on `d5a0a5a` plus these changes:

- `bash scripts/check.sh`: **FAILS**. Lint passes. 3906 tests: 3897 pass, 4
  fail, 5 skipped. The 4 failures (`fuzz-handlers`, `fuzz-validators`,
  `profile2-css-sandbox`: no default export from `fast-check`; `iconify-icons`:
  `docs/svgkit-icons.md` out of date) fail the same way on
  `origin/development`. Typecheck has 49 errors, all from `fast-check`, the
  same count as `origin/development`.
- `reuse lint`: compliant (1970/1970 files).
- `shellcheck deploy/*.sh`: clean.
- Found by reading, not by running: `forumctl update` calls the installer
  without `--domain` or `--port`, so it rewrites the web server config without
  them. Fixed in `171ac32` (see the next entry).

## 2026-12-26 16:00 UTC: reinstall, backup, restore, update drill (`171ac32`)

Clean-machine container (debian:13, an earlier install already on it), source
copied in with `git archive`, written and run by the builder (so it is **not** a
sealed or fresh-session run). Empty forum (0 users, 0 posts).

- `install.sh --source … --port 8790` over the existing install: 42 s, exit 0.
- Rerun with no options: `PORT=8790` kept in `forum.env`, `install.conf` and
  the Caddyfile. (Before `171ac32` this would have dropped back to 8787.)
- `forumctl backup`: 127 tables, 42 KB, then `forumctl restore` of that file:
  every table matched, forum healthy again.
- `forumctl restore` of a junk file: refused by verify, nothing changed, home
  page still 200.
- `forumctl update --source …`: new release, restart, health check passed,
  home 200, port still 8790.
- Whole drill: 171 s.
- Not covered yet: an update that fails and rolls back, a restore with real
  data and pictures, a `--domain` install (needs a real domain and DNS).

## 2026-12-26 16:05 UTC: rehearsal on the real Dec 17 export (`ce9b2e0`)

Private, on this build machine only (the export holds member data; it was not
copied anywhere else, and no rows are quoted here). Builder-run, not sealed.

- `ctl import-d1` on the 323 MB export: 15.8 s. 136 users, 992 posts, 32 newer
  migrations applied on top, 0 broken links between rows, 777 public posts put
  in search.
- `ctl backup` → 160 MB file → `ctl restore` into an empty data folder: **every
  table's row count and checksum matched** (183 tables, picture chunk tables
  included).
- Served the restored copy and asked for all 135 pictures: 129 served, every
  one with bytes; where a hash is stored, it matched (100 of 100). The 6 that
  weren't served have no bytes in the export itself (5 GIFs whose `gif_chunks`
  rows are missing, 1 legacy picture with no chunks), so the live site can't
  serve them either. Home, post list, sitemap and search all answered 200.

## 2026-12-26 16:08 UTC: an update that fails and rolls back (`ce9b2e0`)

Same container as the 16:00 drill. A copy of the source with
`throw new Error(...)` added to the end of `worker.ts`, then
`forumctl update --source <that copy>`.

- A good update first: passed.
- The broken update: installed, restarted, failed its health check, **rolled
  back by itself** to the release before it, and exited non-zero with a clear
  message. 133 s. Same release afterwards, home page 200, row counts
  unchanged.

## 2026-12-26: browser walkthrough (`deploy/e2e/walkthrough.mjs`, Chromium)

Builder-side agent, on a clean install in a container. All steps passed: real
Anubis CAPTCHA solve, owner setup with the key, sign out, member sign-up, post
with a picture, owner reply, picture shows (labelled "awaiting review" for
member uploads), search finds the post, password sign-in again, admin panel,
change a setting and see it. Screenshots: `/mnt/project-files/self-host/screens/`.
Forum issues it found (not self-host bugs, same on Cloudflare): the `/setup`
owner has no country/age stored, so their first post asks for them via the top
banner; the setup page's help text mentions Wrangler; sign-ups work before an
owner exists.

## 2026-12-26 16:40 UTC: Docker image and compose drill (`b0fdb7a`)

Builder-run on this build machine (Docker 29.10.2, Compose 5.8.1), not sealed.
Made-up data only. Sandbox-only difference: the image's build stage used
`BUILD_BASE=` a copy of the pinned Debian image with this sandbox's proxy CA
added (the build downloads over HTTPS through that proxy); the runtime stage
is the pinned image unchanged. Ports 18080/18443 and `CAPTCHA=off` (so curl
can use the API) came from `deploy/.env`.

- `docker build` from scratch (Node, pnpm, Go checksum-checked; Anubis built
  from source): 102 s, image 609 MB, runs as uid 10001.
- First try of `docker compose up` **failed**: Caddy's fixed address
  (172.31.240.2) had already gone to the forum container. Fixed in the same
  commit with `ip_range` (other containers get .8 to .15 only).
- `docker compose up -d` on an empty volume to home page 200 over HTTPS:
  6.5 s (secrets made, 107 + 1 migrations applied). `/api/version` 200 with the
  build's commit. `secrets.env` is mode 600.
- Owner via the API (`/api/session` → `/api/setup` with the key from
  `forumctl setup-key`), facts (`/api/me/facts`), one post: 201, 200, 201.
  The first attempt got 401 "captcha required" with Anubis on, as expected.
- `forumctl backup`: 0.5 s, 43 KB, 127 tables. `backup -` to the host: 0.5 s.
- Junk file: `verify` and `restore` both refused it (exit 1), nothing
  changed. `restore` while the forum runs: refused with the stop/run/start
  commands.
- Restore into a fresh volume (another compose project): 1.4 s, then start
  1.8 s. Counts identical: 127 tables, 116 rows, 1 user, 1 post.
- Stop, restore the same backup over the live volume, start: 4.8 s, safety
  backup `forum-before-restore-*.tar.gz` written, counts unchanged, home 200.
- `container/update.sh` (good update to `b0fdb7a`): 147 s, health check saw
  the new commit, counts unchanged.
- `container/update.sh` from a copy with `throw` added to `worker.ts`: built,
  failed its health check, **rolled back by itself** (old image re-tagged,
  pre-update backup restored), exit 1 in 132 s. Same commit answering
  afterwards, home 200, counts unchanged.
- Not covered: a real `DOMAIN` certificate (needs DNS), arm64, Anubis on with
  a real browser in the container, pictures in the backup.
- Rough edge seen: `ctl.ts verify` of a non-gzip file prints a Node stack
  trace before refusing (same on the installer's forumctl).

## 2026-12-26 17:43 UTC: acceptance test, first run (`55b4519`): FAILED

`deploy/acceptance/run.sh` in a fresh privileged debian:13 container, builder-
run, made-up data only. 9 checks passed, then **failed** on "backup, restore
into an empty data folder": `crawler_budget` and `page_view_counts` differed
after the restore. No data was lost: `forumctl` loads the home page to see if
the forum is healthy, and the forum counted that as a visit.

Fixed in `399b667`:

- the health check asks not to be counted (`DNT: 1`), so restarts stop adding
  visits to the owner's numbers
- the test now also checks the backup file itself against the source, every
  table, no exceptions. After a restore only the two running tallies
  (`automatic_maintenance_state`, `crawler_budget`) may differ in content, never
  in row count
- `forumctl` counted dead processes as running in a container without an init
  and waited 20 s for each: a restart took 43 s, now 5 s
- the installer and the docs printed a wrong path for the local certificate

## 2026-12-26 17:49 UTC: acceptance test, second run (`399b667`): PASSED

Same setup, new container. All 12 checks, 2 min 1 s: install 39 s, restore
matched the source on all 142 tables, update kept everything. The running
forum sent 0 packets to Cloudflare or to its blocked names. Downloads made by
the installer aren't in that count (see off-cloudflare.md).

## 2026-12-26: acceptance runs since

Builder-run, a new debian:13 container each time, made-up data only.

| commit | result |
|---|---|
| `845e662` | 12 of 12 |
| `7d0469b` (test made stricter: rollback, own port kept, damaged backups) | 13 of 13 |
| `75a2776` | 13 of 13 |
| `1c045c6` (47 newer development commits merged in) | 13 of 13 |
| `762f762` (25 more) | 13 of 13 |
| `29a74ff` | 13 of 13 |

Also a builder rehearsal on `7d0469b`: three broken updates in a row were each
undone and left the right release running, a good update followed, `rollback`
went back twice and politely refused a third time.

## 2026-12-26: sealed tests

Written and run by a separate helper. The builders only get pass or fail and
what a user would see.

- **Run 1, `845e662`: FAILED, 68 of 75.** Four real problems: a clean Debian has
  no `curl` and the guide didn't say so; `verify` left a file in the data
  folder; a restore on a new machine overwrote its port and address; `rollback`
  refused after a failed update. Fixed in `7d0469b`. The rest failed only
  because `development` didn't have the package yet (the plain download address
  and plain `forumctl update`).
- **Run 2, `7d0469b`: passed, 78 of 78**, with the branch named in place of
  `development`.
- **Run 3, `29a74ff`: passed, 83 of 83** (five new tests for promises the guide
  had gained, none loosened).
- **After the merge, `f304167` on `development`: passed, 8 of 8.** The plain
  download address, plain install and plain `forumctl update` work with nothing
  named. One machine went from `29a74ff` to `f304167`: two new migrations,
  every account, post, picture, key and sign-in kept, then `rollback` across
  that change and forward again. (A first attempt showed 3 failures that were
  the test's own: `development` had moved on while it ran.)
- Not tested: a real domain's certificate, arm64, other distributions than
  debian:13, tampered downloads, the nightly backup firing by itself (its
  schedule was checked and the job run by hand), a real Cloudflare export (the
  sealed test uses a made-up one; the builder rehearsed the real one above).

## 2026-12-26: rebuilds by fresh sessions

Each one: a new session that had only `docs/self-hosting.md` and a bare debian:13
container. Install, owner, first post, backup and verify, second post, restore,
update, status. The bar is two in a row with zero questions and no fixes in
between. The guide copy named the branch where the real one says
`development`.

| run | commit | steps | first post | questions | counts? |
|---|---|---|---|---|---|
| trial 1 | `7d0469b` | 8 of 8 | 107 s | 2: the name and password rules, and what `<your forum>` is | no |
| trial 2 | `762f762` | 8 of 8 | 84 s | 1: which version a plain `update` takes (the test copy had lost the word `development`) | no |
| **1** | `29a74ff` | 8 of 8 | 130 s | none | **yes** |
| **2** | `29a74ff` | 8 of 8 | 105 s | none | **yes** |

Most of the time to the first post went on working out the forum's API with
curl. Not covered by these: `/setup` in a browser, `--domain` (needs real DNS),
systemd, and an update to different code (the branch hadn't moved; the
acceptance and sealed tests cover updates).
