---
paths:
  - "worker.js"
  - "api/**/*.js"
---

# Worker / API rules (from AGENTS-ONBOARDING.md)

- One module per feature in `api/`, each exporting a `handle…Routes` function;
  shared leaves live in `api/core/` (edit them like any other file).
- Visibility law: any query returning posts, replies, users or chat to a
  possible non-staff viewer must hide hidden content, actively banned members
  and blocked users. Use `canViewPost`, `viewablePostSql`, `ACTIVE_BAN_SQL`
  (`api/core/visibility.js`) and `api/core/blocks.js`; load the
  `wempos-forum-visibility-law` skill.
- Roles: DB stores member/moderator/admin; public names are member/admin/owner
  (`api/core/roles.js`). Staff = admin or owner.
- Errors: throw `HttpError` (`api/core/http.js`). A message the page should translate
  also carries a `code`.
- Bound params, LIMIT on every list query, CSRF on writes. D1 and R2 only, no KV.
- New files start with the 19-line notice from `public/js/core/api.js`. Plain
  JavaScript only, no TypeScript.
