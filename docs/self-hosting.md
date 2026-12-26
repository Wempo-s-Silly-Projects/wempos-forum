# running your own Wempo's Forum

wanna run your own forum? you can run your own copy of Wempo's Forum on
your own Cloudflare account :3

**want the easy way?** [the deploy button](../deploy/community/README.md) does
all of this for you, with no terminal. this page is the by-hand way, for when
you want to control every step.

members sign in on the forum itself, so one worker and one D1 database is all
you need. if you run several sites that should share accounts, you can add a
second worker (optional, step 8):

- **Wempo Accounts**, a shared sign-in site
  ([Wempo-s-Silly-Projects/wempo-accounts](https://github.com/Wempo-s-Silly-Projects/wempo-accounts)).
  members sign in there, and it sends them back to your forum signed in.

wempos-forum.com runs with both. the forum is free software
under the GNU AGPL, version 3 or later: if you run a changed copy for other
people, you must offer them its source code.

## what you need

- a Cloudflare account (the Workers free plan is enough to start).
- Node.js 22 or newer and [pnpm](https://pnpm.io). use pnpm, not npm.
- this repository, cloned.

## 1. install

```sh
pnpm install
pnpm exec wrangler login
```

## 2. create the database

```sh
pnpm exec wrangler d1 create my-forum-data
```

keep the `database_name` and `database_id` it prints.

## 3. make your wrangler.toml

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

## 4. apply the database migrations

```sh
D1_DATABASE=my-forum-data pnpm run db:migrate:remote
```

`D1_DATABASE` is the `database_name` from step 2. (for a local test copy, use
`pnpm run db:migrate:local` the same way; when `wrangler.toml` binds
`SEARCH_DB` it also migrates the local search database, or the one named by
`D1_SEARCH_DATABASE`.)

## 5. set the secrets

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
- `RELAY_TOKEN`: only if you add Wempo Accounts (step 8). a long random value,
  set the same way and the same on both workers.

optional, only if you also run Wempo Chat and want members to link their
accounts: `pnpm exec wrangler secret put CHAT_LINK_TOKEN` (a long random
value, the same on both workers) and set `CHAT_ORIGIN` in `wrangler.toml`
`[vars]` to the chat's origin. without both, linking is simply off.

`.dev.vars.example` lists every name with a short note, for local testing
with `pnpm run dev` (copy it to `.dev.vars`, which is never committed).

## 6. CAPTCHA

the forum's CAPTCHA is stock [Anubis](https://anubis.techaro.lol): upstream's
own Go program, compiled to WebAssembly and run inside the forum's worker (in
a Durable Object). think Wine, but from Go to Workers. the forum doesn't
reimplement any of it, there is nothing else to host, and it works on the
Workers Free plan. rate limits are always on as well.

`pnpm run deploy` builds it first (`scripts/build-anubis.ts`), so **the
machine that deploys needs [Go](https://go.dev/dl/)** (Cloudflare's Workers
builds has it). the script downloads upstream's release source, checks its
SHA-256, and compiles it. no upstream file is edited; three small files in
`anubis/shim/` are added at build time, and each says why:

- `bridge_js.go` lets the worker send the program an HTTP request.
- `logrotate_js.go` fills in a file-owner call that WebAssembly doesn't have.
- `stores.go` leaves out the bbolt, valkey and S3 challenge stores, which
  can't work in a worker (and with them the program is over the worker size
  cap). Anubis's default store, memory, is the one in use.

the `CAPTCHA` setting goes in `wrangler.toml` under `[vars]` (it is not a
secret):

| `captcha` | what it does |
|---|---|
| `anubis` (default) | Anubis decides who gets a challenge before the forum serves a page. |
| `off` | no CAPTCHA at all. meant for local development and private forums. |

any other value, including the retired `altcha`, means `anubis`. it also
needs the `ANUBIS` blocks from `wrangler.example.toml`; without them there is
no CAPTCHA.

how it works:

- **the setup is upstream's
  [subrequest authentication](https://anubis.techaro.lol/docs/admin/configuration/subrequest-auth)
  recipe**, with the worker in nginx's place (`api/core/anubis.ts`). before
  it serves a page, the worker asks Anubis's `/.within.website/x/cmd/anubis/api/check`.
  `200` serves the page, `401` sends the visitor to Anubis's own challenge
  page with a `307`, `403` is Anubis's deny page. everything under
  `/.within.website/` goes straight to Anubis.
- **who gets checked, the challenge and the pass cookie are all Anubis's.**
  the policy is upstream's default (`anubis/botPolicies.yaml`), with one
  change its docs ask for in this mode: denies answer `403`. edit that file
  to change the policy, exactly as you would on any Anubis install.
- **what the forum skips.** `/mcp`, feeds, `/.well-known/`, `robots.txt`,
  `sitemap.xml`, `llms.txt` and static files are never checked, and neither
  is an `/api/` caller with a session or an agent token. a signed-out `/api/`
  caller Anubis wants to challenge gets `401 {"error":"captcha required"}`
  and the app reloads into the challenge.
- **the signing key.** the worker hands Anubis an `ED25519_PRIVATE_KEY_HEX`
  derived from your `PASSWORD_PEPPER` (HKDF with a fixed label, never the
  pepper itself), so passes survive a restart. set the optional
  `ANUBIS_SECRET` secret to derive it from that instead. changing either one
  ends every visitor's pass.
- **one Anubis for the whole forum.** it lives in one Durable Object, so its
  in-memory challenge store is shared by every visitor. when the object has
  been asleep, the first visitor waits about half a second while the program
  starts. if it restarts while someone is mid-challenge, they solve it again.
- **the visitor's address** comes from Cloudflare's `CF-Connecting-IP`
  header and nothing else. if your zone has the **Remove visitor IP headers**
  Managed Transform on, the worker never gets that header: Anubis is then
  told a placeholder (`192.0.2.1`), so it still challenges and denies by
  User-Agent, but its rules that go by address (the verified search
  crawlers) can't match and a pass isn't tied to an address. the forum's IP
  bans can't tell visitors apart either. turn the transform off if you want
  those.
- **if Anubis can't start** the forum serves pages without the check and
  logs a warning. it never takes the forum offline.
- **locally**, `pnpm dev` builds it too when Go is installed; without Go it
  runs with no CAPTCHA.

**upgrading Anubis:** change `VERSION` and `SHA256` in
`scripts/build-anubis.ts`, copy the new release's `data/botPolicies.yaml`
over `anubis/botPolicies.yaml` (keep the header and `DENY: 403`), and deploy.

Anubis is free software by Xe Iaso / Techaro (MIT licence). the compiled
program also carries the Go runtime and its JavaScript glue (BSD-3-Clause)
and Anubis's own Go dependencies; all are compatible with the forum's AGPLv3.

if you ran ALTCHA (`ALTCHA_HMAC_KEY`) or the older external Anubis
(`ANUBIS_URL`, `ANUBIS_PUBLIC_KEY_HEX`, the `ANUBIS_ACCESS_*` secrets), those
settings are ignored now and can be removed.

## 7. deploy the forum

```sh
pnpm run deploy
```

always deploy with `pnpm run deploy`: it stamps the build with the current
commit so open browser tabs know when to load fresh code.

## 8. deploy Wempo Accounts alongside (optional)

skip this unless you want one sign-in shared by several sites. to add it, clone
[wempo-accounts](https://github.com/Wempo-s-Silly-Projects/wempo-accounts)
and follow its README, with these settings so the two workers find each other:

- the **same D1 database** as the forum (step 2),
- the **same `RELAY_TOKEN`** secret as the forum (step 5),
- its forum service binding pointing at your forum worker's `name`,
- your forum's address on its list of sites allowed to sign in.

then put the Accounts worker's name in the forum's `[[services]] service`
line and its address in `ACCOUNTS_ORIGIN`, and run `pnpm run deploy` again.

## 9. create the owner account

visit `https://<your forum>/setup` and enter your `SETUP_SECRET` to create
the owner account. the setup page only works while the forum has no owner.

## 10. name your forum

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

## 11. visit counts (optional)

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

## 12. AutoMod (optional)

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

## 13. Full-text search (optional)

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

## live updates

with the `LIVE_HUB` binding from `wrangler.example.toml`, new replies and the
notification bell show up in open tabs right away over one WebSocket per tab.
it's optional: delete the binding (and its `v2` migration block, if you never
deployed it) and tabs check every minute instead. `LIVE_HUB` runs on the free
plan; [request-budget.md](request-budget.md) has the numbers.

adding it to a copy you already deployed needs one normal `pnpm run deploy`,
because `wrangler versions upload` can't create a new Durable Object.

to switch it off later, remove only the binding and keep the `v2` migration
block: without that block, wrangler tries to apply `v1` a second time.

## moving off Cloudflare entirely

this page is about running the forum on Cloudflare. the long-term plan is
that the main forum also runs on a FLOSS stack with no Cloudflare tie. that
plan (dependency register, target stack, D1 to PostgreSQL, phases) lives in
[off-cloudflare.md](off-cloudflare.md).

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

## updating later

```sh
git pull
pnpm install
D1_DATABASE=my-forum-data pnpm run db:migrate:remote
pnpm run deploy
```

apply migrations before deploying, so the new code finds the tables it needs.
