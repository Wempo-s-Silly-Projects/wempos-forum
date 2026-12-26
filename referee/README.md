# The referee

A black-box behaviour referee for Wempo's Forum. It records what a build
(by default `development`) does on every route it can find, as every kind of
viewer, in eight worlds, then replays the very same requests against another
build (the Project Multiverse rebuild, a hand-written 6.0, a self-hosted
runtime) and prints a scoreboard per ledger phase plus a readable list of
every difference. Plain JS, `node:test` friendly, no network.

## The one command

```sh
node referee/bin/referee.js check --candidate claude/project-thread-sbwztt
```

`check` with no `--candidate` replays development against itself (the
self-test: it must report zero differences). Exit code 1 means open
differences. Reports land in `~/.cache/wempo-referee/reports/<stamp>/report.md`.

Other commands: `prepare`, `record --build <ref|dir> --name <run>`,
`compare <runA> <runB>`, `spec` (plain-words spec per phase),
`mutants --patches <dir> [--quiet]` (seeded-change hunt, prints caught/total).

## How it works

- **Route inventory** (`lib/inventory.js`): every path string and anchored
  path regex in `worker.*`, `api/**` and the client router; regexes become
  example paths with seeded ids and names. Development: 330 patterns.
- **Real requests** (`data/harvested.jsonl`): 8,756 requests captured by
  running development's old test suite with `worker.fetch` wrapped
  (6,252 distinct, real bodies, 710 route+method shapes).
- **The database is the referee's** (`lib/d1.js`, `lib/world.js`): it
  applies the baseline's migrations, seeds a cast of 15 viewers (owner,
  admin, member, member without facts, kid, paused kid, banned, silenced,
  pending approval, blocked pair, hidden profile, 2FA, agent key, API key)
  plus guest, guest session and relay token, and a small forum. Template
  files are built once; every build gets byte-identical copies, so the
  second build never seeds anything.
- **Worlds**: default, all modules on, all modules off, login required,
  DB maintenance, every limiter refusing, site-down maintenance, admin host.
- **Determinism** (`lib/determinism.js`): frozen clock, seeded randomness
  per case, fake network (outbound fetches recorded), fake AI and mail.
- **Recording** (`lib/runner.js`): status, all headers, body (JSON parsed),
  rate-limit calls with keys, outbound calls, and a row-level database diff
  after every write. Fresh database copy after any write.
- **Comparing** (`lib/compare.js`): CSP by directive, list headers as sets,
  cookies by name + attributes, JSON deep diff, DB diff per table.
  `triage.json` holds reviewed intended differences (each with a reason).

## Results so far

- development vs development: two full `check` runs at 7674edd3
  (2026-12-26), each with 0 differences in 84,631 cases, 330 / 330 route
  patterns recorded. "Reached past the router" is a lenient measure: page
  routes always answer through the single-page fallback.
- Tuning set (`tests/tuning/`, visible to builders): 6 of 7 fair changes
  caught at 5476a2db. `t01` is left out: its patch makes invalid SQL, so the
  page just crashes. The miss is `t07`, a page size that is off by one: no seeded account has enough
  bookmarks to fill a page, so the seeded forum needs bigger lists.
- Held-out seeded changes: written by a separate agent to
  `/mnt/project-files/multiverse-referee/heldout/` (not read by builders);
  score with `mutants --patches <that dir> --quiet`. **Not run yet.**
