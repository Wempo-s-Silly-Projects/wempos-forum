# Onboarding for AI agents

You've just landed in the Wempo's Forum repo. Read [AGENTS.md](AGENTS.md)
first — it holds the rules (pnpm only, deploy script, license headers,
never-touch files, the D1 ritual, Section Q). This page is the practical part:
where things live, how the code is written, and how to test it.

Contributors: [CONTRIBUTING.md](CONTRIBUTING.md) and [docs/](docs/) are for you.

## What this is

A community forum served by one Cloudflare Worker with one D1 database. Live at
<https://wempos-forum.com>. Members and staff sign in on the forum itself
(Accounts v2, `/signin`). Wempo Accounts (<https://accounts.wempos-forum.com>,
a separate repo on the same database) is employee-only single sign-on now.
For the bigger picture read [docs/architecture.md](docs/architecture.md).

## Repo layout

| Path | What's there |
|---|---|
| `worker.ts` | The Worker entry. Routes `/api/*` to the handlers in `api/`, serves `public/` as static assets, and re-exports what tests import. |
| `constants.ts` | Shared SQL and constants used by the worker and tests. |
| `api/*.ts` | One module per feature area (`posts-feed.ts`, `replies.ts`, `chat.ts`, `notifications.ts`, `moderation.ts`, ...). Each exports a `handle…Routes` function. |
| `api/core/` | Shared leaves: `auth.ts` (sessions, CSRF), `visibility.ts`, `http.ts`, `roles.ts`, `crypto.ts`, `passwords.ts`, `error-codes.ts`, `http-base.ts` (errors, dispatch, security headers, rate limits), `db.ts` (feed cursors, block gate), `shapers.ts`, `images.ts`, `spoilers.ts`, `totp.ts`. |
| `public/index.html` | The single page shell. |
| `src/client/` | Browser source, in TypeScript. `app.ts` boots, `router.ts` maps paths to views, `routes/` holds the page views, `desk/` the moderation desk, `api.ts` the fetch wrapper, `i18n.ts` translations, plus one small module per feature. |
| `public/js/` | The committed browser output of `pnpm build:client` (same paths and lines as `src/client/`). Don't edit it by hand. |
| `public/js/vendor-cdn.js` | The pinned jsDelivr browser libraries (version + SRI hash + licence per file); `public/js/vendor/` is a git-ignored cache of them for tests, plus three self-hosted files. See [docs/vendor-libraries.md](docs/vendor-libraries.md). |
| `public/locales/*.json` | 74 translation tables (English + 73); `en.json` is the source. Checked by `pnpm i18n:check` (ledger and glossaries in `i18n/`). |
| `public/styles.css`, `public/responsive.css` | All styling. |
| `anubis/` | The CAPTCHA: stock Anubis's policy file and the three Go shim files `scripts/build-anubis.ts` adds when it compiles upstream to WebAssembly (`anubis/build/`, git-ignored). The Worker's side is `api/core/anubis.ts`. |
| `migrations/` | Numbered D1 migrations, applied in order. Never edit one that has shipped; add a new one, numbered one above the highest file here. |
| `tests/` | `node --test` suite, one file per feature or wave. Helpers live in `tests/helpers/`. |
| `docs/` | Human docs. `docs/archive/drafts/` holds feature slates. `docs/sql/` holds one-off repair scripts (not migrations). |
| `scripts/` | Small maintenance scripts: `setup-local.ts` (`pnpm setup:local`), `i18n-key.ts` (`pnpm i18n:add` / `i18n:remove`), `import-graph.ts`. |
| `wrangler.toml` | Bindings: D1, rate limiters, assets, the `preview` environment. |

## Code conventions

- **Icons come from SVGKit, filled from Iconify** (owner, 2026-12-18/20).
  Look in `docs/svgkit-icons.md` (148 Lucide icons in 11 groups) and use
  `iconButton(document, "user-plus", { ariaLabel })` or `svgkitIcon()`.
  Missing one? Add a row to `src/client/svgkit-lucide.ts` (Lucide first,
  Tabler only as fallback, never Font Awesome) and run `pnpm icons`.
  Don't hand-draw into `ICON_PATHS` or copy files into
  `public/icons/lucide/`: `tests/iconify-icons.test.ts` freezes both.
- **Vanilla ES modules, no bundler.** Browser source lives in `src/client/`
  as TypeScript; `pnpm build:client` strips the types into `public/js/` file
  for file (same names, same lines), and that committed output is exactly what
  the browser runs. Edit `src/client`, never `public/js` (a test catches hand
  edits), except the vendor cache and the two ES5 scripts `legacy-notice.js`
  and `polyfill-loader.js`. No framework and no client-side
  packages. The Worker uses a few small server-side packages (see
  `package.json`); dev tools are `wrangler`, ESLint and `fast-check`.
- **One network path on the client.** Every request goes through the `api()`
  wrapper in `public/js/api.js` (it uses `fetch`, adds the CSRF token, and maps
  error codes to translated messages). Don't call `fetch` directly and don't
  use XHR.
- **Build DOM with `textContent`, never `innerHTML`** for anything that holds
  user text. Rendered markdown goes through `public/js/markdown.js` /
  `render.js`, which build nodes safely.
- **Every visible string is translated.** Use `t("key")` / `tn("key", count)`
  from `public/js/i18n.js`. Add the key to `public/locales/en.json` **and** to
  every other locale file. `tests/i18n.test.ts` fails on painted English
  literals or missing keys.
- **The visibility law.** Any query that returns posts, replies, users or chat
  to someone who might not be staff must hide content that is hidden, by an
  actively banned member, or across a block. Use the helpers in
  `api/core/visibility.ts` (`canViewPost`, `viewablePostSql`,
  `ACTIVE_BAN_SQL`) and `api/core/blocks.ts` rather than writing your own
  filter. The `wempos-forum-visibility-law` skill has the full checklist.
- **Roles.** The database stores `member`, `moderator`, `admin`; the public
  names are member, admin, owner (`api/core/roles.ts` maps them). Staff means
  admin or owner.
- **Errors.** Throw `HttpError` from `api/core/http.ts`; error messages that
  the client translates have a code in `api/core/error-codes.ts`.
- **License header** on every new `.ts`/`.js`/`.css` file (see AGENTS.md).
- **TypeScript, strict.** `pnpm typecheck` must stay at 0 errors and no file
  gets `@ts-nocheck`. See [docs/typescript.md](docs/typescript.md) for the
  type-aware lint rules (`void` for fire-and-forget calls, `res.json<T>()`).
- **Commits**: `type: description` (feat, fix, refactor, docs, test, chore,
  perf, ci), with attribution trailer.

## Testing

```sh
export PATH="$HOME/Library/pnpm/bin:$PATH"   # if pnpm isn't on PATH
pnpm install
pnpm check                                   # lint + the whole suite (what CI runs)
pnpm test                                    # fetches the vendor cache, then node --test
pnpm lint                                    # ESLint (CI runs it too)
pnpm test:watch                              # re-run tests on save
node --test tests/chat.test.ts              # one file
```

`pnpm test` first runs `scripts/vendor-fetch.ts`, which fills the git-ignored
`public/js/vendor/` cache from the package registry (checked against
`public/js/vendor-cdn.js`), so the first run needs network access to
registry.npmjs.org. Later runs skip files that are already correct.

Helpers in `tests/helpers/`:

- `d1.ts` — an in-memory D1 fake backed by `node:sqlite`. `loadSchema()`
  applies every file in `migrations/`; `makeEnv()` builds a Worker `env` with
  the database, rate limiters and assets.
- `seed.ts` — `seedUser`, `seedPost`, `seedBan`, `forgeSession` (a signed-in
  session), `makeRequest` and `call(env, path, options)` to drive the real
  worker handlers.
- `fake-dom.ts` — a small DOM for testing `public/js` modules without a
  browser. Import those modules as `#client/<name>.js`: it runs the shipped
  `public/js` file and types it from `src/client` (docs/typescript.md).
- `timing.ts`, `markdown-fuzz.ts`, `string-literals.ts` — timing pins,
  fuzz inputs, and the literal scanner used by the i18n tests.

Write the failing test first, then the fix. The `wempos-forum-test-harness`
skill explains the helpers in more depth.

## Running locally

```sh
pnpm setup:local   # once: writes .dev.vars (if missing) + migrates both local DBs
pnpm dev           # http://localhost:8787, fully local, no Cloudflare login
```

- `pnpm setup:local` writes `.dev.vars` with random `PASSWORD_PEPPER`,
  `SETUP_SECRET` and `RELAY_KEYS_ACCOUNTS` plus `CAPTCHA=off`, only when the file
  is missing (it never overwrites and never prints a value), then runs
  `pnpm run db:migrate:local`. Don't call it `pnpm setup`: that is a built-in
  pnpm command.
- `pnpm run db:migrate:local` applies `migrations/` to `wempo-forum-data` and
  `migrations-search/` to the `SEARCH_DB` database, both local
  (`scripts/migrate-local.ts`; search is skipped when `wrangler.toml` has no
  `SEARCH_DB` binding). Rerun it after pulling new migrations.
- `pnpm dev` builds stock Anubis to WebAssembly when Go is installed
  (`scripts/build-anubis.ts --optional`; without Go it writes placeholders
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
`{ "<locale>": "<text>" }`; locales it leaves out get the English text, and
`tests/i18n.test.ts` fails once more than 8% of a file's values equal
English, so translate them.

## Project skills

Project skills live in `.claude/skills/wempos-forum-*` and ship with the repo,
so every clone has them. Invoke the one that matches your task:

| Skill | Use it when |
|---|---|
| `wempos-forum-patterns` | Editing `worker.ts`, `api/*.ts` or `src/client`; placing tests; writing commits |
| `wempos-forum-test-harness` | Adding or fixing tests, faking D1, forging a session |
| `wempos-forum-visibility-law` | Writing any query that returns posts/users/chat |
| `wempos-forum-ritual` | Any remote D1 migration |
| `wempos-forum-feature-wave`, `wempos-forum-wave-lead` | Planning or leading a feature wave |
| `wempos-forum-ship-review` | Giving a SHIP/BLOCK verdict on a commit range |
| `wempos-forum-fleet-ops`, `wempos-forum-agent-fanout` | Fielding seats, briefs, the taskboard |
| `wempos-forum-chat-widget` | The chat panel and Who's Online |
| `wempos-forum-cross-app-signin` | Forum sign-in, and employee SSO through Wempo Accounts |
| `wempos-forum-mcp-tools`, `wempos-forum-agent-discovery` | `/mcp`, robots/sitemap, markdown-for-agents, `.well-known` |
| `wempos-forum-bot-ops` | The forum's helper bot |
| `wempos-forum-owner-web-edits` | Before any push or deploy, or whenever `origin/development` has moved (the owner sometimes edits `development` in the GitHub web editor) |
| `wempos-forum-patch-release` | User-only (`/wempos-forum-patch-release`): cutting a 5.x.y patch on `production` once Wempo has OK'd it |

## Before you finish

1. `pnpm check` (`pnpm lint` + `pnpm test`) is green.
2. Your diff touches only the paths your task named.
3. New files carry the license header; new strings exist in every locale.
4. You haven't pushed, merged or deployed unless your task said to.
