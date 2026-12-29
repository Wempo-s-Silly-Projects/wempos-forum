# TypeScript

The forum is moving from JavaScript to TypeScript, one phase at a time. Each
phase lands on `development` (beta) by itself and the tests stay green the whole way.

## How it works

- **No build step for the server or tests.** Wrangler's esbuild strips types
  when it bundles the Worker, and Node (22.18+, 26 in CI) strips them when
  `node --test` imports a `.ts` file. That means the code has to stick to
  *erasable* TypeScript: no `enum`, no `namespace`, no constructor parameter
  properties. `erasableSyntaxOnly` in `tsconfig.json` makes tsc reject them.
- **Import with the real extension.** Write `import { x } from "./db.ts"`, not
  `./db.js`, because Node loads the file that's named.
- **`pnpm typecheck`** runs `wrangler types --check` (is
  `worker-configuration.d.ts` still in step with `wrangler.toml`?), then
  `tsc -b tsconfig.client.json` (checks the browser code and writes its
  declarations to the git-ignored `.tsbuild/`), then `tsc -p .` for the Worker
  (TypeScript 7, the native compiler, strict). CI runs it in the Linting
  workflow, and `pnpm check` runs it too.
- **The Worker shares a few browser modules** (router, site-settings,
  markdown, reaction-set, top-menu, translate-languages, featured-link-url).
  It imports them from `src/client/*.ts`, and `tsconfig.json` references the
  client project, so tsc reads their declarations instead of re-checking DOM
  code without the DOM types. Wrangler's esbuild bundles the `.ts` source.
- **Changed a binding in `wrangler.toml`?** Run `pnpm types:worker` and commit
  the regenerated `worker-configuration.d.ts`.
- **Added a secret, or a var that isn't in `wrangler.toml`?** The generated
  file can't see those, so add the key (an optional string) to
  `api/core/env-extras.d.ts`.
- **Lint** will parse `.ts` with typescript-eslint once the first `.ts` source
  lands. typescript-eslint doesn't support TypeScript 7 yet, so it'll use the
  official `@typescript/typescript6` compatibility package. Type-checking
  always uses TypeScript 7.

## Phases

1. **Toolchain** (done): TypeScript 7, strict `tsconfig.json`, Worker types
   from `wrangler types`, `pnpm typecheck` in CI.
2. **Server rename** (done on main once lint covers `.ts`): `api/**`, `worker`
   and `constants` go from `.mjs` to `.ts`
   in one mechanical commit with no behaviour change. A file that doesn't pass
   strict yet starts with `// @ts-nocheck`, and a ratchet test makes sure that
   list only shrinks.
3. **Type the server (done):** the `@ts-nocheck` list is empty (cap 0).
   Browser modules the Worker shares come from `src/client/*.ts` through the
   project reference. Optional Env keys that wrangler can't see go in
   `api/core/env-extras.d.ts`, and an untyped npm package gets a small ambient
   declaration in `api/core/` (see `escape-html.d.ts`).
4. **Browser build (done):** the browser source is `src/client/**/*.ts`, and
   `pnpm build:client` (`scripts/build-client.ts`) turns each file into
   `public/js/**/*.js` at the same path (transpile only, no bundler). It uses
   Node's `stripTypeScriptTypes`, which swaps types for spaces, so every line
   and column matches the source and no source maps are needed; it also drops
   the `@ts-nocheck` line and turns relative `.ts` imports into `.js`. The
   importmap, modulepreload list, CSP hashes, service worker and `?v=`
   cache-buster keep working as they are. `public/js/vendor/**` stays vendored
   JavaScript, and the two classic ES5 scripts (`legacy-notice.js`,
   `polyfill-loader.js`) stay hand-written in `public/js/`, like `sw.js`.
   **The output is committed**, not built on deploy: Workers Builds (prod,
   beta, previews) and the `production` branch ship `public/js` as it is, with no
   build step, and tests keep importing it. So: edit
   `src/client`, run `pnpm build:client`, commit both. Backports to `production`
   cherry-pick the built `.js`, never the `.ts`.
5. **Browser typing (done):** phase 4 moved every browser file over with
   `// @ts-nocheck` (its own list, `tests/typescript-nocheck-client.json`,
   checked with `tsconfig.client.json`: DOM types, no Node); burn it down like
   the server's.
6. **Tests and scripts** move to `.ts`. Step 6a (done): every test and
   helper is now `tests/**/*.ts`, run straight by `node --test` (Node strips
   the types). Each not-yet-typed file starts with `// @ts-nocheck` and is
   listed in `tests/typescript-nocheck-tests.json`; `TESTS_NOCHECK_CAP` in
   `tests/typescript-nocheck.test.ts` only goes down. Step 6b (done): every
   script in `scripts/` is typed `.ts` with no `@ts-nocheck`, including
   `scripts/build-anubis.ts`, which `pnpm run deploy` runs on Workers Builds
   (Node 24.22.1 there, checked in the build logs 2026-12-17, strips types
   natively). Scripts that need the vendor pins import
   `src/client/vendor-cdn.ts`.
   Step 6c (done, main `1a575c20`): the shared helpers in `tests/helpers/`
   are typed (`makeEnv()` returns `TestEnv`, `asEnv()` builds a partial env)
   and every test came off the list: the manifest is `[]` and the cap is 0. Tests
   import browser modules as `#client/<name>.js` (package.json `imports`):
   Node loads the shipped `public/js/<name>.js`, and tsc reads the types
   from `src/client/<name>.ts` through the `types` condition. The
   vendored files and cache-busting `?query` imports keep their
   `../public/js/` paths. `tests/helpers/node-url.d.ts` lets `fs` take the
   global `URL` (the Workers types declare their own, so node's overloads
   reject `readFileSync(new URL(...))` otherwise).
7. **Finish (done):** zero `@ts-nocheck` anywhere (server, browser, tests,
   scripts), type-aware lint rules (see the guard rails), docs updated.
   Repo-wide `tsc` reports 0 errors.

## Guard rails

- **Suppression manifest.** Every file that still carries `// @ts-nocheck`
  is listed by name. CI fails if the list grows (new files included), and a
  file only comes off the list once it typechecks.
- **Test discovery** (phase 6a, `tests/typescript-test-discovery.test.ts`):
  `pnpm test` is plain `node --test`, every top-level test file is a
  `*.test.ts` that Node's default patterns find, and no helper matches a
  test pattern, so a renamed test can't quietly drop out.
- **No silent scans.** Tests that walk `api/` by file extension match `.ts`
  too; phase 2 fixed two that would otherwise have checked nothing.
- **Browser output check** (phase 4, `tests/client-build.test.ts`): every
  source file has exactly one output in `public/js/`, with nothing missing,
  stale or extra, so a hand edit to `public/js` fails the suite. Positions
  match the source, so there are no source maps to drift; the importmap and
  service worker tests keep checking their paths. The real-browser smoke tests
  stay too.
- **Lint rules for type safety** arrive early: no unexplained `any`, no `!`
  non-null assertions, no unchecked D1 row casts. Types don't validate input,
  so runtime validation at the HTTP and D1 edges stays.
- **Type-aware lint** (phase 7). A second `**/*.ts` block in
  `eslint.config.js` gives typescript-eslint the real type information and
  turns on the rules that catch bugs rather than style:
  `no-floating-promises` (node:test's own `test()`/`describe()` are allowed),
  `no-misused-promises` (async callbacks passed as arguments are allowed),
  `await-thenable`, `only-throw-error`, `prefer-promise-reject-errors`,
  `no-for-in-array`, `no-implied-eval`, `no-array-delete`,
  `no-unnecessary-type-assertion`, and the duplicate/redundant union checks.
  A call you mean to fire and forget is written `void call()`. A JSON body is
  read with `await res.json<Body>()`, not cast. The parser gets
  `tsconfig.client.json` first: the Worker imports some browser modules, and
  the first project that holds a file wins, so browser code keeps the DOM
  types. The parser runs on the TypeScript 6 API while `tsc` is TypeScript 7;
  when they disagree, change the code so both are happy rather than adding a
  disable. Left off for now, on purpose: the `no-unsafe-*` family (about 3k
  hits, mostly test JSON bodies), `restrict-*`, `no-base-to-string`,
  `require-await` and `unbound-method`. They're possible follow-ups, not bugs.
- **Release backports.** `production` stays JavaScript until the next major cut
  from `development`. A fix backported there gets its types stripped and its imports
  pointed back at `.mjs`/`.js` by hand.
- **Done** means zero suppressions, strict typecheck green, the same runtime
  behaviour, and every test passing.

## Why not a bundler (Vite and friends)?

A bundler turns `/js/*.js` into hashed chunks. That would break the importmap,
the modulepreload list and its load-path test, the CSP script hashes, the
service worker's precache, and the small-files layout that lets tests import
browser helpers. A plain file-for-file transpile gets us TypeScript without
moving a single URL.

## Rules that don't change

Every `.ts` file starts with the same 17-line AGPL notice, the two SPDX lines
and a blank line, just like `.js`. No `innerHTML`. pnpm only. Deploy only with
`pnpm run deploy`.
