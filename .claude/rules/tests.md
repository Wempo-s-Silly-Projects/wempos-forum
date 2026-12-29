---
paths:
  - "tests/**"
---

# Test rules (from AGENTS-ONBOARDING.md)

- `node --test` suite, one file per feature. Write the failing test first.
- Helpers in `tests/helpers/`: `d1.js` (an in-memory D1 with every migration,
  `testEnv()`), `forum.js` (`forum()`: a small forum with an owner, an admin and
  members, spoken to over HTTP), `live.js` (the live connection).
- Counting statements? Hold the clock (`t.mock.timers`, `Date`), or the short
  caches run out halfway.
- Run one file: `node --test tests/<file>.test.js`. Whole suite: `pnpm check`.
  On the self-host parts: `pnpm run test:server`. In a browser: `pnpm e2e`.
- Compare failures against origin/development before blaming your change.
