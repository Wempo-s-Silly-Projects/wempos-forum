#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 ItsWempo
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# Weekly backup + restore drill, run by launchd (com.wempos-forum.drill.plist)
# on Wempo's Mac. Takes a sealed backup of production, drills it, and keeps
# the newest 8 backups. Exit code != 0 means the drill failed: macOS shows it
# in the log at ~/wempos-forum-backups/weekly.log.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
log="$HOME/wempos-forum-backups/weekly.log"
mkdir -p "$(dirname "$log")"
{
  echo "== $(date -u +%FT%TZ) weekly backup + drill"
  pnpm handover:backup
  # The drill opens the backup with Wempo's own age key.
  pnpm handover:drill --identity "$HOME/.wempos-forum/owner.key"
  ls -t "$HOME"/wempos-forum-backups/wempos-forum-production-*.tar.age 2>/dev/null | tail -n +9 | xargs -r rm -f
} >> "$log" 2>&1
