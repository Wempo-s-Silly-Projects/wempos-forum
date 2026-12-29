#!/usr/bin/env bash
# Syncs every repo listed in repo-list.txt into repos/.
# First run: full git clone --recursive (no shallow).
# Later runs: git pull --ff-only + submodule update on each (auto-pull).
# Idempotent; safe to rerun any time.
set -u
cd "$(dirname "$0")" || exit
LIST="repo-list.txt"
REPOS="repos"
LOGS="logs"
mkdir -p "$REPOS" "$LOGS"

run_one() {
  slug="$1"
  dir="repos/$slug"
  log="logs/$(basename "$slug").log"
  if [ -d "$dir/.git" ]; then
    if ! git -C "$dir" pull --ff-only --quiet >>"$log" 2>&1; then
      echo "PULL-FAIL $slug" >>logs/failures.log
      return
    fi
    git -C "$dir" submodule update --init --recursive --quiet >>"$log" 2>&1
  else
    if ! git clone --recursive --quiet "https://github.com/$slug.git" "$dir" >>"$log" 2>&1; then
      echo "CLONE-FAIL $slug" >>logs/failures.log
      rm -rf "$dir"
    fi
  fi
}
export -f run_one

: >logs/failures.log
xargs -P 8 -I{} bash -c 'run_one "$@"' _ {} <"$LIST"
echo "synced: $(find "$REPOS" -mindepth 1 -maxdepth 1 -type d | wc -l | tr -d ' ') repos, $(wc -l <logs/failures.log | tr -d ' ') failures (see logs/failures.log)"
