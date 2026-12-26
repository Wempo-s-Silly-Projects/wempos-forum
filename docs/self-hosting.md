# running your own Wempo's Forum

wanna run your own forum? you can :3 there are two ways:

- **[on your own Linux machine](#on-your-own-linux-machine)** (start here):
  one download, one command, no Cloudflare account.
- **[on Cloudflare](#on-your-own-cloudflare-account)**: the way
  wempos-forum.com runs today.

the forum is free software under the GNU AGPL, version 3 or later: if you run
a changed copy for other people, you must
[offer them its source code](#sharing-your-source-code).

## on your own Linux machine

### what you need

- an x86_64 or arm64 Linux machine with glibc (Debian, Ubuntu, Fedora,
  openSUSE and Arch work; Alpine doesn't, it has no glibc) and root (`sudo`).
  already root (a fresh server or container often has no `sudo` at all)?
  leave `sudo` off every command on this page.
- about 2 GB of RAM (recommended) and 3 GB of free disk.
- an internet connection while installing and updating.
- `curl`, for the download below. most systems have it, but a bare Debian or
  Ubuntu doesn't. get it with:

  ```sh
  sudo apt-get update && sudo apt-get install -y curl ca-certificates
  ```

  the installer gets everything else it needs by itself.
- a domain is optional. without one you can still try everything.

### install

```sh
curl -fsSLO https://raw.githubusercontent.com/Wempo-s-Silly-Projects/wempos-forum/development/deploy/install.sh
sudo bash install.sh
```

got a domain? point its DNS at the machine, then run this as the second
command instead:

```sh
sudo bash install.sh --domain forum.example.org
```

other options: `--port N` (the forum's internal port, default 8787),
`--ref NAME` (another branch or tag), `--source PATH` (install from a folder
or `.tar.gz` you already have), `--no-start`. running the installer again keeps
your data, secrets, domain and port; pass `--domain` or `--port` again only to
change them.

when it's done it prints your forum's address. with a domain that's
`https://forum.example.org`; without one it's the machine's own IP address,
and `https://localhost` works too if you're on that machine.

### what the installer does

1. installs a few system tools with your package manager, if they're missing.
2. downloads Node.js, pnpm, the Caddy web server and (only to build the
   CAPTCHA) Go, at pinned versions, and checks each download's checksum.
3. downloads the forum, installs its packages and builds the CAPTCHA.
4. makes two system users (one for the forum, one for Caddy), your settings
   file and your secret keys. secrets are never printed.
5. installs the `forumctl` command and, with systemd, services that start the
   forum at boot plus a nightly backup.
6. starts the forum and checks that it answers.

### make the owner account

open `/setup` at the address the installer printed (for example
`https://localhost/setup`). it asks for a setup key; get it with:

```sh
sudo forumctl setup-key
```

don't share that key. the setup page only works while the forum has no owner.

no browser on hand, or setting up from a script? make the owner from the
command line instead. it asks for the password (or reads one line from
stdin) and runs the same checks as the setup page. names are 3 to 24 letters,
numbers or underscores, passwords 12 to 128 characters:

```sh
sudo forumctl make-owner yourname
```

the CAPTCHA turns away headless and automated browsers on purpose, so use a
normal browser for the setup page, or `make-owner`. from a script, that's
`printf '%s\n' "$PASSWORD" | sudo forumctl make-owner yourname`. don't run that
line with shell tracing on (`set -x`): it would print the password.

before anyone posts for the first time, the owner included, the forum asks a
**quick check** at the top of the page: country, and birth month and year.
fill it in once and posting works.

the setup page can also name your forum and pick its language (`make-owner`
skips that). change either one later in the **moderation desk**, which is in
the **account** menu: the name is under **branding**.

### HTTPS

- **with `--domain`**: Caddy gets a real certificate for your domain by
  itself. the DNS record has to point at this machine, and ports 80 and 443
  have to be reachable from the internet.
- **without `--domain`**: you still get HTTPS, with Caddy's own certificate
  made on this machine. your browser warns once; click through, or trust
  `/var/lib/wempos-forum-caddy/pki/authorities/local/root.crt`. the
  forum never runs over plain `http`, because sign-in cookies need HTTPS.

**firewall:** let in TCP 80 and 443. the installer doesn't touch your firewall.
the forum's own port (8787) only listens on the machine itself; keep it that
way.

### everyday commands

| command | what it does |
|---|---|
| `sudo forumctl status` | is it running, which version, newest backup |
| `sudo forumctl start` / `stop` / `restart` | what it says |
| `sudo forumctl logs [N]` | the last N log lines |
| `sudo forumctl backup [FILE]` | back up everything now |
| `sudo forumctl verify FILE` | check a backup without touching anything |
| `sudo forumctl restore FILE` | replace the forum's data with a backup |
| `sudo forumctl import FILE.sql` | bring in [a forum from Cloudflare](#moving-a-forum-from-cloudflare) |
| `sudo forumctl update [REF]` | install a newer version |
| `sudo forumctl rollback [--with-data]` | go back one release (up to two) |
| `sudo forumctl counts` | how many tables, rows, users and posts |
| `sudo forumctl setup-key` | the key for the `/setup` page |
| `sudo forumctl make-owner NAME` | make the owner account without a browser |
| `sudo forumctl version` | what the running forum reports |
| `sudo forumctl help` | the list |

no systemd (a container, say)? `forumctl` runs the forum in the background.
run `sudo forumctl start` after a reboot, and schedule your own backups.

some log lines look scarier than they are. `Session terminated, killing shell`
is a normal stop or restart without systemd. the CAPTCHA (Anubis) also warns
that it has no geoip database: it still runs, but its two rules that are
stricter with some countries and networks do nothing without one.

### settings

edit `/var/lib/wempos-forum/forum.env`, then `sudo forumctl restart`.

- `SITE_ORIGIN`: your forum's public address. empty means whatever people typed.
- `CAPTCHA`: `anubis` (default) or `off`.
- `ANALYTICS_ENABLED`: the private [visit counts](#11-visit-counts-optional).
  **on** by default here; set `"false"` to count nothing.
- `SOURCE_URL`: where the footer's **source code** link points.
- `FLOOD_PER_MINUTE`, `FLOOD_BURST`, `FLOOD_CONCURRENT`: flood limits for one
  visitor address. the commented lines in `forum.env` show the usual values;
  0 turns one off.

search already has its own database; turn the **search** module on in the
desk's **modules** page, then open `/search` and build the index once.

### backups

with systemd the forum backs itself up every night at 04:30 (give or take 15
minutes) into `/var/lib/wempos-forum/backups`, and keeps the 14 newest. the
safety backups taken before an update or a restore count toward those 14.

a backup on the same disk won't save you from a dead disk. copy one off the
machine now and then:

```sh
sudo forumctl backup /root/forum-backup.tar.gz
```

**keep backups private.** they hold the databases, your settings **and your
secret keys**. losing `PASSWORD_PEPPER` means nobody can sign in with a
password, and anyone who gets a backup gets your whole forum.

### restore

```sh
sudo forumctl verify /root/forum-backup.tar.gz    # optional: check it first
sudo forumctl restore /root/forum-backup.tar.gz
```

restore checks the backup, takes a safety backup of what's there now, stops the
forum, swaps the data in, checks every table against the backup and starts
again. your address and port (`SITE_ORIGIN` and `PORT`) stay as they are on
this machine; every other setting comes from the backup. the files it replaced
stay in `/var/lib/wempos-forum/before-restore/`
(they hold secrets too; delete them when you're sure).

**moving to a new machine:** install there first, copy the backup over, then
`restore`. the web server's address isn't part of the backup, so give the
installer your `--domain` and `--port` on the new machine.

### update

```sh
sudo forumctl update
```

it backs up, installs the newest `development` version (or the branch or tag
you name), restarts and checks the forum. a plain `update` always takes
`development`, even if you installed another branch with `--ref`: name that
branch again to stay on it. if the new version doesn't come up
healthy, it **rolls back by itself**: old code, and data as it was in the
backup taken just before.

a rerun of `install.sh` or an `update` keeps the `--domain` and `--port` you
installed with (they're saved in `/var/lib/wempos-forum/install.conf`).

`sudo forumctl rollback` goes back one release by hand and keeps your data.
the last two releases stay on the machine, so you can run it twice. an update
that failed and undid itself doesn't count as one.
`--with-data` also restores the **newest** backup, so anything posted after that
backup is gone.

### moving a forum from Cloudflare

already running the forum on Cloudflare? you can bring everything over, pictures
and all.

1. on the computer where you use wrangler, export the live database (it only
   reads; nothing on Cloudflare changes):

   ```bash
   pnpx wrangler d1 export YOUR_DATABASE_NAME --remote --output forum-export.sql
   ```

2. copy `forum-export.sql` to the new machine, then:

   ```bash
   sudo forumctl import forum-export.sql
   ```

it backs up whatever's on the new machine first. Then it loads the export,
checks that nothing in it is broken, brings it up to this version's database,
rebuilds search and starts the forum again. The files it replaced are kept in
`/var/lib/wempos-forum/before-import/`. Members sign in with their old
passwords only if `PASSWORD_PEPPER` in `/var/lib/wempos-forum/secrets.env` is
the same one the Cloudflare forum uses. Copy it over (through stdin or a
file, never in chat or a commit), then run `sudo forumctl restart`.

anything posted on the old forum after you export is not in the copy, so stop
posting there (or put it in maintenance) before step 1.

### with Docker

rather keep it all in containers? same forum, same SQLite, same backups,
just packaged as an image plus Caddy for HTTPS. you need Docker with the
compose plugin (v2.24 or newer) and a copy of the source:

```sh
git clone https://github.com/Wempo-s-Silly-Projects/wempos-forum
cd wempos-forum/deploy
docker compose up -d --build        # first build takes a couple of minutes
```

open `https://localhost/` (Caddy signs its own certificate without a domain,
so your browser warns once). for a real site, point your domain at the
machine first, then:

```sh
printf 'DOMAIN=forum.example.com\nSITE_ORIGIN=https://forum.example.com\n' > .env
docker compose up -d
```

`deploy/.env` is git-ignored. other settings it takes: `HTTP_PORT` and
`HTTPS_PORT` (default 80 and 443), `CAPTCHA=off`, and any `forum.env`
setting; a value there wins over `forum.env`.

make the owner account at `https://localhost/setup` with the setup key:

```sh
docker compose exec forum forumctl setup-key
```

everyday commands, all run from `deploy/`:

```sh
docker compose exec forum forumctl help      # the list
docker compose exec forum forumctl counts    # tables, users, posts
docker compose logs -f forum                 # logs
```

**backups.** they land in the `forum-data` volume, under
`/var/lib/wempos-forum/backups` (the 14 newest automatic ones are kept).
copy one out to this machine, too:

```sh
docker compose exec forum forumctl backup
docker compose exec -T forum forumctl backup - > forum-backup.tar.gz
```

**restore.** stop the forum first. the backup is checked before anything
changes (a bad or damaged file is refused), and what's there now is kept as
`backups/forum-before-restore-*.tar.gz`:

```sh
docker compose stop forum
docker compose run --rm -T forum restore - < forum-backup.tar.gz
docker compose start forum
```

that also works on a brand-new machine with an empty volume, which is how you
move a Docker forum.

**update.** pull the new source, then run the update script. it backs up,
builds, restarts, and if the new version doesn't answer it puts the old image
and the pre-update data back by itself:

```sh
git pull
bash container/update.sh
```

the image before the update stays as `wempos-forum:before-update`.

what's in the image: Debian 13 (pinned by digest), Node, the forum's
packages and the Anubis CAPTCHA built from source with Go, each download
checked against a published checksum, exactly like the installer. it runs as
an unprivileged user (uid 10001). Caddy is the only thing listening on your
ports, and the forum believes the visitor address header only from Caddy's
fixed address on the private network (`TRUST_PROXY`).

### where things live

| path | what's there |
|---|---|
| `/var/lib/wempos-forum/` | your data: `forum.sqlite`, `search.sqlite`, `forum.env`, `secrets.env`, `Caddyfile`, `backups/` |
| `/opt/wempos-forum/` | the program: releases, Node, Caddy and friends |
| `/var/lib/wempos-forum-caddy/` | HTTPS certificates |

### what's not included

some things lean on services a copy on your machine doesn't have:

- the Workers AI features: auto-translate and the WempoGPT / WemposClaude AI
  moderation.
- signing in with Wempo Accounts or Wempo Chat. your copy uses the forum's own
  sign-in.
- there's no visitor country, so country-based consent uses the default.

the running forum never contacts Cloudflare itself. your visitors' browsers do
need the internet: they download a few small libraries from jsDelivr, a public
file host that runs partly on Cloudflare, so pages don't fully load on a network
that's cut off from it. [vendor-libraries.md](vendor-libraries.md) lists them
and what jsDelivr can see.

## why SQLite, not Postgres

- the forum's code already speaks SQLite (Cloudflare D1 is SQLite), so it runs
  unchanged.
- every database migration applies with no changes.
- the database is a plain file, so backup and restore are simple and exact:
  every table is checksummed on the way in and on the way out.
- when we tried translating to Postgres, it accepted 928 of 978 statements, and
  it misreads `?1` numbered parameters.

if a forum outgrows one machine, Postgres is still the documented path: see
[off-cloudflare.md](off-cloudflare.md).

## on your own Cloudflare account

your own copy of Wempo's Forum on your own Cloudflare account :3

**want the easy way?** [the deploy button](../deploy/community/README.md) does
all of this for you, with no terminal. this page is the by-hand way, for when
you want to control every step.

members sign in on the forum itself, so one worker and one D1 database is all
you need. if you run several sites that should share accounts, you can add a
second worker (optional, step 8):

- **Wempo Accounts**, a shared sign-in site
  ([Wempo-s-Silly-Projects/wempo-accounts](https://github.com/Wempo-s-Silly-Projects/wempo-accounts)).
  members sign in there, and it sends them back to your forum signed in.

wempos-forum.com runs with both.

### what you need

- a Cloudflare account (the Workers free plan is enough to start).
- Node.js 22 or newer and [pnpm](https://pnpm.io). use pnpm, not npm.
- this repository, cloned.

### 1. install

```sh
pnpm install
pnpm exec wrangler login
```

### 2. create the database

```sh
pnpm exec wrangler d1 create my-forum-data
```

keep the `database_name` and `database_id` it prints.

### 3. make your wrangler.toml

```sh
cp wrangler.example.toml wrangler.toml
```

`wrangler.toml` is yours and is never committed. open it and fill in every
line marked `CHANGE ME`:

| setting | what to put there |
|---|---|
| `name` | your forum worker's name, e.g. `my-forum`. |
| `database_name`, `database_id` | the values from step 2. |
| `SITE_ORIGIN` | your forum's public address, e.g. `https://forum.example.org`. leave it empty to use the `workers.dev` address. when set, the `workers.dev` address redirects there. |
| `ACCOUNTS_ORIGIN` | your Wempo Accounts address, e.g. `https://accounts.example.org`. leave it empty to let members sign in on the forum itself. |
| `SOURCE_URL` | where the footer's **source code** link points. leave it empty to link the upstream repository at the deployed commit. if you modify the forum, point this at YOUR source, e.g. `https://git.example.org/you/my-forum` (see below). only `https://` addresses are used. |
| `RELAY_WORKER_NAME` | the name your Wempo Accounts copy knows this forum by. keep `wempos-forum` unless you changed it there. |
| `OG_IMAGE_URL` | optional. the picture link previews show for every page. leave it empty to use the forum's own `/og-image.png`, or set a full `https://` (or `http://`) image address, ideally 1200x630. anything that isn't such an address falls back to the default. |
| `ANALYTICS_ENABLED` | optional, off in the example file. see step 11. |
| `AUTOMOD_ENABLED` | optional, left out (off) in the example file. see step 12. |
| `[[services]] service` | your Wempo Accounts worker's name (from step 8). without Wempo Accounts, delete the whole `[[services]]` block. |

to use your own domain, add it as a custom domain for the worker in the
Cloudflare dashboard, then set `SITE_ORIGIN` to it.

### 4. apply the database migrations

```sh
D1_DATABASE=my-forum-data pnpm run db:migrate:remote
```

`D1_DATABASE` is the `database_name` from step 2. (for a local test copy, use
`pnpm run db:migrate:local` the same way; when `wrangler.toml` binds
`SEARCH_DB` it also migrates the local search database, or the one named by
`D1_SEARCH_DATABASE`.)

### 5. set the secrets

secrets are never written in any file. set each one with Wrangler; it asks
for the value:

```sh
pnpm exec wrangler secret put PASSWORD_PEPPER
pnpm exec wrangler secret put SETUP_SECRET
```

- `PASSWORD_PEPPER`: a long random value (32 to 256 characters). it is mixed
  into every password. pick it once and never change it, or nobody can sign
  in any more.
- `SETUP_SECRET`: a long random value (32 or more characters). you type it
  once on the `/setup` page to create the owner account.
- `OWNER_RECOVERY_KEY`: leave it out until you need it. if the owner account is
  ever lost or stolen, set this to a new long random value (32 or more
  characters) and send `{ "key", "username", "password" }` to
  `/api/auth/owner-recovery` from the sign-in page. that account becomes the
  only owner with the new password, and its old sessions, passkeys, API keys,
  2FA and recovery email are gone. each key works once. take it off the server
  again afterwards.
- `RELAY_TOKEN`: only if you add Wempo Accounts (step 8). a long random value,
  set the same way and the same on both workers.

optional, only if you also run Wempo Chat and want members to link their
accounts: `pnpm exec wrangler secret put CHAT_LINK_TOKEN` (a long random
value, the same on both workers) and set `CHAT_ORIGIN` in `wrangler.toml`
`[vars]` to the chat's origin. without both, linking is simply off.

`.dev.vars.example` lists every name with a short note, for local testing
with `pnpm run dev` (copy it to `.dev.vars`, which is never committed).

### 6. CAPTCHA

the forum's CAPTCHA is stock [Anubis](https://anubis.techaro.lol), compiled to
WebAssembly and run inside the forum's worker (in a Durable Object). it works
on the Workers Free plan, and rate limits are always on as well.

- `pnpm run deploy` builds it first (`scripts/build-anubis.ts`, which checks
  the download's SHA-256), so **the machine that deploys needs
  [Go](https://go.dev/dl/)** (Cloudflare's Workers builds has it).
- `CAPTCHA` in `wrangler.toml` `[vars]` is `anubis` (default) or `off` (no
  CAPTCHA at all, for local development and private forums). any other value,
  including the retired `altcha`, means `anubis`. it needs the `ANUBIS` blocks
  from `wrangler.example.toml`; without them there is no CAPTCHA.
- the policy is upstream's default (`anubis/botPolicies.yaml`), except that
  denies answer `403`. edit that file to change it. `/mcp`, feeds,
  `/.well-known/`, `robots.txt`, `sitemap.xml`, `llms.txt`, static files and
  signed-in or agent-token API calls are never checked.
- passes are signed with a key derived from `PASSWORD_PEPPER`, or from the
  optional `ANUBIS_SECRET` secret. changing it ends every visitor's pass.
- the visitor's address comes from `CF-Connecting-IP` only. leave your zone's
  **Remove visitor IP headers** Managed Transform off, or address rules and IP
  bans can't tell visitors apart.
- if Anubis can't start, the forum serves pages without the check and logs a
  warning.
- **upgrading Anubis:** change `VERSION` and `SHA256` in
  `scripts/build-anubis.ts`, copy the new release's `data/botPolicies.yaml`
  over `anubis/botPolicies.yaml` (keep the header and `DENY: 403`), and deploy.
- settings from ALTCHA (`ALTCHA_HMAC_KEY`) or the older external Anubis
  (`ANUBIS_URL`, `ANUBIS_PUBLIC_KEY_HEX`, the `ANUBIS_ACCESS_*` secrets) are
  ignored and can be removed.

### 7. deploy the forum

```sh
pnpm run deploy
```

always deploy with `pnpm run deploy`: it stamps the build with the current
commit so open browser tabs know when to load fresh code.

### 8. deploy Wempo Accounts alongside (optional)

skip this unless you want one sign-in shared by several sites. to add it, clone
[wempo-accounts](https://github.com/Wempo-s-Silly-Projects/wempo-accounts)
and follow its README, with these settings so the two workers find each other:

- the **same D1 database** as the forum (step 2),
- the **same `RELAY_TOKEN`** secret as the forum (step 5),
- its forum service binding pointing at your forum worker's `name`,
- your forum's address on its list of sites allowed to sign in.

then put the Accounts worker's name in the forum's `[[services]] service`
line and its address in `ACCOUNTS_ORIGIN`, and run `pnpm run deploy` again.

### 9. create the owner account

visit `https://<your forum>/setup` and enter your `SETUP_SECRET` to create
the owner account. the setup page only works while the forum has no owner.

### 10. name your forum

signed in as the owner, open the **moderation desk** (in the header's
**account** menu), then **branding** (`https://<your forum>/admin/branding`). fill in:

- **Forum name**: shown in the header, the browser tab, the home page, the
  two-factor app entry and the pages written for search engines and agents
  (up to 60 characters).
- **tagline**: shown after the name at the top of the home page (up to 120
  characters).
- **footer**: the line at the bottom of every page (up to 200 characters).

press **save branding**, then reload the page. leave a box empty to go back
to the default (the name "Wempo's Forum" and its tagline and footer). the
default tagline and footer are translated for each language; your own are
shown exactly as you typed them. admins can change these too.

### 11. visit counts (optional)

the forum can count visits privately. when `ANALYTICS_ENABLED` is exactly
`"true"` in `wrangler.toml`, each page view adds one to a total for that day
and that kind of page (home, a thread, a profile, a board...), and, when the
visitor came from another site, one to a total for that site's name. that is
all it keeps. it stores no IP address, no member, no browser details, no
cookie, no page address and no record of single visits. browsers that send
Do Not Track (`DNT: 1`) or Global Privacy Control (`Sec-GPC: 1`) are never
counted, and neither are bots or `HEAD` requests. totals older than 90 days
are deleted.

staff see the totals on the moderation desk's **visits** page
(`https://<your forum>/admin/visits`).

the example `wrangler.toml` ships with `ANALYTICS_ENABLED = "false"`, so a
new copy counts nothing. to turn counting on, set it to `"true"` and deploy.
to turn it off again, set it back to `"false"` (or delete the line) and
deploy; the totals already counted expire on their own after 90 days.

### 12. AutoMod (optional)

AutoMod lets a program you run yourself hide rule-breaking posts, hand out
short bans and flag items for staff, through a private API. it is off unless
**both** of these are true:

1. `AUTOMOD_ENABLED = "true"` is set in `[vars]` (the example file leaves it
   commented out), and
2. the `AUTOMOD_KEY` secret is set:
   `pnpm exec wrangler secret put AUTOMOD_KEY` with a long random value.

the key alone never turns it on, and with either one missing every
`/api/automod/*` address answers 404. what AutoMod can do, and how to switch
it off or replace the key if it ever leaks, is in the
[admin guide](admin-guide.md#automod-api).

### 13. Full-text search (optional)

the `search` module adds a `/search` page that finds posts by any word in
them, using D1's built-in full-text index (FTS5). it ships off, and it stays
off until you give it its own database. the index lives there and not in
your main database, because D1's standard `wrangler d1 export` cannot export
a database that holds a full-text table. to use it:

1. create the search database and apply its one migration:

   ```sh
   wrangler d1 create wempo-forum-search
   wrangler d1 migrations apply wempo-forum-search --remote
   ```

2. add it to `wrangler.toml` with the binding `SEARCH_DB` and
   `migrations_dir = "migrations-search"` (the commented block in
   `wrangler.example.toml` shows the shape), then deploy.
3. turn the module on in the desk's **modules** page (or leave it off for
   good with `MODULE_SEARCH = "off"` in `[vars]`).
4. **build the index once:** signed in as the owner, open `/search` and press
   **build the search index**. it works through 500 posts per request
   (`POST /api/search/backfill`, owner only) and also removes entries for
   posts that were deleted or hidden since. press it again any time; it is
   safe to repeat.

   local development uses the same separate search database. if you create a
   new local search database while your local forum database already contains
   posts, run this owner-only rebuild once after signing in; setup migrates
   schemas but does not copy existing posts into the derived search index.

from then on new, edited, deleted, hidden and unhidden posts update the index
in the background. if the search database is ever unreachable, posting keeps
working; the next rebuild catches up. the index holds only public post text
with spoilers masked, and every result is checked against your main database
before anyone sees it. you can delete the search database and rebuild it at
any time.

### live updates

with the `LIVE_HUB` binding from `wrangler.example.toml`, new replies and the
notification bell show up in open tabs right away over one WebSocket per tab.
it's optional: delete the binding (and its `v2` migration block, if you never
deployed it) and tabs check every minute instead. `LIVE_HUB` runs on the free
plan; [request-budget.md](request-budget.md) has the numbers.

adding it to a copy you already deployed needs one normal `pnpm run deploy`,
because `wrangler versions upload` can't create a new Durable Object.

to switch it off later, remove only the binding and keep the `v2` migration
block: without that block, wrangler tries to apply `v1` a second time.

## sharing your source code

the forum is licensed under the GNU Affero General Public License, version 3
or later. section 13 of that license says that if you run a modified copy for
other people over a network, you must offer those people the source code of
the version you are running. the footer's **source code** link does that.

out of the box it points at the upstream repository, at the exact commit
`pnpm run deploy` stamped. that is only correct while you run the code
unchanged. if you modify the forum, point this at YOUR source: publish your
changed copy somewhere people can download it, then set `SOURCE_URL` in
`wrangler.toml` to that address and deploy again. anything that is not an
`https://` address is ignored and the default link is used instead.

on your own Linux machine, put `SOURCE_URL` in
`/var/lib/wempos-forum/forum.env` and run `sudo forumctl restart`. to run your
changed copy there, install it with `--source`.

## updating later

on your own Linux machine: `sudo forumctl update` (see [update](#update)).

on Cloudflare:

```sh
git pull
pnpm install
D1_DATABASE=my-forum-data pnpm run db:migrate:remote
pnpm run deploy
```

apply migrations before deploying, so the new code finds the tables it needs.
