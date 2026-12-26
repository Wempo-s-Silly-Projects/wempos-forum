---
name: wempos-forum-ship-review
description: "Use when reviewing a Wempo's Forum commit range for a SHIP/BLOCK verdict — before issuing any gate verdict on wave code"
metadata:
  version: 1.1.0
  source: forum wave gates through v5.0.0 (rewritten 2026-11-21; GooberCord economy checks removed)
---

# Wempo's Forum Ship Review

Run every check on `git diff <base>..<sha>` before a verdict; a verdict without them is decoration.

1. **Visibility law** — every new/changed read that a non-staff viewer can reach: `visibility='public'`, no ACTIVE ban (`ACTIVE_BAN_SQL`/`banFilterSql`), every ancestor (parent + root) passes too (`canViewPost` / `viewablePostSql`), and block pairs hidden BOTH directions (`viewerBlockFilterSql`/`blockPairExists`). Staff bypass only where the existing helpers do. A new route gets its own case next to its feature's tests, like "hidden posts, banned authors and blocked members stay out of the lists" in `tests/reading-posts.test.js`.
2. **Bind budget** — every statement's at most 100 bound params at a full `FEED_PAGE_SIZE` page with a blocking viewer (the test database refuses more, like D1 does), and a request stays under the free plan's 50 queries. Bound `?` only, no string-built user input.
3. **Writes** — `startMemberWrite` / `startStaffWrite` in `api/core/writers.js` (or `requireUser` with its `assertSameOrigin` + `X-CSRF-Token` check, `assertNotBanned` and `rateLimit`), word filter, caps; a write that must apply uses `requireRowChanged` or `wroteRow`, never `changes === 1`. MCP twins reuse the same path.
4. **Spoilers** — every new preview/excerpt/title surface masks (`maskedExcerpt`/`maskSpoilers`), with a test that the spoiler's words aren't in the answer.
5. **Storage** — new localStorage key families are `:u<id>`-scoped and wiped by their area's `onSignOut` (`public/js/<area>/index.js`); device prefs excepted.
6. **Defaults & strings** — activity-revealing features opt-in; new strings exist in every locale under `public/locales`, actually translated.
7. **Migrations** — CREATE-only, fresh number (one above the highest number in `migrations/` AND in the remote `d1_migrations` ledger names; never reuse a ledger name (see wempos-forum-ritual)), local-applied, and remote applied via wempos-forum-ritual BEFORE the deploy that needs it.
8. **Tests never shrink** — an edited assertion must not get weaker (no loosened regex, dropped case, lowered count, `todo`/`skip` added without a `BUG:` reason); fakes must be row-count-aware (a fake that always returns `changes: 1` hides lost-race bugs).
9. **Hygiene** — AGPL header on new files, no `public/js/vendor/*` diff, no secrets/`.dev.vars`, VERSION bumped in both `package.json` and `wrangler.toml`; on shared files the commit carries only its lane's hunks.

Verdict format: SHIP/BLOCK bound to the exact SHA, each check PASS or the finding's file:line, every finding with a severity (CRITICAL/HIGH/MEDIUM/LOW) and a failure scenario. Suite evidence = `pnpm test` count at that SHA in an isolated worktree.
