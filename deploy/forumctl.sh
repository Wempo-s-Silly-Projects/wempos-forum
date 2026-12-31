#!/usr/bin/env bash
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
# forumctl: run a self-hosted Wempo's Forum. Installed by deploy/install.sh
# as /usr/local/bin/forumctl. `sudo forumctl help` lists the commands.
set -Eeuo pipefail
# Backups, logs and the database stay private to the forum's own user.
umask 027

HOME_DIR="/opt/wempos-forum"
DATA_DIR="/var/lib/wempos-forum"

# Paths in DIR matching GLOB, newest first, one per line.
newest_first() {
  find "$1" -mindepth 1 -maxdepth 1 -name "$2" -printf '%T@ %p\n' 2>/dev/null | sort -rn | cut -d' ' -f2-
}
SERVICE_USER="wempos-forum"
REPO="Wempo-s-Silly-Projects/wempos-forum"
RUN_DIR="$DATA_DIR/run"
NODE="$HOME_DIR/runtime/node/bin/node"
CADDY="$HOME_DIR/runtime/caddy"
APP="$HOME_DIR/current"

say() { printf '\033[1m==>\033[0m %s\n' "$*"; }
die() { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "run forumctl with sudo"
[ -d "$APP" ] || die "the forum isn't installed here (no $APP); run deploy/install.sh"

port() { sed -n 's/^PORT=\([0-9]*\).*/\1/p' "$DATA_DIR/forum.env" 2>/dev/null | tail -1 | grep . || echo 8787; }
systemd() { [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1; }
ctl() { runuser -u "$SERVICE_USER" -- env FORUM_APP="$APP" FORUM_DATA="$DATA_DIR" "$NODE" --no-warnings "$APP/deploy/host/ctl.js" "$@"; }

# ---- background mode, for machines without systemd (containers) ----------------
# A stopped process nobody collected (state Z, common in containers without an
# init) still answers kill -0, so it counts as stopped here.
bg_running() {
  local pid
  [ -f "$RUN_DIR/$1.pid" ] || return 1
  pid="$(cat "$RUN_DIR/$1.pid")"
  kill -0 "$pid" 2>/dev/null && ! grep -q '^State:[[:space:]]*Z' "/proc/$pid/status" 2>/dev/null
}
bg_start() {
  mkdir -p "$RUN_DIR" && chown "$SERVICE_USER:$SERVICE_USER" "$RUN_DIR"
  if ! bg_running forum; then
    runuser -u "$SERVICE_USER" -- env FORUM_APP="$APP" FORUM_DATA="$DATA_DIR" NODE_ENV=production \
      nohup "$NODE" --no-warnings "$APP/deploy/host/start.js" >>"$DATA_DIR/forum.log" 2>&1 &
    echo $! > "$RUN_DIR/forum.pid"
  fi
  if ! bg_running caddy; then
    # Without systemd there is nobody to hand Caddy the low-port capability,
    # so it runs as root here, as the stock Caddy packages did for years.
    XDG_DATA_HOME="/var/lib/wempos-forum-caddy" HOME="/var/lib/wempos-forum-caddy" \
      nohup "$CADDY" run --config "$DATA_DIR/Caddyfile" --adapter caddyfile >>"$DATA_DIR/caddy.log" 2>&1 &
    echo $! > "$RUN_DIR/caddy.pid"
  fi
}
bg_stop() {
  for name in caddy forum; do
    if bg_running "$name"; then
      kill "$(cat "$RUN_DIR/$name.pid")" 2>/dev/null || true
      for _ in $(seq 1 40); do bg_running "$name" || break; sleep 0.5; done
      bg_running "$name" && kill -9 "$(cat "$RUN_DIR/$name.pid")" 2>/dev/null || true
    fi
    rm -f "$RUN_DIR/$name.pid"
  done
}

start() { if systemd; then systemctl start wempos-forum wempos-forum-caddy; else bg_start; fi; }
stop() { if systemd; then systemctl stop wempos-forum-caddy wempos-forum; else bg_stop; fi; }
restart() { stop; start; }

# Healthy = the forum answers /api/version (with the expected commit, when given)
# and serves the home page.
wait_healthy() {
  local want="${1:-}" p body
  p="$(port)"
  for _ in $(seq 1 90); do
    body="$(curl -fsS --max-time 3 "http://127.0.0.1:$p/api/version" 2>/dev/null || true)"
    if [ -n "$body" ] && { [ -z "$want" ] || [[ "$body" == *"\"commit\":\"${want:0:12}"* ]]; }; then
      # DNT: this check is not a visitor, so it stays out of the visit counts.
      if curl -fsS -o /dev/null --max-time 5 -H 'User-Agent: forumctl-health' -H 'DNT: 1' "http://127.0.0.1:$p/"; then
        return 0
      fi
    fi
    sleep 1
  done
  return 1
}

status() {
  local p; p="$(port)"
  if systemd; then systemctl --no-pager --lines=0 status wempos-forum wempos-forum-caddy || true
  else
    for name in forum caddy; do bg_running "$name" && echo "$name: running (pid $(cat "$RUN_DIR/$name.pid"))" || echo "$name: stopped"; done
  fi
  echo "release: $(readlink "$APP")"
  echo "version: $(curl -fsS --max-time 3 "http://127.0.0.1:$p/api/version" 2>/dev/null || echo 'not answering')"
  echo "data:    $DATA_DIR ($(du -sh "$DATA_DIR" 2>/dev/null | cut -f1))"
  local newest; newest="$(newest_first "$DATA_DIR/backups" "*.tar.gz" | head -1 || true)"
  echo "newest backup: ${newest:-none yet}"
}

logs() {
  if systemd; then journalctl -u wempos-forum -u wempos-forum-caddy -n "${1:-200}" --no-pager
  else tail -n "${1:-200}" "$DATA_DIR/forum.log" "$DATA_DIR/caddy.log" 2>/dev/null || true
  fi
}

backup() {
  local out="${1:-}"
  if [ -n "$out" ]; then
    out="$(realpath -m "$out")"
    mkdir -p "$(dirname "$out")"
    local tmp="$DATA_DIR/backups/.export-$$.tar.gz"
    local line; line="$(ctl backup "$tmp")"
    [ -s "$tmp" ] || die "couldn't write the backup"
    mv "$tmp" "$out" && chown root:root "$out" && chmod 600 "$out"
    printf '%s\n' "${line/"$tmp"/"$out"}"
  else
    ctl backup
  fi
  # Keep the 14 newest automatic backups.
  newest_first "$DATA_DIR/backups" "forum-*.tar.gz" | tail -n +15 | xargs -r -d '\n' rm -f
}

# verify works in a private folder outside the data folder, and removes it
# however the check ends (a backup holds the secret keys).
verify() {
  local file="${1:?usage: forumctl verify <backup.tar.gz>}"
  [ -f "$file" ] || die "no file $file"
  local scratch; scratch="$(mktemp -d -p /var/tmp wempos-forum-verify-XXXXXX)"
  # shellcheck disable=SC2064 # expand now: scratch is local, and die exits
  trap "rm -rf '$scratch'" EXIT
  cp "$file" "$scratch/backup.tar.gz" && chown -R "$SERVICE_USER:$SERVICE_USER" "$scratch"
  FORUM_SCRATCH="$scratch" ctl verify "$scratch/backup.tar.gz" || die "that backup didn't pass its checks"
}

restore() {
  local file="${1:?usage: forumctl restore <backup.tar.gz>}"
  [ -f "$file" ] || die "no file $file"
  # Its own folder, so messages can call the backup by its real name.
  local staging="$DATA_DIR/backups/.restore-$$" staged
  staged="$staging/$(basename "$file")"
  # shellcheck disable=SC2064 # expand now: staging is local, and die exits
  trap "rm -rf '$staging'" EXIT
  mkdir "$staging" && cp "$file" "$staged" && chown -R "$SERVICE_USER:$SERVICE_USER" "$staging"
  ctl verify "$staged" || die "that backup didn't pass its checks; nothing was changed"
  local safety; safety="$DATA_DIR/backups/forum-before-restore-$(date -u +%Y%m%dT%H%M%SZ).tar.gz"
  say "taking a safety backup of what's here now"
  ctl backup "$safety" >/dev/null || die "couldn't take a safety backup first; nothing was changed"
  say "stopping the forum"
  stop
  if ! ctl restore "$staged"; then
    say "that restore failed; putting back what was here before"
    ctl restore "$safety" || die "putting the old data back failed too. It's safe in $safety; try: sudo forumctl restore $safety"
    start
    die "restore failed; the old data is back in place"
  fi
  rm -rf "$staging"
  start
  wait_healthy || die "the forum didn't come back after the restore; see: sudo forumctl logs"
  say "restored and running"
}

# The releases to go back to, oldest first, in $HOME_DIR/previous: the
# installer adds the one it replaces, a rollback takes the last one off.
HISTORY="$HOME_DIR/previous"
KEEP_PREVIOUS=2

switch_to() { ln -sfn "$1" "$APP.new" && mv -Tf "$APP.new" "$APP"; }

# Recorded releases that are still here and aren't the running one.
past_releases() {
  local current dir; current="$(readlink -f "$APP")"
  [ -f "$HISTORY" ] || return 0
  while IFS= read -r dir; do
    if [ -n "$dir" ] && [ -d "$dir" ] && [ "$(readlink -f "$dir")" != "$current" ]; then printf '%s\n' "$dir"; fi
  done < "$HISTORY"
}

# Keeps the running release and the ones a rollback can still reach. Goes by
# that list, not by folder dates: failed updates leave newer folders behind.
prune_releases() {
  local keep dir; keep="$(past_releases | tail -n "$KEEP_PREVIOUS")"
  printf '%s\n' "$keep" > "$HISTORY"
  keep="$keep"$'\n'"$(readlink -f "$APP")"
  for dir in "$HOME_DIR"/releases/*/; do
    dir="${dir%/}"
    grep -qxF -- "$dir" <<<"$keep" || rm -rf "$dir"
  done
}

# update: fetch a newer version, keep a backup, switch, and roll back by
# itself if the new version doesn't come up healthy.
update() {
  local ref="development" source=""
  while [ $# -gt 0 ]; do
    case "$1" in
      --ref) ref="${2:?}"; shift 2 ;;
      --source) source="${2:?}"; shift 2 ;;
      *) ref="$1"; shift ;;
    esac
  done
  local old past; old="$(readlink -f "$APP")"; past="$(past_releases)"
  say "backing up before the update"
  local pre; pre="$(ctl backup | sed -n 's/^backup written: \([^ ]*\) .*/\1/p')"
  [ -n "$pre" ] || die "couldn't take the safety backup; update cancelled"
  local work; work="$(mktemp -d)"
  if [ -z "$source" ]; then
    say "downloading $ref"
    curl -fsSL --retry 3 -o "$work/src.tar.gz" "https://codeload.github.com/$REPO/tar.gz/$ref" || die "couldn't download $ref"
    source="$work/src.tar.gz"
    FORUM_REF="$ref"
  fi
  local installer="$work/install.sh"
  if [ -d "$source" ]; then cp "$source/deploy/install.sh" "$installer"
  else tar -xzf "$source" -C "$work" --wildcards '*/deploy/install.sh' && mv "$work"/*/deploy/install.sh "$installer"
  fi
  local args=(--no-start --source "$source")
  [ -z "${FORUM_REF:-}" ] || args=(--no-start --ref "$FORUM_REF")
  say "installing the new version"
  if ! bash "$installer" "${args[@]}"; then rm -rf "$work"; die "the new version didn't install; you're still on the old one"; fi
  rm -rf "$work"
  local new; new="$(readlink -f "$APP")"
  local want; want="$(cat "$new/COMMIT" 2>/dev/null || true)"
  say "restarting on $(basename "$new")"
  restart
  if wait_healthy "$want"; then
    say "updated to $(basename "$new")"
    prune_releases
    return 0
  fi
  say "the new version didn't come up healthy, so rolling back"
  stop
  switch_to "$old"
  # The failed release never counts as one to go back to.
  printf '%s\n' "$past" > "$HISTORY"
  [ "$new" = "$old" ] || rm -rf "$new"
  ctl restore "$pre" >/dev/null
  start
  wait_healthy || die "rollback started but the forum isn't answering; see: sudo forumctl logs"
  die "update failed and was rolled back to $(basename "$old"); your data is as it was before the update"
}

rollback() {
  local past prev; past="$(past_releases)"; prev="$(tail -n 1 <<<"$past")"
  [ -n "$prev" ] || die "no previous release to go back to"
  local newest; newest="$(newest_first "$DATA_DIR/backups" "forum-*.tar.gz" | head -1)"
  stop
  switch_to "$prev"
  sed '$d' <<<"$past" > "$HISTORY"
  if [ "${1:-}" = "--with-data" ] && [ -n "$newest" ]; then ctl restore "$newest"; fi
  start
  wait_healthy || die "rolled back but the forum isn't answering; see: sudo forumctl logs"
  say "back on $(basename "$prev")"
}

# import: replace this forum's data with a Cloudflare D1 export (.sql), for
# moving a live forum here. Backs up first; the old files are kept too.
import_d1() {
  local file="${1:?usage: forumctl import <export.sql>}"
  [ -f "$file" ] || die "no file $file"
  local staged="$DATA_DIR/backups/.import-$$.sql"
  cp "$file" "$staged" && chown "$SERVICE_USER:$SERVICE_USER" "$staged"
  say "taking a safety backup of what's here now"
  ctl backup >/dev/null || { rm -f "$staged"; die "couldn't take a safety backup first; nothing was changed"; }
  say "stopping the forum"
  stop
  if ! ctl import-d1 "$staged"; then rm -f "$staged"; start; die "import failed; the old data is still in place"; fi
  rm -f "$staged"
  start
  wait_healthy || die "the forum didn't come back after the import; see: sudo forumctl logs"
  say "imported and running"
}

# Makes the owner account without a browser, through the same /api/setup the
# setup page uses (so every check still applies). The password comes from
# stdin, or a prompt; it never goes on a command line.
make_owner() {
  local name="${1:?usage: forumctl make-owner USERNAME   (the password is read from stdin or asked for)}"
  local pass pass2
  if [ -t 0 ]; then
    read -rsp "password for $name: " pass; echo
    read -rsp "again: " pass2; echo
    [ "$pass" = "$pass2" ] || die "the two passwords don't match"
  else
    IFS= read -r pass || true
  fi
  [ -n "$pass" ] || die "no password given"
  local domain host
  domain="$(sed -n 's/^DOMAIN=//p' "$DATA_DIR/install.conf" 2>/dev/null | head -1)"
  host="${domain:-127.0.0.1}"
  local address="${domain:-$(hostname -I 2>/dev/null | awk '{print $1}')}"
  local tmp; tmp="$(mktemp -d)"; chmod 700 "$tmp"
  # shellcheck disable=SC2064 # expand now: tmp is local, and die exits
  trap "rm -rf '$tmp'" EXIT
  local web=(curl -sS -k --resolve "$host:443:127.0.0.1" -b "$tmp/jar" -c "$tmp/jar" -H "Origin: https://$host")
  local token
  token="$("${web[@]}" "https://$host/api/session" | "$NODE" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(String(JSON.parse(s).csrfToken||""))}catch{}})')"
  [ -n "$token" ] || die "the forum didn't answer; is it running? try: sudo forumctl status"
  FO_USER="$name" FO_PASS="$pass" FO_KEY="$(ctl setup-key)" "$NODE" -e \
    'process.stdout.write(JSON.stringify({username:process.env.FO_USER,password:process.env.FO_PASS,setupKey:process.env.FO_KEY}))' > "$tmp/body"
  local code
  code="$("${web[@]}" -o "$tmp/reply" -w '%{http_code}' -H "Content-Type: application/json" -H "X-CSRF-Token: $token" --data-binary "@$tmp/body" "https://$host/api/setup")"
  if [ "$code" = 201 ]; then
    say "owner $name made. sign in at https://${address:-localhost}/ (the first post asks for country and birth month once)"
    say "nobody else can join until you fill in who runs the forum and a contact email: moderation desk, site settings"
  else
    die "the forum said no ($code): $("$NODE" -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{process.stdout.write(String(JSON.parse(s).error))}catch{process.stdout.write(s.slice(0,200))}})' < "$tmp/reply")"
  fi
}

case "${1:-help}" in
  start) start; wait_healthy && say "running" ;;
  stop) stop ;;
  restart) restart ;;
  status) status ;;
  logs) logs "${2:-200}" ;;
  wait-healthy) wait_healthy "${2:-}" ;;
  backup) backup "${2:-}" ;;
  verify) verify "${2:-}" ;;
  restore) restore "${2:-}" ;;
  import) import_d1 "${2:-}" ;;
  update) shift; update "$@" ;;
  rollback) rollback "${2:-}" ;;
  counts) ctl counts ;;
  setup-key) ctl setup-key ;;
  make-owner) make_owner "${2:-}" ;;
  version) curl -fsS "http://127.0.0.1:$(port)/api/version"; echo ;;
  help|-h|--help)
    cat <<'EOF'
forumctl: run your Wempo's Forum

  status              is it running, which version, newest backup
  start | stop | restart
  logs [N]            the last N log lines
  backup [FILE]       back up everything (database, settings, secrets);
                      without FILE it goes in /var/lib/wempos-forum/backups
  verify FILE         check a backup without touching anything
  restore FILE        replace this forum's data with a backup (keeps a copy,
                      and this machine's own address and port)
  import FILE.sql     replace this forum's data with a Cloudflare D1 export,
                      to move a live forum here (backs up first)
  update [REF]        install a newer version (default: development branch);
                      backs up first and rolls back by itself if it fails
  rollback [--with-data]  go back to the release before this one (up to two
                      back); keeps your data unless you say --with-data
  counts              how many tables, rows, users and posts
  setup-key           the one-time key for making the owner account
  make-owner NAME     make the owner account here, no browser needed
                      (asks for the password, or reads it from stdin)
  version             what the running forum reports
EOF
    ;;
  *) die "unknown command $1; try: forumctl help" ;;
esac
