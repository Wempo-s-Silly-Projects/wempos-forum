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
