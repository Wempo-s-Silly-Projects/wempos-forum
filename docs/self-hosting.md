# Running your own Wempo's Forum

wanna run your own forum? you can run your own copy of Wempo's Forum on
your own Cloudflare account :3 a copy is two workers that share one D1
database:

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

The forum's CAPTCHA is [Anubis](https://github.com/TecharoHQ/anubis)'s
proof-of-work check, ported into the forum's own Worker. There is nothing
else to run: no container, no tunnel, no extra service. It is on by default
and signs its challenges and passes with a key derived from your
`PASSWORD_PEPPER` (step 5), so it needs no new secret. Rate limits are always
on as well.

The `CAPTCHA` setting goes in `wrangler.toml` under `[vars]` (it is not a
secret):

| `captcha` | What it does |
|---|---|
| `anubis` (default) | Browsers solve a short proof of work (a second or two of hashing) before their first page, then carry a pass cookie for 7 days. Signing up, signing in, posting and replying need that pass. |
| `off` | No CAPTCHA at all. Meant for local development and private forums. |

Any other value, including the retired `altcha`, means `anubis`.

Optional settings:

- `ANUBIS_SECRET` (secret): sign with this key instead of one derived from
  `PASSWORD_PEPPER`, for example `openssl rand -hex 32 | pnpm exec wrangler
  secret put ANUBIS_SECRET`. Changing it, or the pepper, ends every visitor's
  pass, so they solve the check once more.
- `ANUBIS_DIFFICULTY` (`[vars]`): how many leading zero hex digits the hash
  needs, 1 to 6. The default is 4, the same as upstream Anubis; each step up
  makes the check about 16 times slower.

How it works:

- **Who gets checked.** The policy follows upstream Anubis's default one.
  Verified search crawlers (Google, Bing, Apple, the Internet Archive, checked
  by their user agent and Cloudflare's network number,
  `ANUBIS_TRUSTED_CRAWLERS` in `constants.mjs`) pass. Known AI scrapers
  (`ANUBIS_DENIED_AGENTS`) get a 403. Anything that says it is a browser
  (`Mozilla` or `Opera` in its user agent) solves the check. Other clients,
  such as feed readers, curl and link-preview bots, pass, as upstream allows.
- **What gets checked.** Page navigations (HTML `GET`/`HEAD`). The JSON API,
  `/mcp`, feeds, `/.well-known/`, `robots.txt`, `sitemap.xml`, `llms.txt` and
  static files are never gated. Anonymous `GET`s to `/api/` from a browser
  without a pass get a `401 {"error":"captcha required"}` and the app reloads
  into the check; signed-in members and agent tokens read freely.
- **The challenge.** A visitor without a pass gets `public/anubis.html` in
  place of the page they asked for. Their browser finds a number whose
  SHA-256 (with the signed challenge) starts with enough zeros, then visits
  `/.within.website/x/cmd/anubis/api/pass-challenge`. The Worker checks the
  signature, expiry (30 minutes), client IP and the work itself, sets the
  `wempos-forum-anubis-auth` cookie (HttpOnly, Secure, SameSite=Lax) and sends
  them back.
- **The pass.** An HS256 JWT with upstream's claims, bound to the visitor's IP
  address (`CF-Connecting-IP`). A pass copied to another address is worthless,
  and a visitor whose address changes solves the check again.
- **No secret at all** (no `PASSWORD_PEPPER` or `ANUBIS_SECRET`) means no
  CAPTCHA, but the forum can't sign anyone in without a pepper anyway.

Anubis is free software by Xe Iaso / Techaro (MIT licence, compatible with
the forum's AGPLv3). The Worker port is a fresh implementation of its design,
credited in `api/core/anubis-pass.mjs`.

If you ran the old external Anubis container (with `ANUBIS_URL`,
`ANUBIS_PUBLIC_KEY_HEX` and the `ANUBIS_ACCESS_*` secrets) or ALTCHA (with
`ALTCHA_HMAC_KEY`), those settings are ignored now: remove them and shut the
container down once the new version is deployed.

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
