# running our own libSQL server (sqld)

the Turso driver (`api/core/forum-db-libsql.ts`) doesn't care whose server
it talks to. point `TURSO_DATABASE_URL` at **our own** `sqld` and the forum
runs on it, no Turso account, no Supabase terms. this page is how to run
one, on Wempo's Mac or on a rented server (VPS).

everything here was checked against sqld's own source
([tursodatabase/libsql](https://github.com/tursodatabase/libsql),
`libsql-server/src/main.rs`, `auth/`, `docs/DOCKER.md`, `docs/BUILD-RUN.md`,
read 2026-12-17; latest server tag then: `libsql-server-v0.24.33`).

## tursodb is not the server

`tursodb` (the "Turso Database" README) is the new in-process engine: a
library plus a shell, **no network server**. a Worker can't reach it. the
thing that listens on a port is **`sqld`** (libSQL server, MIT). that's what
this page runs. you can keep `tursodb` installed, it just isn't used here.

## what sqld needs from us

- **a data folder**: `--db-path` (env `SQLD_DB_PATH`, default `data.sqld`).
- **an address**: `--http-listen-addr` (env `SQLD_HTTP_LISTEN_ADDR`, default
  `127.0.0.1:8080`). keep it on localhost and put TLS in front.
- **auth**: `--auth-jwt-key-file` (env `SQLD_AUTH_JWT_KEY_FILE`, or the key
  itself in `SQLD_AUTH_JWT_KEY`). it takes an Ed25519 **public** key (PEM
  `PUBLIC KEY`, or the raw key in URL-safe base64). clients send a JWT signed
  with the matching **private** key, algorithm EdDSA. claims sqld reads:
  `a` = `"rw"` (read/write) or `"ro"` (read only; a token without `a` counts
  as `"rw"`), and an optional `exp`. sqld refuses to load a private key, so
  you can't mix them up by accident.
- **without a key file sqld lets anyone in.** never expose it without one.

we make the keys and tokens with our own script (plain `node:crypto`,
tested in `tests/libsql-token.test.ts`):

```sh
pnpm libsql:keys <dir>                                   # jwt-private.pem (0600) + jwt-public.pem
pnpm -s libsql:token <dir>/jwt-private.pem               # read/write token, never expires
pnpm -s libsql:token <dir>/jwt-private.pem --ro --days 30
```

`jwt-public.pem` goes to sqld. `jwt-private.pem` and every token are
secrets: never in git, chat, screenshots or logs. lost the private key?
make a new pair, restart sqld with the new public key, mint new tokens (the
old ones stop working, which is also how you revoke them).

## option A: Wempo's Mac

costs nothing, but the forum is down whenever the Mac is asleep, off,
offline or updating. fine for rehearsals and beta; for prod, the Mac has to
stay on 24/7 (System Settings → Energy → "Prevent automatic sleeping…").

```sh
# 1. install sqld (Homebrew formula from the libSQL team)
brew tap libsql/sqld
brew install sqld

# 2. a home for it + keys (run the keys step inside the forum checkout)
mkdir -p ~/wempo-db/keys
cd ~/path/to/wempos-forum && pnpm libsql:keys ~/wempo-db/keys

# 3. start it (localhost only, auth on)
sqld --db-path ~/wempo-db/data.sqld \
  --http-listen-addr 127.0.0.1:8080 \
  --auth-jwt-key-file ~/wempo-db/keys/jwt-public.pem
```

in a second terminal, check it:

```sh
curl -s http://127.0.0.1:8080/health          # answers with no token
TOKEN=$(pnpm -s libsql:token ~/wempo-db/keys/jwt-private.pem)
curl -s -H "Authorization: Bearer $TOKEN" \
  -d '{"requests":[{"type":"execute","stmt":{"sql":"select 1"}},{"type":"close"}]}' \
  http://127.0.0.1:8080/v2/pipeline           # a result with 1 in it
curl -s -o /dev/null -w '%{http_code}\n' \
  -d '{"requests":[{"type":"close"}]}' http://127.0.0.1:8080/v2/pipeline   # 401: no token, no entry
```

**TLS / reaching it from the Worker.** a home Mac has no public address, so
use a tunnel. Cloudflare Tunnel is free and the domain already lives there
(it's a Cloudflare tie, so on the dependency register; the VPS route below
has none):

```sh
brew install cloudflared
cloudflared tunnel login
cloudflared tunnel create wempo-db
cloudflared tunnel route dns wempo-db db.wempos-forum.com
cloudflared tunnel run --url http://127.0.0.1:8080 wempo-db
```

then `TURSO_DATABASE_URL` is `https://db.wempos-forum.com`. sqld's JWT still
guards it; the tunnel only carries the traffic.

**keep it running.** save as `~/Library/LaunchAgents/com.wempo.sqld.plist`
(swap `/opt/homebrew` for `/usr/local` on an Intel Mac, and `YOU` for your
user name), then `launchctl bootstrap gui/$(id -u)
~/Library/LaunchAgents/com.wempo.sqld.plist`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>com.wempo.sqld</string>
  <key>ProgramArguments</key><array>
    <string>/opt/homebrew/bin/sqld</string>
    <string>--db-path</string><string>/Users/YOU/wempo-db/data.sqld</string>
    <string>--http-listen-addr</string><string>127.0.0.1:8080</string>
    <string>--auth-jwt-key-file</string><string>/Users/YOU/wempo-db/keys/jwt-public.pem</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict></plist>
```

`cloudflared service install` does the same for the tunnel.

## option B: a rented server (VPS)

always on, a few dollars a month (**spending: Wempo's call**). Docker
Compose next to `deploy/compose.yaml`; Caddy gets the TLS certificate on
its own. the server needs a DNS name (say `db.example.org`) pointing at it,
and ports 80 and 443 open. port 8080 is **not** published.

```yaml
services:
  sqld:
    image: ghcr.io/tursodatabase/libsql-server:latest   # use :latest-arm on an ARM server
    environment:
      SQLD_NODE: primary
      SQLD_AUTH_JWT_KEY_FILE: /keys/jwt-public.pem
    volumes:
      - ./sqld-data:/var/lib/sqld
      - ./keys/jwt-public.pem:/keys/jwt-public.pem:ro
    restart: unless-stopped
  caddy:
    image: caddy:2
    ports: ["80:80", "443:443"]
    volumes:
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
      - caddy-data:/data
    restart: unless-stopped
volumes:
  caddy-data: {}
```

```caddyfile
db.example.org {
  reverse_proxy sqld:8080
}
```

make the keys on your own machine (`pnpm libsql:keys`), copy only
`jwt-public.pem` up to the server's `keys/`, keep the private key at home.
`TURSO_DATABASE_URL` is `https://db.example.org`.

## moving the data in

same freeze and export as the cutover runbook in `docs/off-cloudflare.md`;
only the import step changes (no `turso` CLI needed):

```sh
pnpm turso:load wempo-forum.sql wempo-forum.db
pnpm turso:migrate --url file:wempo-forum.db
pnpm turso:migrate --url file:wempo-forum.db --dir ../wempo-accounts/migrations
export TURSO_AUTH_TOKEN=$(pnpm -s libsql:token <dir>/jwt-private.pem)
pnpm turso:push wempo-forum.db --url https://db.example.org    # refuses a non-empty server
pnpm turso:check https://db.example.org file:wempo-forum.db    # "row counts match on every table"
```

`turso:push` copies through the normal client with foreign keys off, keeps
big ids and blobs exact, builds indexes, views and triggers after the rows,
and copies the AUTOINCREMENT counters. on the 2026-12-17 prod copy (into a
local file, nothing left the machine): 170 tables in about a second, and
every schema object, every row and every counter matched the source.

then the Worker secrets, typed in at the prompt (stdin), never pasted
anywhere else: `pnpm exec wrangler secret put TURSO_DATABASE_URL` and
`TURSO_AUTH_TOKEN` (forum and Accounts; beta first). leave
`TURSO_PLATFORM_TOKEN` unset: the usage guard is for Turso's hosted quota
and switches itself off without it.

## backups

sqld keeps a SQLite file plus its write-ahead log in the data folder, so a
copy taken while it runs can be torn. nightly: stop sqld (`launchctl
bootout gui/$(id -u)/com.wempo.sqld` on the Mac, since a plain kill just
gets restarted by `KeepAlive`; `docker compose stop sqld` on the VPS), copy
the folder somewhere else, start it again (`launchctl bootstrap` as above,
or `docker compose start sqld`). it's a
few seconds of downtime, and the forum shows the upkeep page if it notices.
check a backup the same way as the move: open it, `pnpm turso:check`.

## not tested yet

the driver and these scripts are tested against local libSQL files and the
key format against sqld's source, but not yet against a **running** sqld:
first run on the Mac (option A) should do the `curl` checks above, then
`pnpm turso:check http://127.0.0.1:8080` with `TURSO_AUTH_TOKEN` set.
