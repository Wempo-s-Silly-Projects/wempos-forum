# Architecture overview

A short tour of how Wempo's Forum is put together, for developers. If you want
to change something, read [CONTRIBUTING.md](../CONTRIBUTING.md) too.

## The big picture

```
browser ──▶ Cloudflare Worker (worker.js) ──▶ D1 database (FORUM_DB)
               │                                   ▲
               ├─ /api/*      → api/*.js handlers  │
               ├─ /mcp, /sitemap.xml, /.well-known/*, markdown for agents
               ├─ /feed.xml, /c/<board>/feed.xml, /llms.txt (api/feeds.js)
               └─ everything else → static files in public/
                    (HTML gets its own <head> from api/seo.js; a page view
                     may add one to the private visit totals, api/analytics.js)
```

- **One Cloudflare Worker** serves the whole site, hosted on Cloudflare's
  servers at `wempos-forum.com`.
- **One D1 database** (Cloudflare's SQLite) holds everything — users, posts,
  notifications, and even image bytes (split into chunks, because D1
  rows are capped at about 2 MB). Moving images to R2 is planned; see
  [r2-migration.md](r2-migration.md).
- **No framework, no bundler, no build step**, on either side. It's plain
  JavaScript everywhere: the browser runs the ES modules exactly as they're
  written, and the Worker's are only packed into one file on upload.

## Automatic maintenance

The Worker can run a scheduled readiness probe once per minute. Three
consecutive failures (required D1 tables, the HTML shell, the app entry module
or `/api/version`) switch requests to the static maintenance page; three
consecutive successful probes restore normal routing. The streak and
transition timestamps live in a singleton row in the forum D1 database,
updated with one atomic SQL statement. An owner can force the page with the
`MAINTENANCE_MODE=on` Worker variable; unset it or set it to
`off` to return to automatic control. See
[automatic-maintenance.md](automatic-maintenance.md).

## Server: `worker.js` and `api/`

`worker.js` is the entry point. For each request it applies rate limits
(Workers rate-limit bindings listed in `wrangler.toml`), then hands `/api/*`
paths to feature handlers, one module per area. These are the main ones:

| Area | Modules |
|---|---|
| Posts and replies | `posts-feed.js` (the lists), `post-page.js` (one post and its replies), `post-create.js`, `post-edit.js`, `post-text.js`, `post-marks.js` (save, follow, mute), `thread-gates.js` (locks and slow mode), `polls.js`, `tags.js`, `traditions.js` |
| People | `profiles.js`, `profile-pin.js`, `profile-theme.js`, `pronouns.js`, `user-status.js`, `avatars.js`, `wall.js`, `blocks.js`, `follows.js`, `leaderboard.js`, `user-directory.js` |
| Sign-in and accounts | `session.js`, `twofa.js`, `passkeys.js`, `recovery-email.js`, `account-security.js` (signed-in devices), `accounts-v2.js`, `invites.js`, `export.js` |
| Who's online | `presence.js` |
| Notifications and saving | `notifications.js` (also the notification-type settings), `mentions.js`, `post-pings.js`, `saved-posts.js`, `bookmark-folders.js`, `search.js` |
| Media | `attachments.js`, `attachment-intake.js`, `gifs.js` |
| Moderation | `cases.js`, `reports.js`, `staff-posts.js`, `bans.js`, `appeals.js`, `silence.js`, `members-admin.js`, `filter.js`, `filterstore.js`, `rules.js`, `automod.js` (the optional AutoMod API) |
| AI | `ai/`, `post-translations.js`, `wemposclaude.js` |
| Site | `site-settings.js`, `branding.js` (forum name, tagline, footer), `maintenance.js`, `analytics.js` (private visit totals and the desk's Visits page), `scheduled.js` (the timed jobs) |
| Machine readers | `discovery.js` (the fixed addresses and the headers that point at them), `agent-docs.js` (robots.txt, `.well-known`), `openapi.js`, `markdown-pages.js`, `feeds.js` (RSS feeds, the sitemap, `/llms.txt`), `seo.js` (per-page titles, descriptions, link-preview tags and structured data), `mcp/` (the `/mcp` tool server), `a2a.js` |

The public read API and the `/mcp` tool server are described for outside
readers in [api.md](api.md).

Shared building blocks live in `api/core/`: sessions and CSRF (`auth.js`),
roles (`roles.js`), the visibility rules (`visibility.js`, `post-access.js`,
`blocks.js`), errors (`errors.js`), requests, dispatch, security headers and
rate limits (`http.js`), route tables (`routes.js`), the database port
(`db.js`), password hashing, TOTP, image checks, and pagination cursors
(`cursors.js`).

### The visibility rule

Anything that shows posts, replies or people to a non-staff viewer must
leave out hidden posts, posts by actively banned members, and anything across
a block (in either direction). That's enforced at read time with the shared
helpers in `api/core/visibility.js` and `api/core/blocks.js`, so a ban or
hide never edits or deletes the content — lift it and everything comes back.

### Sign-in

Members and staff sign in on the forum itself, at `/signin`
(`POST /api/auth/login`, then `/api/auth/totp` when 2FA is on; new accounts
<<<<<<< HEAD
use `POST /api/auth/register`). Wempo Accounts
(<https://accounts.wempos-forum.com>), a separate worker on the same database,
is employee-only single sign-on: it never sees password hashes, it asks this
worker (`api/internal-entrypoints.ts`, `api/relay.ts`) to check a password over
a private service binding guarded by its own key, and sends the employee back with a
one-time ticket the forum redeems (`api/accounts.ts`).
=======
use `POST /api/auth/register`). There is no other way in.

`api/relay.js` is not part of that. Wempo's Blog still signs people in through
Wempo Accounts, a separate worker on the same database that never sees password
hashes: it asks the relay to check a password, guarded by the shared secret
`RELAY_TOKEN`. The relay goes away when the blog signs people in by itself.
>>>>>>> origin/claude/project-thread-d14gsv

**Accounts v2 (deadline Feb 1, 2027).** `users.account_version` marks each account: 1 for legacy
accounts, 2 once upgraded (new sign-ups start at 2). Upgrading is
`POST /api/me/accounts-v2/upgrade` from Settings: it checks the current
password, stores a fresh one, flips the account to 2 and signs out other
devices. Nothing is ever deleted. After the deadline, legacy accounts keep
everything but can't use features whose routes call `requireAccountsV2`
(`api/core/accounts-v2.js`); they can still upgrade at any time.

## Browser: `public/`

- `public/index.html` is the single page shell. The worker serves it for any
  page route; `public/js/core/router.js` decides which view to draw (and unknown
  paths get a real 404).
- `public/js/app.js` boots the app. The rest is split by area: `core/` (shared
  parts), `read/`, `write/`, `members/`, `desk/` (the moderation desk), `online/`,
  `fun/` and `text/`. Each area registers its own pages in its `index.js`.
  `shared/` holds the few modules the Worker imports too.
- Every request goes through one `api()` wrapper in `public/js/core/api.js`,
  built on `fetch`.
- Elements are built with `el()` (`public/js/core/dom.js`) and `textContent`;
  post text goes through `public/js/text/`, which makes DOM nodes, never raw
  HTML.
- Translations: `public/js/core/i18n.js` loads a table from `public/locales/`
  (74 languages, `en.json` is the source) and handles plurals and
  right-to-left layouts.
- Device-only preferences (theme, text size, language) are kept in the
  browser's local storage.

## Data and migrations

The schema is built from numbered SQL files in `migrations/`, applied in order
by `wrangler d1 migrations apply`. A shipped migration is never edited; a
change always gets a new file. Applying migrations and deploying code are
separate steps — see the [release checklist](release-checklist.md).

## Tests

`pnpm test` runs Node's built-in test runner over `tests/`. The tests call the
real Worker against an in-memory SQLite database built from `migrations/`
(`tests/helpers/d1.js`, `tests/helpers/forum.js`), and `pnpm test:server` runs
the same ones on the self-host database driver. No browser or network is
needed. `pnpm e2e` walks the real pages in a real browser (`tests/e2e/`).

Security analysis tools (ESLint, CodeQL, ShellCheck, Gitleaks, pnpm audit,
OWASP ZAP) and how to run each one are listed in
[security-tooling.md](security-tooling.md).

## Deploys

`pnpm run deploy` sends the worker through the
[release train](release-train.md) and stamps it with the current commit, which
`/api/version` reports. The browser uses that stamp to notice when new
code is live and load fresh scripts.
