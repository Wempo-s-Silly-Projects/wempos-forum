#!/usr/bin/env bash
# shellcheck disable=SC2016 # the node -e snippets are JavaScript template literals, meant literally
# Copyright 2026 ItsWempo
#
# This file is part of Wempo's Forum.
#
# Wempo's Forum is free software: you can redistribute it and/or modify it
# under the terms of the GNU Affero General Public License as published by
# the Free Software Foundation, either version 3 of the License, or
# (at your option) any later version.
#
# This program is distributed in the hope that it will be useful, but
# WITHOUT ANY WARRANTY; without even the implied warranty of
# MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
# GNU Affero General Public License for more details.
#
# You should have received a copy of the
# GNU Affero General Public License along with this program.  If not,
# see <https://www.gnu.org/licenses/>.
# SPDX-License-Identifier: AGPL-3.0-or-later
# SPDX-FileCopyrightText: 2026 ItsWempo
#
# forumctl inside the container image: the entrypoint (`serve`) and the owner
# commands. The real work is in deploy/host/ctl.ts, the same code the
# installer's forumctl runs. From the deploy/ folder on the host:
#   docker compose exec forum forumctl help
set -Eeuo pipefail

APP="${FORUM_APP:-/app}"
DATA="${FORUM_DATA:-/var/lib/wempos-forum}"
PORT="${PORT:-8787}"
# Where a restore looks for a running forum: this container, and the forum
# service on the compose network (for `docker compose run`).
FORUM_PEERS="${FORUM_PEERS:-127.0.0.1 forum}"

say() { printf '==> %s\n' "$*" >&2; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }
ctl() { node --no-warnings "$APP/deploy/host/ctl.ts" "$@"; }

newest_first() {
  find "$1" -mindepth 1 -maxdepth 1 -name "$2" -printf '%T@ %p\n' 2>/dev/null | sort -rn | cut -d' ' -f2-
}

# Exit 0 when http://HOST:PORT/api/version answers within 3 seconds.
answers() {
  node -e 'fetch(`http://${process.argv[1]}:${process.argv[2]}/api/version`, { signal: AbortSignal.timeout(3000) })
    .then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))' "$1" "$PORT" 2>/dev/null
}

forum_running() {
  local peer
  for peer in $FORUM_PEERS; do answers "$peer" && return 0; done
  return 1
}

# First start fills the gaps and never overwrites: settings file, secrets,
# then the database migrations.
first_start() {
  mkdir -p "$DATA/backups"
  if [ ! -f "$DATA/forum.env" ]; then
    cat > "$DATA/forum.env" <<EOF
# Wempo's Forum settings, made on first start. A setting in deploy/.env
# wins over this file. After a change: docker compose restart forum
# The address people type to reach your forum. Empty = whatever they typed.
SITE_ORIGIN=${SITE_ORIGIN:-}
# CAPTCHA for new visitors: anubis or off
CAPTCHA=${CAPTCHA:-anubis}
# Flood limits for one visitor address (0 = off). Remove the # to change one.
#FLOOD_PER_MINUTE=300
#FLOOD_BURST=300
#FLOOD_CONCURRENT=50
EOF
  fi
  ctl init-secrets >&2
  ctl migrate >&2
}

# A file argument or "-" for stdin, copied into the data folder so the forum
# user can read it. Prints the staged path.
stage() {
  local from="$1" to
  to="$DATA/backups/.staged-$$-$RANDOM.tar.gz"
  if [ "$from" = "-" ]; then cat > "$to"
  else [ -f "$from" ] || die "no file $from"; cp "$from" "$to"
  fi
  chmod 600 "$to"
  printf '%s\n' "$to"
}

backup() {
  local out="${1:-}"
  if [ "$out" = "-" ]; then
    local tmp="$DATA/backups/.export-$$.tar.gz"
    ctl backup "$tmp" >&2 && cat "$tmp"
    rm -f "$tmp"
    return
  fi
  ctl backup ${out:+"$out"}
  # Keep the 14 newest automatic backups.
  newest_first "$DATA/backups" "forum-*.tar.gz" | tail -n +15 | xargs -r -d '\n' rm -f
}

verify() {
  local staged; staged="$(stage "${1:?usage: forumctl verify <backup.tar.gz | ->}")"
  local status=0
  ctl verify "$staged" || status=$?
  rm -f "$staged"
  return "$status"
}

# Same order as the installer's forumctl: check the backup, keep a safety
# copy of what's here, swap, and put the old data back if the swap fails.
restore() {
  local file="${1:?usage: forumctl restore <backup.tar.gz | ->}"
  if forum_running; then
    die "the forum is running; stop it first: docker compose stop forum, then docker compose run --rm -T forum restore - < your-backup.tar.gz, then docker compose start forum"
  fi
  local staged; staged="$(stage "$file")"
  ctl verify "$staged" || { rm -f "$staged"; die "that backup didn't pass its checks; nothing was changed"; }
  local safety=""
  if [ -f "$DATA/forum.sqlite" ]; then
    safety="$DATA/backups/forum-before-restore-$(date -u +%Y%m%dT%H%M%SZ).tar.gz"
    say "taking a safety backup of what's here now"
    ctl backup "$safety" >/dev/null || { rm -f "$staged"; die "couldn't take a safety backup first; nothing was changed"; }
  else
    say "no forum data here yet, so there's nothing to keep a safety copy of"
  fi
  if ! ctl restore "$staged"; then
    rm -f "$staged"
    [ -n "$safety" ] || die "restore failed"
    say "that restore failed; putting back what was here before"
    ctl restore "$safety" || die "putting the old data back failed too. It's safe in $safety"
    die "restore failed; the old data is back in place"
  fi
  rm -f "$staged"
  say "restored. Start the forum again: docker compose start forum"
}

wait_healthy() {
  local want="${1:-}" body
  for _ in $(seq 1 90); do
    body="$(node -e 'fetch(`http://127.0.0.1:${process.argv[1]}/api/version`, { signal: AbortSignal.timeout(3000) })
      .then((r) => r.ok ? r.text() : "").then((t) => process.stdout.write(t), () => {})' "$PORT" 2>/dev/null || true)"
    if [ -n "$body" ] && { [ -z "$want" ] || [[ "$body" == *"\"commit\":\"${want:0:12}"* ]]; }; then return 0; fi
    sleep 1
  done
  return 1
}

case "${1:-serve}" in
  serve)
    first_start
    exec node --no-warnings "$APP/deploy/host/start.ts"
    ;;
  health) answers 127.0.0.1 ;;
  wait-healthy) wait_healthy "${2:-}" ;;
  backup) backup "${2:-}" ;;
  verify) verify "${2:-}" ;;
  restore) restore "${2:-}" ;;
  counts) ctl counts ;;
  migrate) ctl migrate ;;
  setup-key) ctl setup-key ;;
  init-secrets) ctl init-secrets ;;
  version) node -e 'fetch(`http://127.0.0.1:${process.argv[1]}/api/version`).then((r) => r.text()).then((t) => console.log(t))' "$PORT" ;;
  help|-h|--help)
    cat <<'EOF'
forumctl (container): run these from the deploy/ folder as
  docker compose exec forum forumctl <command>

  backup [FILE|-]     back up everything (database, settings, secrets) into
                      /var/lib/wempos-forum/backups, or to stdout with "-":
                      docker compose exec -T forum forumctl backup - > forum.tar.gz
  verify FILE|-       check a backup without touching anything
  restore FILE|-      replace the data with a backup (keeps a safety copy).
                      The forum must be stopped:
                      docker compose stop forum
                      docker compose run --rm -T forum restore - < forum.tar.gz
                      docker compose start forum
  counts              how many tables, rows, users and posts
  setup-key           the one-time key for making the owner account
  migrate             apply new database migrations (start does this too)
  version             what the running forum reports
  wait-healthy [SHA]  wait until the forum answers (with that commit)
EOF
    ;;
  *) die "unknown command $1; try: forumctl help" ;;
esac
