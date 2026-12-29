<!--
Copyright 2026 ItsWempo
SPDX-License-Identifier: AGPL-3.0-or-later
SPDX-FileCopyrightText: 2026 ItsWempo
-->

# deploy: run the forum on your own Linux machine

how to use it: [docs/self-hosting.md](../docs/self-hosting.md). the short
version is `sudo bash install.sh`, then `sudo forumctl help`.

## what's here

| file | what it is |
|---|---|
| `install.sh` | the one-command installer (and what `forumctl update` runs) |
| `forumctl.sh` | installed as `forumctl`: status, logs, backup, restore, update, rollback |
| `versions.env` | pinned Node, pnpm, Caddy and Go versions |
| `../Dockerfile` | the container image: same runtime as `install.sh`, built from source |
| `compose.yaml` | Docker: the forum image plus Caddy for HTTPS (`docker compose up -d --build`) |
| `Caddyfile` | Caddy's settings for `compose.yaml` (the installer writes its own) |
| `container/forumctl.sh` | `forumctl` inside the image: start, backup, verify, restore, counts |
| `container/update.sh` | Docker update: back up, build, switch, roll back by itself |
| `systemd/` | the forum and Caddy services, and the nightly backup timer |
| `host/start.js` | entry point: registers the loaders and starts the forum |
| `host/server.js` | HTTP server in front of the unchanged `worker.js`, plus the timed jobs |
| `host/http.js` | turns Node requests into the ones the forum reads, and works out whose address it is |
| `host/sqlite-d1.js` | D1-compatible database over Node's built-in SQLite |
| `host/migrate.js` | applies `migrations/` and `migrations-search/` by name |
| `host/assets.js` | serves `public/` the way Workers Static Assets does |
| `host/limiter.js` | the rate limits, from the rules in `wrangler.toml` |
| `host/guard.js` | per-address flood limits and body size cap |
| `host/cache.js` | the Cache API Workers would supply |
| `host/config.js` | reads `forum.env`, `secrets.env` and the environment |
| `host/ctl.js` | secrets, backup, verify, restore, counts, migrate, import |
| `host/backup.js` | makes, checks and restores backups |
| `host/import-d1.js` | brings in a database exported from Cloudflare |
| `host/loader-hooks.js` | lets Node import `.wasm` and `.yaml` like Wrangler does |
| `exit-tests.md` | log of the drills we ran, failures included |

## old sketch, not used

`backup.sh` (`pg_dump`) is from the earlier Docker + Postgres idea in
[docs/off-cloudflare.md](../docs/off-cloudflare.md). nothing uses it; it's
kept for reference. (`compose.yaml` and `Caddyfile` from that sketch were
replaced by the runnable Docker setup above, which uses SQLite and the
forum's own sign-in.)

## test it

```sh
node --test tests/selfhost-*.test.js
```
