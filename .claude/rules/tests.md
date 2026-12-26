---
paths:
  - "tests/**"
---

# Test rules (from AGENTS-ONBOARDING.md)

- `node --test` suite, one file per feature. Write the failing test first.
- Helpers in `tests/helpers/`: `d1.ts` (in-memory D1, `loadSchema()`,
  `makeEnv()`), `seed.ts` (`seedUser`, `seedPost`, `forgeSession`, `call`),
  `fake-dom.ts`, `timing.ts`. Load the `wempos-forum-test-harness` skill.
- Run one file: `node --test tests/<file>.test.ts`. Whole suite: `pnpm check`.
- Compare failures against origin/development before blaming your change.
