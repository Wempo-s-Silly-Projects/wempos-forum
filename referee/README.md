# The referee

A black-box behaviour referee for Wempo's Forum. It records what a build
(by default `development`) does on every route it can find, as every kind of
viewer, in a dozen different worlds, then replays the very same requests against another
build (the Project Multiverse rebuild, a hand-written 6.0, a self-hosted
runtime) and prints a scoreboard per ledger phase plus a readable list of
every difference. Plain JS, `node:test` friendly, no network.

## The one command

```sh
node referee/bin/referee.js check --candidate claude/project-thread-d14gsv
```

`check` with no `--candidate` replays development against itself (the
self-test: it must report zero differences; the second run plays the checks
back to front, so a check that depends on another shows up). Exit code 1
means open differences or routes that aren't built yet. Reports land in `~/.cache/wempo-referee/reports/<stamp>/report.md`.

Other commands: `prepare`, `record --build <ref|dir> --name <run>`,
`compare <runA> <runB>`, `spec` (plain-words spec per phase),
`mutants --patches <dir> [--quiet]` (seeded-change hunt, prints caught/total).
`node referee/bin/old-tests.js` samples the old tests and writes, for each, a
one-line server change that makes it fail, ready for `mutants`.
The referee's own tests: `node --test referee/tests/`.

## How it works

- **Route inventory** (`lib/inventory.js`): every path string and anchored
  path regex in `worker.*`, `api/**` and the client router; regexes become
  example paths with seeded ids and names. Development: 345 patterns.
- **Real requests** (`data/harvested.jsonl`): 8,756 requests captured by
  running development's old test suite with `worker.fetch` wrapped
  (6,252 distinct, real bodies, 710 route+method shapes).
- **Writes that really work** (`data/working.jsonl`, `lib/working.js`): the old
  suite mostly tests refusals, and a request refused at the door never meets
  the rules behind it. So for each write there is a request development said
  yes to, asked by everyone, about every post, with each field right at every
  limit the code names (in letters and in emoji) and with contact details in it.
- **Twists on them** (`lib/cases.js`): the same write twice, the same write
  retried with the same retry key, text wrapped in spaces, every field and
  every query parameter with odd values, and every kind of viewer.
- **Stories** (`lib/features.js`, `lib/scripted.js`): features that only do
  something once something exists, played step by step.
- **The database is the referee's** (`lib/d1.js`, `lib/world.js`,
  `lib/fullness.js`): it applies the baseline's migrations, seeds a cast of
  23 accounts (owner, admins, members, kids, banned, silenced, waiting for
  approval, a blocked pair, a hidden profile, 2FA, newcomers, and accounts
  whose ban, silence or session ends this very second) plus guest, guest
  session and relay token, and a forum with a row in nearly every table.
  Template files are built once; every build gets byte-identical copies, so
  the second build never seeds anything. A build that brings migrations of its
  own gets copies with those applied, as after its deploy.
- **Worlds** (`WORLDS` in `lib/world.js`): the defaults, every module on, every
  module off, every setting off its default, login required, maintenance,
  every limiter refusing, the admin host, connected to the other apps, an
  empty forum, lists longer than a page (modules off and on), and one where
  every feature is in use and every capped list is exactly full (`lib/laden.js`).
- **Determinism** (`lib/determinism.js`): frozen clock and seeded randomness
  per case, SQL's own `'now'` and `random()` included, fake network (outbound fetches recorded), fake AI and mail.
- **Recording** (`lib/runner.js`): status, all headers, body (JSON parsed),
  rate-limit calls with keys, outbound calls, and a row-level database diff
  after every write. Fresh database copy after any write.
- **Comparing** (`lib/compare.js`): CSP by directive, list headers as sets,
  cookies by name + attributes, JSON deep diff, DB diff per table. A page is
  compared by what is on it, without comments, and by its scripts apart.
  `triage.json` holds reviewed intended differences (each with a reason).
  `REFEREE_TRIAGE=<file>` adds a second list from outside the repository, for a
  difference that can't be described in public yet.

## Keeping the hidden set hidden

The newest `heldout*` folder in `/mnt/project-files/multiverse-referee/` holds
seeded changes written by someone who didn't build the referee. Whoever tunes the referee never opens
them and scores with `--quiet`. Once a miss from that set is used to improve
the referee, the set is spent and a new one has to be written.

## What it proved, and what it can't see

Results from 27 December 2026:

- `development` against itself, the second time back to front: 451,798 checks,
  0 differences.
- Hidden changes it had never seen: 39, 36 and 35 of 50 caught in three sets.
  The third set was scored once, so 70% is the honest number. The goal was
  95%, and that is **not met**: a clean scoreboard doesn't prove a build is the same.
- 98 changes that make one old test fail: 94 caught.

What it doesn't cover:

- It asks the server and reads the answers. It never opens a browser, so
  buttons, layout and scripts need the browser checks.
- It sends no real browser's user agent, so whatever is painted into a page
  only for browsers (the first screen, the boot answers) isn't compared.
- For a page's text it reports the first difference only. Fix that one, then
  run it again.
- "Every module on" means the modules the base build knows. A switch that only
  the candidate has stays off, and so does everything behind it.
