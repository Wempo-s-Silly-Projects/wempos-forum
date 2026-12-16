#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# Prints the forum's must-keep rules. .claude/settings.json runs it on
# PreCompact (the text steers the compaction summary) and on SessionStart
# with the "compact" matcher (the text is put back into the fresh context).
# The Wempo-wide rules (no Workers Paid, release needs Wempo's OK, pnpm only,
# no innerHTML) come from claude-setup's hooks/hard-rules.sh.
cat <<'RULES'
Wempo's Forum rules to keep after compaction:
- main = beta (merge without asking); release = production (Wempo's OK in his own words). main's wrangler.toml is BETA config: never fast-forward release to main wholesale.
- Deploy only with `pnpm run deploy`. Remote D1 migrations only under the wempos-forum-ritual skill (NAME-PRESENCE).
- Visibility law on every post/user/chat query; textContent, never innerHTML; every string in en.json + all locales; AGPL header on new .js/.mjs/.css.
- public/js/vendor/** is never edited. Free-software browsers only. Check origin/main for owner web edits before pushing.
RULES
exit 0
