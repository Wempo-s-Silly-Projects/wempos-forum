# contributing to Wempo's Forum

thanks for wanting to help!! bug fixes, small features, translation fixes
and doc improvements are all welcome. please be kind; everyone here follows
the [Code of Conduct](CODE_OF_CONDUCT.md) :3

## before you start

- for anything bigger than a small fix, open an issue first so we can agree on
  the idea before you spend time on it.
- found a security problem? **don't** open an issue — follow
  [SECURITY.md](SECURITY.md).
- want to know how the code fits together? read
  [docs/architecture.md](docs/architecture.md).

## setting up

you need Node.js 22.18 or newer and [pnpm](https://pnpm.io). please use pnpm, not
npm.

```sh
git clone https://github.com/Wempo-s-Silly-Projects/wempos-forum
cd wempos-forum
pnpm install
pnpm setup:local    # once: local secrets in .dev.vars + both local databases
pnpm dev            # the forum at http://localhost:8787, no Cloudflare login
pnpm check          # lint + the test suite, the same checks CI runs
```

`pnpm setup:local` creates `.dev.vars` with random local-only secrets and
`CAPTCHA=off` (which switches the CAPTCHA off locally), but only if the file doesn't exist yet: it never
overwrites yours and never prints the values. then it applies every
migration to both local databases. rerun `pnpm run db:migrate:local` after
pulling new migrations. `.dev.vars` is git-ignored: never commit it, or any
`.env` file. this repository is public.

sign in at <http://localhost:8787/signin> once an account exists. to make
the first one, open <http://localhost:8787/setup> once and create the owner account with
the `SETUP_SECRET` from `.dev.vars`; that signs you in. AI features (the
Workers AI binding) are unavailable locally.

other handy commands:

| command | what it does |
|---|---|
| `pnpm test:watch` | Re-runs the tests when you save a file |
| `pnpm i18n:add <key> "<English>"` | adds a translation key to every locale file (see [translations](#translations)) |
| `pnpm i18n:remove <key>` | removes a translation key from every locale file |

### using an AI coding agent (optional)

the rules for AI coding agents are in [AGENTS.md](AGENTS.md); Claude Code,
gemini CLI, codex, cursor, copilot and other tools that read `AGENTS.md`,
`CLAUDE.md` or `GEMINI.md` pick them up automatically. the project's claude
Code skills, commands and guard rules ship in `.claude/`.

to work with the same Claude Code setup the maintainer uses (instructions,
the GLM-Flash output style, coding rules and plugin list), install
[claude-setup](https://github.com/Wempo-s-Silly-Projects/claude-setup) into
`~/.claude`. its installer backs up your existing files first:

```sh
git clone https://github.com/Wempo-s-Silly-Projects/claude-setup ~/claude-setup
bash ~/claude-setup/install.sh
```

then add the plugins listed in its `PLUGINS.md`.

## making a change

1. fork the repo (or create a branch if you have access). branch off `development`
   with a short, descriptive name, like `fix-chat-badge`.
2. make your change. keep it focused: one fix or feature per pull request.
3. add or update tests. bug fixes should come with a test that fails without
   the fix.
4. run `pnpm check` (lint + tests) and make sure everything passes. CI also runs semgrep
   (`.github/workflows/semgrep.yml`), a security scan that fails on findings.
5. open a pull request against `development`. say what changed and why, and how you
   tested it. screenshots help for anything visual.

a maintainer will review it. we may ask for changes — that's normal, not a
rejection.

## Code style

- **plain JavaScript ES modules.** no framework, no bundler, no build step,
  and no new runtime dependencies. the files in `public/js/` are exactly what
  the browser runs.
- in the browser, make requests through the `api()` helper in
  `public/js/api.js`.
- put user text on the page with `textContent`, never `innerHTML`.
- anything that shows posts, replies or members to other people has to respect
  hidden posts, bans and blocks. use the helpers in `api/core/visibility.ts`
  and `api/core/blocks.ts`.
- database changes go in a **new** numbered file in `migrations/`. never edit
  a migration that has already been released.

### coding standards

the code is TypeScript, checked strictly (`pnpm typecheck`, see
[docs/typescript.md](docs/typescript.md)). the style guide is ESLint's
**recommended** rule set (`@eslint/js` `configs.recommended`) plus
typescript-eslint's recommended rules and a few type-aware ones (no unawaited
promises, no throwing non-errors, no casts that do nothing), configured in
[`eslint.config.js`](eslint.config.js) with the right globals for each
runtime (browser, Workers, Node for tests). on top of that:

- the project rules above (no framework or bundler, `textContent` only, the
  shared visibility helpers, the `api()` wrapper);
- every file runs in strict mode, because it's an ES module;
- no `any`, no `!` non-null assertions, and no `@ts-nocheck`;
- shell scripts must pass [ShellCheck](https://www.shellcheck.net/);
- every `.ts`, `.js` and `.css` file starts with the license header (see
  below).

these are enforced automatically. `pnpm lint` (ESLint), ShellCheck,
`reuse lint` and the license-header test (part of `pnpm test`) all run in
CI on every push and pull request. a failing check turns the change red, and
red changes don't get merged or deployed. the vendored
files and `docs/` are excluded from ESLint (see the `ignores` list). any
other exception must be a rare, inline `eslint-disable` comment that says
why.

### Code review

every change gets reviewed before it's released. the reviewer checks that:

1. it does one thing, matches the description, and doesn't touch unrelated
   files;
2. tests come with it (bug fixes need a test that fails without the fix),
   and `pnpm test` and `pnpm lint` pass in CI;
3. it keeps the security rules: writes go through `requireUser`, reads that
   show content go through the visibility helpers, SQL uses bound
   parameters, user text goes through `textContent`, and no secrets are
   committed;
4. any new input is checked against an allow-list (type, length, format);
5. CodeQL, semgrep, gitleaks and the dependency audit report no new
   findings;
6. docs, translations and CHANGELOG.md are updated when behavior changes.

a change is accepted when all six points hold and CI is green.

the project has one maintainer (see [GOVERNANCE.md](GOVERNANCE.md)), so
today the maintainer reviews contributors' pull requests and checks their
own and AI-assisted changes against this same list, with help from
automated review bots. there isn't a second human reviewer yet.

## License headers

Wempo's Forum is licensed under the GNU AGPL, version 3 or later. By
contributing, you agree your contribution is licensed the same way.

Every new `.ts` or `.js` file must start with the 17-line license notice,
then the two SPDX lines (the license identifier and the copyright line),
then a blank line. Copy all 19 lines from the top of any existing file, such
as `src/client/api.ts`. New `.css` files carry the same notice and SPDX lines
in `/* ... */` comments (copy them from `public/styles.css`). The test suite
checks this.

Files that cannot hold a comment (JSON, images, config) get their license
from `REUSE.toml`, and the license texts live in `LICENSES/`. The project
follows the [REUSE](https://reuse.software/) specification; `reuse lint` (run
by CI) must pass. If you add such a file somewhere `REUSE.toml` does not
already cover, add its path there.

Any third-party code you bring in must be compatible with the AGPLv3.

## translations

the forum is translated into 73 languages. if you add or change text that
people see:

1. add the string to `public/locales/en.json` with a clear key.
2. add the same key to **every** other file in `public/locales/`.
   `pnpm i18n:add <key> "<English text>"` does both at once (add
   `--translations <file.json>` with `{ "<locale>": "<text>" }` to fill in
   the translations too); `pnpm i18n:remove <key>` undoes it.
3. in code, show it with `t("your.key")` (or `tn("your.key", count)` for
   plurals) from `public/js/i18n.js`. don't hard-code English text.

the test suite fails if a visible string isn't translated or a key is missing.

spotted a translation that sounds off? a pull request fixing it is very
welcome, or post it in the forum's Suggestions board.

### translating

volunteer translators can work on Hosted Weblate (once the project is live)
or send a pull request that edits `public/locales/*.json`. see
[docs/translating.md](docs/translating.md) for the file rules, the style
guide and the list of locales that need a native speaker most.

## commit messages

use this format:

```
<type>: <short description>

<optional longer explanation>
```

types: `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf`, `ci`.

examples:

```
fix: keep the chat badge in sync after muting a group
docs: explain backup codes in the member guide
```

## versioning

Wempo's Forum follows [Semantic Versioning 2.0.0](https://semver.org/spec/v2.0.0.html).
every release is tagged `vX.Y.Z` and gets a GitHub release. the live version
is shown at `/api/version`.

SemVer needs a declared public API. for the forum it is:

1. the documented HTTP routes under `/api/` and their JSON request and
   response shapes (see [docs/api.md](docs/api.md));
2. the MCP tool names and their arguments;
3. the self-hosting config vars in `wrangler.example.toml`;
4. the `migrations/` chain, which self-hosters apply in order.

what each part of the number means:

- **MAJOR** — an incompatible change to any of the above: removing or
  renaming a route, a JSON field, an MCP tool or argument, or a config var,
  or a migration that is not purely additive.
- **MINOR** — new features that keep everything above working. every
  feature release is a MINOR.
- **PATCH** — bug fixes only.

deprecations: before something in the public API is removed, a MINOR
release marks it in `CHANGELOG.md` under **deprecated**, at least one MINOR
release before the MAJOR release that removes it.

we considered [CalVer](https://calver.org/) (versions made from release
dates) and did not choose it: people who run their own copy need to know
whether an update is safe to take, and a date does not tell them that.

## releases

releases and deploys are done by the maintainers. you don't need to bump the
version or touch `CHANGELOG.md` in your pull request — we'll take care of it.
