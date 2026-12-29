---
name: wempos-forum-patterns
description: "Use when working in the Wempo's Forum repo, especially before editing worker.js, api/ or public/js, placing tests, or writing commits — conventions measured from git history"
metadata:
  version: "2.0.0"
  source: local-git-analysis + the plain JavaScript forum, read 2026-12-26
---

# Wempo's Forum Patterns

## Commits
- Conventional prefixes (`feat:`, `fix:`, `test:`, `chore:`, `docs:`, `ci:`) are the norm now (236 of the last 400 subjects; older history is free-form prose). Releases: `chore: release vX.Y.Z` bumping `package.json` + `wrangler.toml` VERSION.
- The owner also edits `development` in the GitHub web UI — always fetch and diff `HEAD..origin/development` before pushing (wempos-forum-owner-web-edits).

## Architecture
- Plain JavaScript everywhere, no build: the files in the repo are the files that run.
- `worker.js`: single Workers entry. Order: `*.workers.dev` → 301 to the forum's own address; maintenance page; admin host; `/api/*` → `routeApi` → `dispatch(API_HANDLERS, …)` (`api/core/http.js`); `/mcp`, `/a2a` and the other documents for programs; the browser check; everything else → `env.ASSETS`, where `stampPage` (`api/core/page-shell.js`) gives HTML its `app-build` tag + `no-store`.
- `api/*.js`: one feature per module exporting a `handle…Routes(request, env, url, path, method, ctx)` that returns `null`/`undefined` when the path isn't its own; add it to `API_HANDLERS`. Most are a table of routes (`routesFrom`, `api/core/routes.js`).
- `api/core/*.js`: what features share (auth, http, crypto, passwords, visibility, blocks, shapers, spoilers, writers, db).
- `public/js`: ES modules, one folder per area (`read`, `write`, `members`, `desk`, `online`, `fun`, `text`), each with an `index.js` that names its pages and actions; `core/` is what they share, `shared/` is also used by the Worker. One `api()` fetch wrapper in `public/js/core/api.js` (fetch only, XHR banned). Strings via `t()` from `public/js/core/i18n.js`, locales in `public/locales/*.json`.
- Every source file starts with the 19-line AGPLv3 notice (`//` JS, `/* */` CSS); `tests/license-headers.test.js` enforces it on scripts.

## Client laws
- **Spoiler masking**: every preview/excerpt/snippet/title surface goes through `maskedExcerpt(text, max)` (masks BEFORE cutting) or `maskSpoilers` (`public/js/shared/markdown-core.js`; the Worker takes them from `api/core/spoilers.js`).
- **Account-scoped localStorage**: go through `device` / `tab` (`public/js/core/storage.js`). Per-member keys carry `:u<id>` and read/write nothing until the id is known. Every new key family is removed in its area's `onSignOut` (`public/js/<area>/index.js`), which runs even when the server can't be reached. Device prefs (theme, text size, locale) stay.
- **IME guard**: any Enter/Tab keydown that sends/submits/picks bails first on `isPickingWord(event)` (`public/js/core/dom.js`).
- **modulepreload**: added or moved a browser module? Run `pnpm preloads`; `tests/frontend-core.test.js` fails on an old list or an import of a file that isn't there.
- **Defaults**: activity-revealing or behavior-changing features are opt-in, never default-on.
- Page-view-only features (jumps, folds, toggles) touch no storage or `api()`.

## Server laws
- **Visibility**: every non-staff read obeys wempos-forum-visibility-law (`api/core/visibility.js`).
- **Writes**: start with `startMemberWrite` or `startStaffWrite` (`api/core/writers.js`): `requireUser` (→ `requireCsrf` → `assertSameOrigin` + `X-CSRF-Token`), `assertNotBanned`, `rateLimit`. Then the word filter and the caps. Did the write really happen? `wroteRow(result)` (`api/core/db.js`), never `changes === 1`.
- **Free plan limits**: 50 database queries a request, 100 bound values a query, 50 bytes in a LIKE pattern.
- **Feed page size**: every feed variant pages by `FEED_PAGE_SIZE` (20, `api/posts-feed.js`), no caller-supplied limit. Chunk IN-lists before raising it.
- **Feed cursors**: strict patterns in `api/core/cursors.js`; anything odd is a 400 ("odd feed links are refused" in `tests/reading-posts.test.js`).
- **Client checks are advisory; the server enforces** (3 pictures a post, 10 MiB each, the real type read from the bytes, metadata stripped: `api/attachment-intake.js`, `api/core/images.js`).
- **Migrations**: CREATE-only, next number = one above the highest number in `migrations/` AND in the remote `d1_migrations` ledger names; never reuse a ledger name (see wempos-forum-ritual); remote only via the ritual.

## Testing
- `pnpm test` = `node --test` over `tests/*.test.js` with a D1 stand-in on real SQLite (wempos-forum-test-harness). Test behaviour through the Worker; pages in a real browser with `pnpm e2e`.
