---
name: wempos-forum-test-harness
description: "Use when adding or fixing tests in Wempo's Forum, faking D1, signing a test member in, or when someone asks for test coverage of a route — explains tests/helpers/forum.js and d1.js and how to drive the real Worker"
metadata:
  version: "2.0.0"
  source: the plain JavaScript forum's tests, read 2026-12-26
---

# Forum test harness

- Runner: `pnpm test` → `node --test` (`node:test` + `node:assert/strict`), one `tests/<feature>.test.js` per feature. One file: `node --test tests/<file>.test.js`.
- `pnpm run test:server` runs the same suite on the parts a self-hosted forum is made of (`deploy/host/`). `scripts/check.sh` runs both.
- `tests/helpers/forum.js`: `forum()` is a small forum with its whole Worker and six members. It gives you
  - askers `guest`, `owner`, `admin`, `ann`, `bob`, `blocked` (Ann and `blocked` have a block between them): `await ann("posts", "POST", { body: "hi" })` → `{ status, headers, body }`. The path goes after `/api/`; cookie, Origin and CSRF token are sent along.
  - `as(userId)` for one more asker with a fresh session (`BANNED` is a banned member's id);
  - `post(id, author, { parent, body, board, visibility, at, pinned })`, `run(sql, ...binds)`, `setting(key, value)`, `switchOn(moduleId)` and `env`.
- `justBefore(env, part, other)` runs `other` right before the first batch with `part` in its SQL: the way to test a race.
- `tests/helpers/d1.js`: an in-memory D1 on `node:sqlite` with D1's shape and its limit of 100 bound parameters. `testEnv(extra)` is a bare `env`; `env.FORUM_DB.migrate()` applies every file in `migrations/`.
- `tests/helpers/live.js` runs the live connection, `csp.js` reads a CSP, `png.js` draws a real little PNG.

## Patterns
- Ask over HTTP, through the real Worker: routing, sign-in and headers are tested along. Pages and documents: `worker.fetch(new Request(url, init), env, ctx)`, like `tests/documents.test.js`.
- Agent and MCP tests: `env.AGENT_TOKENS = JSON.stringify({ [await sha256Hex(token)]: userId })`, like `tests/agents-protocols.test.js`.
- Counting statements? Hold the clock (`t.mock.timers`, `Date`), or the short caches run out halfway. Example: "opening a post costs the same few statements" in `tests/reading-posts.test.js`.
- Behavior changes on purpose → update the expectation; never weaken an assertion. A real bug found → `{ todo: "BUG: ..." }` and report it.
- Visibility tests: write RED first, cover hidden root, banned author (active vs expired/revoked), block pair both ways, invisible presence. Models: `tests/visibility.test.js`, `tests/reading-posts.test.js`, `tests/search.test.js`.

## Browser code
- Plain functions from `public/js` are imported straight into a test (`tests/write.test.js`, `tests/text.test.js`). There is no fake page.
- Anything with a page is tested in a real browser: `tests/e2e/*.e2e.js`, run with `pnpm e2e` (one spec: `pnpm e2e members`). It starts a throwaway forum on the local engine and never touches beta or the live site. `tests/e2e/visitor.js` opens visitors and signs members up.

## Safety nets (never loosen; extend when you add a surface)
- Nothing hidden, banned or behind a spoiler in feeds, sitemap, markdown and pages: `tests/documents.test.js`. In lists: `tests/reading-posts.test.js`.
- Odd feed links are refused, and pages never skip or repeat: `tests/reading-posts.test.js`.
- The preload list is up to date and page scripts only import files that exist: `tests/frontend-core.test.js`.
- Deleting an account leaves nothing behind: `tests/account-leaves.test.js`.
- The licence notice on every script: `tests/license-headers.test.js`.
