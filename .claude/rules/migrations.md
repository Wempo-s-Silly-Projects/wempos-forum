---
paths:
  - "migrations/**"
  - "migrations-search/**"
---

# Migration rules

- Never edit a migration that has shipped; add a new one numbered one above
  the highest file in the folder.
- Local: `pnpm run db:migrate:local`. Remote (beta or prod) applies ONLY under
  the `wempos-forum-ritual` skill: check each migration by NAME in
  `d1_migrations` before and after (NAME-PRESENCE, never the row count alone).
- Production D1 writes by agents are denied outside that ritual.
