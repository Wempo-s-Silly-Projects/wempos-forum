# Running your own Wempo's Forum

You can run your own copy of Wempo's Forum on your own Cloudflare account.
A copy is two workers that share one D1 database:

- **the forum** (this repository), and
- **Wempo Accounts**, the sign-in site
  ([Wempo-s-Silly-Projects/wempo-accounts](https://github.com/Wempo-s-Silly-Projects/wempo-accounts)).
  Members sign in there, and it sends them back to your forum signed in.

This is the same pairing wempos-forum.com runs. The forum is free software
under the GNU AGPL, version 3 or later: if you run a changed copy for other
people, you must offer them its source code.

## What you need

- A Cloudflare account (the Workers free plan is enough to start).
- Node.js 22 or newer and [pnpm](https://pnpm.io). Use pnpm, not npm.
- [Go](https://go.dev/dl/), on the machine that deploys, to build the CAPTCHA
  (section 6). Cloudflare's Workers Builds already has it.
- This repository and the Wempo Accounts repository, cloned.

## 1. Install

```sh
pnpm install
pnpm exec wrangler login
```

## 2. Create the database

```sh
pnpm exec wrangler d1 create my-forum-data
```

Keep the `database_name` and `database_id` it prints. Wempo Accounts uses
this same database later.

## 3. Make your wrangler.toml

```sh
cp wrangler.example.toml wrangler.toml
```

`wrangler.toml` is yours and is never committed. Open it and fill in every
line marked `CHANGE ME`:

| Setting | What to put there |
|---|---|
| `name` | Your forum worker's name, e.g. `my-forum`. |
| `database_name`, `database_id` | The values from step 2. |
| `SITE_ORIGIN` | Your forum's public address, e.g. `https://forum.example.org`. Leave it empty to use the `workers.dev` address. When set, the `workers.dev` address redirects there. |
| `ACCOUNTS_ORIGIN` | Your Wempo Accounts address, e.g. `https://accounts.example.org`. Sign-in does not work until this is set. |
| `SOURCE_URL` | Where the footer's **Source code** link points. Leave it empty to link the upstream repository at the deployed commit. If you modify the forum, point this at YOUR source, e.g. `https://git.example.org/you/my-forum` (see below). Only `https://` addresses are used. |
| `RELAY_WORKER_NAME` | The name your Wempo Accounts copy knows this forum by. Keep `wempos-forum` unless you changed it there. |
| `OG_IMAGE_URL` | Optional. The picture link previews show for every page. Leave it empty to use the forum's own `/og-image.png`, or set a full `https://` (or `http://`) image address, ideally 1200x630. Anything that isn't such an address falls back to the default. |
| `ANALYTICS_ENABLED` | Optional, off in the example file. See step 11. |
| `AUTOMOD_ENABLED` | Optional, left out (off) in the example file. See step 12. |
| `[[services]] service` | Your Wempo Accounts worker's name (from step 8). |

To use your own domain, add it as a custom domain for the worker in the
Cloudflare dashboard, then set `SITE_ORIGIN` to it.

## 4. Apply the database migrations

```sh
D1_DATABASE=my-forum-data pnpm run db:migrate:remote
```

`D1_DATABASE` is the `database_name` from step 2. (For a local test copy, use
`pnpm run db:migrate:local` the same way; when `wrangler.toml` binds
`SEARCH_DB` it also migrates the local search database, or the one named by
`D1_SEARCH_DATABASE`.)

## 5. Set the secrets

Secrets are never written in any file. Set each one with Wrangler; it asks
for the value:

```sh
pnpm exec wrangler secret put PASSWORD_PEPPER
pnpm exec wrangler secret put SETUP_SECRET
pnpm exec wrangler secret put RELAY_TOKEN
```

- `PASSWORD_PEPPER`: a long random value (32 to 256 characters). It is mixed
  into every password. Pick it once and never change it, or nobody can sign
  in any more.
- `SETUP_SECRET`: a long random value (32 or more characters). You type it
  once on the `/setup` page to create the owner account.
- `RELAY_TOKEN`: a long random value shared with Wempo Accounts. Set the same
  value on both workers.

Optional, only if you also run Wempo Chat and want members to link their
accounts: `pnpm exec wrangler secret put CHAT_LINK_TOKEN` (a long random
value, the same on both workers) and set `CHAT_ORIGIN` in `wrangler.toml`
`[vars]` to the chat's origin. Without both, linking is simply off.

`.dev.vars.example` lists every name with a short note, for local testing
with `pnpm run dev` (copy it to `.dev.vars`, which is never committed).

## 6. CAPTCHA

The forum's CAPTCHA is stock [Anubis](https://anubis.techaro.lol): upstream's
own Go program, compiled to WebAssembly and run inside the forum's worker (in
a Durable Object). Think Wine, but from Go to Workers. The forum doesn't
reimplement any of it, there is nothing else to host, and it works on the
Workers Free plan. Rate limits are always on as well.

`pnpm run deploy` builds it first (`scripts/build-anubis.mjs`), so **the
machine that deploys needs [Go](https://go.dev/dl/)** (Cloudflare's Workers
builds has it). The script downloads upstream's release source, checks its
SHA-256, and compiles it. No upstream file is edited; three small files in
`anubis/shim/` are added at build time, and each says why:

- `bridge_js.go` lets the worker send the program an HTTP request.
- `logrotate_js.go` fills in a file-owner call that WebAssembly doesn't have.
- `stores.go` leaves out the bbolt, valkey and S3 challenge stores, which
  can't work in a worker (and with them the program is over the worker size
  cap). Anubis's default store, memory, is the one in use.

The `CAPTCHA` setting goes in `wrangler.toml` under `[vars]` (it is not a
secret):

| `CAPTCHA` | What it does |
|---|---|
| `anubis` (default) | Anubis decides who gets a challenge before the forum serves a page. |
| `off` | No CAPTCHA at all. Meant for local development and private forums. |

Any other value, including the retired `altcha`, means `anubis`. It also
needs the `ANUBIS` blocks from `wrangler.example.toml`; without them there is
no CAPTCHA.

How it works:

- **The setup is upstream's
  [subrequest authentication](https://anubis.techaro.lol/docs/admin/configuration/subrequest-auth)
  recipe**, with the worker in nginx's place (`api/core/anubis.mjs`). Before
  it serves a page, the worker asks Anubis's `/.within.website/x/cmd/anubis/api/check`.
  `200` serves the page, `401` sends the visitor to Anubis's own challenge
  page with a `307`, `403` is Anubis's deny page. Everything under
  `/.within.website/` goes straight to Anubis.
- **Who gets checked, the challenge and the pass cookie are all Anubis's.**
  The policy is upstream's default (`anubis/botPolicies.yaml`), with one
  change its docs ask for in this mode: denies answer `403`. Edit that file
  to change the policy, exactly as you would on any Anubis install.
- **What the forum skips.** `/mcp`, feeds, `/.well-known/`, `robots.txt`,
  `sitemap.xml`, `llms.txt` and static files are never checked, and neither
  is an `/api/` caller with a session or an agent token. A signed-out `/api/`
  caller Anubis wants to challenge gets `401 {"error":"captcha required"}`
  and the app reloads into the challenge.
- **The signing key.** The worker hands Anubis an `ED25519_PRIVATE_KEY_HEX`
  derived from your `PASSWORD_PEPPER` (HKDF with a fixed label, never the
  pepper itself), so passes survive a restart. Set the optional
  `ANUBIS_SECRET` secret to derive it from that instead. Changing either one
  ends every visitor's pass.
- **One Anubis for the whole forum.** It lives in one Durable Object, so its
  in-memory challenge store is shared by every visitor. When the object has
  been asleep, the first visitor waits about half a second while the program
  starts. If it restarts while someone is mid-challenge, they solve it again.
- **The visitor's address** comes from Cloudflare's `CF-Connecting-IP`
  header and nothing else. If your zone has the **Remove visitor IP headers**
  Managed Transform on, the worker never gets that header: Anubis is then
  told a placeholder (`192.0.2.1`), so it still challenges and denies by
  User-Agent, but its rules that go by address (the verified search
  crawlers) can't match and a pass isn't tied to an address. The forum's IP
  bans can't tell visitors apart either. Turn the transform off if you want
  those.
- **If Anubis can't start** the forum serves pages without the check and
  logs a warning. It never takes the forum offline.
- **Locally**, `pnpm dev` builds it too when Go is installed; without Go it
  runs with no CAPTCHA.

**Upgrading Anubis:** change `VERSION` and `SHA256` in
`scripts/build-anubis.mjs`, copy the new release's `data/botPolicies.yaml`
over `anubis/botPolicies.yaml` (keep the header and `DENY: 403`), and deploy.

Anubis is free software by Xe Iaso / Techaro (MIT licence). The compiled
program also carries the Go runtime and its JavaScript glue (BSD-3-Clause)
and Anubis's own Go dependencies; all are compatible with the forum's AGPLv3.

If you ran ALTCHA (`ALTCHA_HMAC_KEY`) or the older external Anubis
(`ANUBIS_URL`, `ANUBIS_PUBLIC_KEY_HEX`, the `ANUBIS_ACCESS_*` secrets), those
settings are ignored now and can be removed.

## 7. Deploy the forum

```sh
pnpm run deploy
```

Always deploy with `pnpm run deploy`: it stamps the build with the current
commit so open browser tabs know when to load fresh code.

## 8. Deploy Wempo Accounts alongside

Members sign in through Wempo Accounts, so your forum needs its own copy.
Clone
[wempo-accounts](https://github.com/Wempo-s-Silly-Projects/wempo-accounts)
and follow its README, with these settings so the two workers find each other:

- the **same D1 database** as the forum (step 2),
- the **same `RELAY_TOKEN`** secret as the forum (step 5),
- its forum service binding pointing at your forum worker's `name`,
- your forum's address on its list of sites allowed to sign in.

Then put the Accounts worker's name in the forum's `[[services]] service`
line and its address in `ACCOUNTS_ORIGIN`, and run `pnpm run deploy` again.

## 9. Create the owner account

Visit `https://<your forum>/setup` and enter your `SETUP_SECRET` to create
the owner account. The setup page only works while the forum has no owner.

## 10. Name your forum

Signed in as the owner, open the **Moderation desk** (in the header's
**Account** menu), then **Branding** (`https://<your forum>/admin/branding`). Fill in:

- **Forum name**: shown in the header, the browser tab, the home page, the
  two-factor app entry and the pages written for search engines and agents
  (up to 60 characters).
- **Tagline**: shown after the name at the top of the home page (up to 120
  characters).
- **Footer**: the line at the bottom of every page (up to 200 characters).

Press **Save branding**, then reload the page. Leave a box empty to go back
to the default (the name "Wempo's Forum" and its tagline and footer). The
default tagline and footer are translated for each language; your own are
shown exactly as you typed them. Admins can change these too.

## 11. Visit counts (optional)

The forum can count visits privately. When `ANALYTICS_ENABLED` is exactly
`"true"` in `wrangler.toml`, each page view adds one to a total for that day
and that kind of page (home, a thread, a profile, a board...), and, when the
visitor came from another site, one to a total for that site's name. That is
all it keeps. It stores no IP address, no member, no browser details, no
cookie, no page address and no record of single visits. Browsers that send
Do Not Track (`DNT: 1`) or Global Privacy Control (`Sec-GPC: 1`) are never
counted, and neither are bots or `HEAD` requests. Totals older than 90 days
are deleted.

Staff see the totals on the moderation desk's **Visits** page
(`https://<your forum>/admin/visits`).

The example `wrangler.toml` ships with `ANALYTICS_ENABLED = "false"`, so a
new copy counts nothing. To turn counting on, set it to `"true"` and deploy.
To turn it off again, set it back to `"false"` (or delete the line) and
deploy; the totals already counted expire on their own after 90 days.

## 12. AutoMod (optional)

AutoMod lets a program you run yourself hide rule-breaking posts, hand out
short bans and flag items for staff, through a private API. It is off unless
**both** of these are true:

1. `AUTOMOD_ENABLED = "true"` is set in `[vars]` (the example file leaves it
   commented out), and
2. the `AUTOMOD_KEY` secret is set:
   `pnpm exec wrangler secret put AUTOMOD_KEY` with a long random value.

The key alone never turns it on, and with either one missing every
`/api/automod/*` address answers 404. What AutoMod can do, and how to switch
it off or replace the key if it ever leaks, is in the
[admin guide](admin-guide.md#automod-api).

## 13. Full-text search (optional)

The `search` module adds a `/search` page that finds posts by any word in
them, using D1's built-in full-text index (FTS5). It ships off, and it stays
off until you give it its own database. The index lives there and not in
your main database, because D1's standard `wrangler d1 export` cannot export
a database that holds a full-text table. To use it:

1. Create the search database and apply its one migration:

   ```sh
   wrangler d1 create wempo-forum-search
   wrangler d1 migrations apply wempo-forum-search --remote
   ```

2. Add it to `wrangler.toml` with the binding `SEARCH_DB` and
   `migrations_dir = "migrations-search"` (the commented block in
   `wrangler.example.toml` shows the shape), then deploy.
3. Turn the module on in the desk's **Modules** page (or leave it off for
   good with `MODULE_SEARCH = "off"` in `[vars]`).
4. **Build the index once:** signed in as the owner, open `/search` and press
   **Build the search index**. It works through 500 posts per request
   (`POST /api/search/backfill`, owner only) and also removes entries for
   posts that were deleted or hidden since. Press it again any time; it is
   safe to repeat.

   Local development uses the same separate search database. If you create a
   new local search database while your local forum database already contains
   posts, run this owner-only rebuild once after signing in; setup migrates
   schemas but does not copy existing posts into the derived search index.

From then on new, edited, deleted, hidden and unhidden posts update the index
in the background. If the search database is ever unreachable, posting keeps
working; the next rebuild catches up. The index holds only public post text
with spoilers masked, and every result is checked against your main database
before anyone sees it. You can delete the search database and rebuild it at
any time.

## Sharing your source code

The forum is licensed under the GNU Affero General Public License, version 3
or later. Section 13 of that license says that if you run a modified copy for
other people over a network, you must offer those people the source code of
the version you are running. The footer's **Source code** link does that.

Out of the box it points at the upstream repository, at the exact commit
`pnpm run deploy` stamped. That is only correct while you run the code
unchanged. If you modify the forum, point this at YOUR source: publish your
changed copy somewhere people can download it, then set `SOURCE_URL` in
`wrangler.toml` to that address and deploy again. Anything that is not an
`https://` address is ignored and the default link is used instead.

## Updating later

```sh
git pull
pnpm install
D1_DATABASE=my-forum-data pnpm run db:migrate:remote
pnpm run deploy
```

Apply migrations before deploying, so the new code finds the tables it needs.
