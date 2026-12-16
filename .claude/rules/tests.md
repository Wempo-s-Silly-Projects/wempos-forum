---
paths:
  - "tests/**"
---

# Test rules (from AGENTS-ONBOARDING.md)

- `node --test` suite, one file per feature. Write the failing test first.
- Helpers in `tests/helpers/`: `d1.mjs` (in-memory D1, `loadSchema()`,
  `makeEnv()`), `seed.mjs` (`seedUser`, `seedPost`, `forgeSession`, `call`),
  `fake-dom.mjs`, `timing.mjs`. Load the `wempos-forum-test-harness` skill.
- Run one file: `node --test tests/<file>.test.mjs`. Whole suite: `pnpm check`.
- Compare failures against origin/main before blaming your change.
