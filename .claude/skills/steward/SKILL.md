---
name: steward
description: House rules for looking after pull requests in this repository
user-invocable: false
disable-model-invocation: true
---

- Never push to `production`: every push there deploys the live site. PRs go to `development`.
- pnpm only. For a lockfile conflict, take the base branch's `pnpm-lock.yaml` and run `pnpm install`; don't edit it by hand.
- Run `bash scripts/check.sh` before pushing a fix.
- `public/js` is the source, plain JavaScript with no build. After adding or moving a module, run `pnpm preloads`.
- Two branches with the same migration number: the later one renumbers. Never edit a migration that is already on `production`.
- Don't make a check pass by weakening a test, a workflow or a `.claude/` file. Say what is wrong instead.
- Leave scope, wording of the legal pages and moderation policy to Wempo.
