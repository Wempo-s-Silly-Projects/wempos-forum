---
paths:
  - "worker.mjs"
  - "constants.mjs"
  - "api/**/*.mjs"
---

# Worker / API rules (from AGENTS-ONBOARDING.md)

- One module per feature in `api/`, each exporting a `handle…Routes` function;
  shared leaves live in `api/core/` (edit them like any other file).
- Visibility law: any query returning posts, replies, users or chat to a
  possible non-staff viewer must hide hidden content, actively banned members
  and blocked users. Use `canViewPost`, `viewablePostSql`, `ACTIVE_BAN_SQL`
  (`api/core/visibility.mjs`) and `api/core/blocks.mjs`; load the
  `wempos-forum-visibility-law` skill.
- Roles: DB stores member/moderator/admin; public names are member/admin/owner
  (`api/core/roles.mjs`). Staff = admin or owner.
- Errors: throw `HttpError` (`api/core/http.mjs`); translated messages need a
  code in `api/core/error-codes.mjs`.
- Bound params, LIMIT on every list query, CSRF on writes. D1 and R2 only, no KV.
- New `.mjs` files start with the 17-line AGPL notice + 2 SPDX lines.
