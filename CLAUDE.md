# Claude Code instructions

The rules for every AI coding agent working in this repository live in
[AGENTS.md](AGENTS.md); the repository layout, conventions and how to test
are in [AGENTS-ONBOARDING.md](AGENTS-ONBOARDING.md). Read the onboarding page
when you need the layout or test helpers; it isn't loaded every session.

@AGENTS.md

Project skills, commands and guard rules for Claude Code are in `.claude/`
(`.claude/skills/`, `.claude/commands/`, `.claude/hookify.*.local.md`).
The onboarding conventions load on their own as path-scoped rules in
`.claude/rules/` when you touch `public/js`, `api/`, `tests/` or `migrations/`.
`.claude/hooks/forum-rules.sh` puts the forum's hard rules back after a
compaction.
