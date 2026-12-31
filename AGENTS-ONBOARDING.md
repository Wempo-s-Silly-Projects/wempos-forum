# Onboarding for AI agents

You've just landed in the Wempo's Forum repo. Read [AGENTS.md](AGENTS.md)
first — it holds the rules (pnpm only, deploy script, license headers,
never-touch files, the D1 ritual, Section Q). This page is the practical part:
where things live, how the code is written, and how to test it.

Contributors: [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/](docs/) are for you.

## What this is

A community forum served by one Cloudflare Worker with one D1 database. Live at
<https://wempos-forum.com>. Everybody signs in on the forum itself
(Accounts v2, `/signin`). `api/relay.js` is only there for Wempo's Blog, which
still signs people in through Wempo Accounts, a separate repo.
For the bigger picture read [docs/architecture.md](docs/architecture.md).

## Repo layout

| Path | What's there |
|---|---|
| `worker.js` | The Worker entry. Answers maintenance mode, the admin host and `/api/*`, then the documents (`/mcp`, feeds, robots, markdown), then `public/` as static assets. |
| `api/*.js` | One module per feature area (`posts-feed.js`, `post-create.js`, `presence.js`, `notifications.js`, `cases.js`, ...). Each exports its route table or handler, listed in `API_HANDLERS`. |
| `api/core/` | Shared pieces: `auth.js` (sessions, CSRF), `visibility.js`, `post-access.js`, `blocks.js`, `http.js` (dispatch, security headers, rate limits), `routes.js`, `errors.js`, `roles.js`, `crypto.js`, `passwords.js`, `cursors.js`, `shapers.js`, `images.js`, `spoilers.js`, `totp.js`, `db.js` and the self-host drivers `db-libsql.js` and `db-postgres.js`. Limits live in the module that uses them. |
| `api/ai/`, `api/kids/`, `api/legal/`, `api/live/`, `api/mcp/` | Bigger features with their own folder. |
| `public/index.html` | The single page shell, with the import map. |
| `public/js/` | The browser code, exactly as it's served: there is no build. `app.js` boots. `core/` has the shared parts (`api.js`, `router.js`, `i18n.js`, `dom.js`, `icons.js`), `shared/` is what the Worker imports too, and `read/`, `write/`, `members/`, `desk/`, `online/`, `fun/` and `text/` are the areas, each with an `index.js` that registers its pages. |
| `public/js/vendor/` | Three self-hosted library files, never edited. Every other library comes from jsDelivr through the import map (exact version + SRI hash). See [docs/vendor-libraries.md](docs/vendor-libraries.md). |
| `public/locales/*.json` | 74 translation tables (English + 73); `en.json` is the source. Checked by `pnpm i18n:check` (ledger and glossaries in `i18n/`). |
| `public/styles.css`, `public/responsive.css` | All styling. |
| `anubis/` | The CAPTCHA: stock Anubis's policy file and the three Go shim files `scripts/build-anubis.js` adds when it compiles upstream to WebAssembly (`anubis/build/`, git-ignored). The Worker's side is `api/core/anubis.js`. |
| `migrations/` | Numbered D1 migrations, applied in order. Never edit one that has shipped; add a new one, numbered one above the highest file here. |
| `tests/` | `node --test` suite, one file per feature. `tests/e2e/` walks the pages in a real browser (`pnpm e2e`). Helpers live in `tests/helpers/`. |
| `docs/` | Human docs. `docs/archive/drafts/` holds feature slates. `docs/sql/` holds one-off repair scripts (not migrations). |
| `scripts/` | Small maintenance scripts, run through `pnpm`: `check.sh`, `check.js` (the quick check, with `affected-tests.js` picking the tests), `check-proof.js` (proof that the quick one misses nothing), `e2e.js`, `preloads.js`, `emoji-data.js`, `build-anubis.js`. `scripts/release/` is the release train. |
| `wrangler.toml` | Bindings: D1, rate limiters, assets, and beta under `[env.beta]`. |

## Code conventions

- **Icons come from SVGKit, filled from Iconify** (owner, 2026-12-18/20).
  Look in `docs/svgkit-icons.md` (148 Lucide icons in 11 groups) and use
  `iconButton("user-plus", { label })` or `icon("user-plus")` from
  `public/js/core/icons.js`. Never Font Awesome, and don't hand-draw new ones.
- **Plain JavaScript, no TypeScript, no build, no bundler.** `public/js` is the
  source and exactly what the browser runs. No framework and no client-side
  packages. Only `legacy-notice.js` and `polyfill-loader.js` are ES5. The
  Worker uses a few small server-side packages (see `package.json`). Added or
  moved a browser module? Run `pnpm preloads`.
- **One network path on the client.** Every request goes through the `api()`
  wrapper in `public/js/core/api.js` (it uses `fetch`, adds the CSRF token, and maps
  error codes to translated messages). Don't call `fetch` directly and don't
  use XHR.
- **Build DOM with `el()` (`public/js/core/dom.js`) and `textContent`, never
  `innerHTML`.** Post text goes through `renderText()` in
  `public/js/text/index.js`, which builds nodes safely.
- **Every visible string is translated.** Use `t("key")` / `tn("key", count)`
  from `public/js/core/i18n.js`. Add the key to `public/locales/en.json` **and** to
  every other locale file (`pnpm i18n:add` does both).
- **The visibility law.** Any query that returns posts, replies or users
  to someone who might not be staff must hide content that is hidden, by an
  actively banned member, or across a block. Use the helpers in
  `api/core/visibility.js`, `api/core/post-access.js` and
  `api/core/blocks.js` rather than writing your own
  filter. The `wempos-forum-visibility-law` skill has the full checklist.
- **Roles.** The database stores `member`, `moderator`, `admin`; the public
  names are member, admin, owner (`api/core/roles.js` maps them). Staff means
  admin or owner.
- **Errors.** Throw `HttpError` with its code, both from
  `api/core/errors.js`. The browser turns the code into a translated message.
- **License header** on every new `.js`/`.css` file (see AGENTS.md).
- **Commits**: `type: description` (feat, fix, refactor, docs, test, chore,
  perf, ci), with attribution trailer.

## Testing

```sh
export PATH="$HOME/Library/pnpm/bin:$PATH"   # if pnpm isn't on PATH
pnpm install
bash scripts/check.sh                        # lint + both test runs (what "done" means)
node scripts/check.js                        # quick: only what your change can break (--full: everything)
node scripts/affected-tests.js --list        # which tests that is, and why
pnpm test                                    # node --test, on Node's own SQLite
pnpm test:server                             # the same tests on the self-host database driver
pnpm lint                                    # ESLint + package licences
pnpm e2e                                     # walks the pages in a real browser
pnpm e2e:phone                               # the main pages on a slow phone, with time limits
pnpm test:watch                              # re-run tests on save
node --test tests/presence.test.js           # one file
```

Helpers in `tests/helpers/`:

- `d1.js`: a stand-in for D1 on real SQLite with every file in `migrations/`
  applied. `testEnv()` builds a Worker `env` with the databases and rate
  limiters.
- `forum.js`: `forum()` answers a small forum with an owner, an admin,
  members, a banned member and a blocked one, plus what you need to call the
  real Worker as any of them.
- `live.js` (the live connection), `csp.js` (reads a Content-Security-Policy),
  `png.js` (makes a small picture).

There's no fake DOM. What a page does is tested in `tests/e2e/`.

Write the failing test first, then the fix. The `wempos-forum-test-harness`
skill explains the helpers in more depth.

## Running locally

```sh
pnpm setup:local   # once: writes .dev.vars (if missing) + migrates both local DBs
pnpm dev           # http://localhost:8787, fully local, no Cloudflare login
```

- `pnpm setup:local` writes `.dev.vars` with random `PASSWORD_PEPPER`,
  `SETUP_SECRET` and `RELAY_TOKEN` plus `CAPTCHA=off`, only when the file
  is missing (it never overwrites and never prints a value), then runs
  `pnpm run db:migrate:local`. Don't call it `pnpm setup`: that is a built-in
  pnpm command.
- `pnpm run db:migrate:local` applies `migrations/` to `wempo-forum-data` and
  `migrations-search/` to the `SEARCH_DB` database, both local
  (search is skipped when `wrangler.toml` has no
  `SEARCH_DB` binding). Rerun it after pulling new migrations.
- `pnpm dev` builds stock Anubis to WebAssembly when Go is installed
  (`scripts/build-anubis.js --optional`; without Go it writes placeholders
  and there is no CAPTCHA), then runs
  `wrangler dev --local --infer-origin-from-routes=false`. The
  Workers AI binding is remote-only, so it is unavailable locally; everything
  else (D1, rate limiters, assets) runs on your machine.
- Sign in at <http://localhost:8787/signin> once an account exists. To make
  the first one, open <http://localhost:8787/setup> once and create the owner account with
  the `SETUP_SECRET` from `.dev.vars`; that signs you in.

### Translation keys

```sh
pnpm i18n:add <key> "<English text>" [--after <existing.key>] [--translations <file.json>]
pnpm i18n:remove <key>
```

Both edit every `public/locales/*.json` at once, keeping each file's
indentation and key order. `--translations` takes a JSON object of
`{ "<locale>": "<text>" }`; locales it leaves out get the English text, so
translate those.

## Project skills

Project skills live in `.claude/skills/wempos-forum-*` and ship with the repo,
so every clone has them. Invoke the one that matches your task:

| Skill | Use it when |
|---|---|
| `wempos-forum-patterns` | Editing `worker.js`, `api/` or `public/js`; placing tests; writing commits |
| `wempos-forum-test-harness` | Adding or fixing tests, faking D1, forging a session |
| `wempos-forum-visibility-law` | Writing any query that returns posts or users |
| `wempos-forum-ritual` | Any remote D1 migration |
| `wempos-forum-feature-wave`, `wempos-forum-wave-lead` | Planning or leading a feature wave |
| `wempos-forum-ship-review` | Giving a SHIP/BLOCK verdict on a commit range |
| `wempos-forum-fleet-ops`, `wempos-forum-agent-fanout` | Fielding seats, briefs, the taskboard |
| `wempos-forum-cross-app-signin` | Sign-in on the forum, and the blog's door in `api/relay.js` |
| `wempos-forum-mcp-tools`, `wempos-forum-agent-discovery` | `/mcp`, robots/sitemap, markdown-for-agents, `.well-known` |
| `wempos-forum-bot-ops` | The forum's helper bot |
| `wempos-forum-owner-web-edits` | Before any push or deploy, or whenever `origin/development` has moved (the owner sometimes edits `development` in the GitHub web editor) |
| `wempos-forum-patch-release` | User-only (`/wempos-forum-patch-release`): cutting a 5.x.y patch on `production` once Wempo has OK'd it |

## Before you finish

1. `bash scripts/check.sh` is green.
2. Your diff touches only the paths your task named.
3. New files carry the license header; new strings exist in every locale.
4. You haven't pushed, merged or deployed unless your task said to.
