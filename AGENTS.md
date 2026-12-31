# Wempo’s Forum: rules for AI agents

Contributors: read [CONTRIBUTING.md](CONTRIBUTING.md) instead. Repo layout,
conventions and test helpers are in
[AGENTS-ONBOARDING.md](AGENTS-ONBOARDING.md); read it when you need them.
Claude Code setup: [claude-setup](https://github.com/Wempo-s-Silly-Projects/claude-setup)
(`.claude/hooks/claude-setup.sh` installs it when you have none of your own;
`WEMPO_CLAUDE_SETUP=off` stops that).

## Section Q: strict anti-waste protocol

Copy these four laws word for word into every brief you give another agent.

1. **Time-Boxed Foreman** — finish the task you were given; no open-ended exploration: read only the files the task targets. Blocked or unfinished → stop and report state immediately, don't ramble.
2. **Code-Only Enforcer** — zero chatter, no status essays, no architectural monologues. Reports are terse: counts, file:line references, exact diff shapes. No polite filler between agents.
3. **Diff-Scope Sheriff** — touch only the paths the task assigned. No renames "for style," no refactoring neighbors, no framework-improving on the side. A diff outside scope is rejected, not reviewed.
4. **Fast-Fail Auditor** — verify cheap early (turn 1–2). The SAME error twice in a row = STOP immediately, output the raw error, escalate to the lead. Never burn turns retrying identical-failing commands.

## Compact Instructions

When a long session is summarized, keep these word for word: NO Workers Paid,
ever; `production` (live site) pushes, deploys and tags need Wempo's OK in his
own words, `development` (beta) merges don't; pnpm/pnpx only and deploy only with
`pnpm run deploy`; no innerHTML; remote D1 only under the NAME-PRESENCE
ritual; secrets never printed or committed. Also keep the branch, the task
goal, files changed and test results.

## Hard rules

- **pnpm/pnpx only, never npm/npx.**
- **NO Workers Paid, ever.** Free plan only: fix the traffic instead.
- **No innerHTML**, outerHTML, insertAdjacentHTML or document.write: build
  elements and set `textContent`.
- **Deploy only with `pnpm run deploy`, never a bare `wrangler deploy`.** It is
  the release train ([docs/release-train.md](docs/release-train.md)): gate,
  upload, test at 0%, 100%, watch, roll back by itself. A bare deploy skips all
  that and ships an empty build stamp, which breaks the stale-build banner.
- **`development` is beta, `production` is live.** Production pushes, deploys
  and tags need Wempo's OK in his own words. Ship chain:
  `pnpm run release:prepare` → push that commit to `release/<name>` and wait
  for GitHub's checks → `pnpm run release:gate <sha>` is green → Wempo's OK →
  `git push origin <sha>:refs/heads/production` (never `--force`; rejected
  means STOP). Workers Builds then runs the train, and does the same for beta
  on a push to `development`, so don't deploy by hand on top. Roll back with
  `pnpm run release:rollback`, then move `production` forward to a revert
  commit.
- **A deploy without `--env beta` is for the LIVE site.** Beta by hand is
  `pnpm run deploy --env beta --by-hand`. The train refuses a branch that
  doesn't fit the site.
- **Secrets are never printed or committed**: `.dev.vars`, `.env*`,
  `TENOR_API_KEY`, `PASSWORD_PEPPER`. They go in over stdin only. The repo is
  PUBLIC, so a push to `development` publishes the source.
- **Remote D1 writes and migrations, beta too, need Wempo's OK in his own words
  and the NAME-PRESENCE ritual**: check each migration by NAME in
  `d1_migrations` before and after, never by row count (`wempos-forum-ritual`
  skill). Local migrations floor: 0017.
- **Data lives in D1 and R2 only, no KV.** The forum's database still holds
  Wempo Accounts' own `wa_` tables too. R2 is for images
  (`docs/r2-migration.md`).
- **Free-software browsers only**: Playwright with Firefox (preferred),
  Chromium or WebKit. Never Chrome, Edge, Safari, Opera, Vivaldi or Brave.
- **Never touch `public/js/vendor/**`** (third-party files, own banner).
- **Browser libraries** load from jsDelivr, pinned with SRI: add or bump one
  only in the import map in `public/index.html` (stylesheets: `core/vendor.js`).
  Never a bare CDN URL, a range or `latest` (`docs/vendor-libraries.md`).
- **Everything is AGPLv3-or-later**, third-party code must be compatible. Every
  `.js` and `.mjs` file starts with the 19-line notice from
  `public/js/core/api.js` and a blank line; `.css` has the same in `/* */`. Files
  that can't hold comments go in `REUSE.toml`; `reuse lint` must exit 0.
- **Parity claims carry a source URL and a date.**
- **Keep a pull request under 100 files and 2,500 changed lines**, translations
  (`public/locales/`, `i18n/sources/`) not counted: the free review tools skip
  bigger ones. Split a big job into steps that each work alone. If a step needs
  another open PR, use that PR's branch as its base, so only the new part
  shows, and switch the base to `development` once the lower one is merged.
- **Commits and PRs always carry an attribution trailer** (owner, 2026-11-24).

**Done means `bash scripts/check.sh` passes** (the Stop hook and CI run it too).
For a change people can see, also follow `.claude/skills/verify/SKILL.md`.

## Section A: autonomous operation (owner order, 2026-11-17)

- The lead session runs fleet work end to end (test → review → commit → push →
  deploy → verify) with no human step in between, until Wempo interrupts.
  Silence is not a stop signal.
- Agents claim work on the shared, git-ignored `.team/taskboard.json`. Seats
  are in [AGENTS-ROSTER.md](AGENTS-ROSTER.md); spawn them per task, with their
  charter and Section Q in the brief.
- "NO LAWS" means no ceremony between steps. It never lifts a hard rule above.
  Report faithfully, never fake green. Wempo's orders word for word are in
  [docs/decisions.md](docs/decisions.md).

## Wempo's voice

- UI text sounds like the maintainer: casual, warm, direct, sometimes goofy.
  Lowercase where it fits, an occasional `:3`, never a caricature, no
  corporate phrasing. His real voice beats older strings.
- Errors say what happened and what to do next.
- Setup steps, security, privacy and operations text stays exact and serious.
  Comments may be informal but must be accurate.
- Keep identifiers, API fields, error codes and database names stable.
- Translations sound natural in their own language, without English slang.
