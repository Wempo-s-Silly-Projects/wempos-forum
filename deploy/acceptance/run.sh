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
# The independence acceptance test from docs/off-cloudflare.md, as one
# script. On a clean Debian 13 or Ubuntu machine, as root, from a checkout:
#
#   sudo bash deploy/acceptance/run.sh [--source PATH]
#
# It installs the forum with deploy/install.sh, then proves, with made-up
# data made fresh on every run: sign-in and a session that survives a
# restart, a post read back, an image attachment fetched byte for byte,
# search, timed jobs and notifications, a restart of every service, a backup
# restored into an EMPTY data folder (foreign keys, integrity, row counts and
# per-table checksums), an update with data intact, and zero Cloudflare calls.
# Any miss stops the run with a non-zero exit. It ends with a timed table.
#
# It changes the machine (installs the forum, edits /etc/hosts, adds firewall
# rules), so run it on a throwaway machine or container, never on a real
# server. Passwords and the setup key are made up per run and never printed.
set -Eeuo pipefail

SRC="$PWD"
while [ $# -gt 0 ]; do
  case "$1" in
    --source) SRC="${2:?--source needs a path}"; shift 2 ;;
    -h|--help) sed -n '22,37p' "$0"; exit 0 ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done
SRC="$(cd "$SRC" && pwd)"

DATA="/var/lib/wempos-forum"
APP_HOME="/opt/wempos-forum"
NODE="$APP_HOME/runtime/node/bin/node"
CA="/var/lib/wempos-forum-caddy/pki/authorities/local/root.crt"
BASE="https://localhost"
SERVICE_USER="wempos-forum"
# Not a browser name, so the CAPTCHA lets these API calls through, the way it
# lets any script or app through.
UA="wempos-forum-acceptance/1"
W="$(mktemp -d /tmp/forum-acceptance-XXXXXX)"
chmod 700 "$W"

# ---- Cloudflare, by name and by address ----------------------------------------
# Names point at 0.0.0.0 in /etc/hosts before anything is installed. The
# forum's own Cloudflare-hosted sites are in the list too: a self-hosted forum
# must not call home to wempos-forum.com.
SINKHOLED_NAMES=(
  cloudflare.com www.cloudflare.com api.cloudflare.com dash.cloudflare.com
  workers.cloudflare.com speed.cloudflare.com radar.cloudflare.com
  challenges.cloudflare.com cdnjs.cloudflare.com
  cloudflare-dns.com mozilla.cloudflare-dns.com security.cloudflare-dns.com
  family.cloudflare-dns.com one.one.one.one
  workers.dev wempos-forum.workers.dev
  r2.cloudflarestorage.com r2.dev imagedelivery.net videodelivery.net
  cloudflareinsights.com static.cloudflareinsights.com cloudflareclient.com
  wempos-forum.com www.wempos-forum.com beta.wempos-forum.com
  admin.wempos-forum.com accounts.wempos-forum.com chat.wempos-forum.com
)
# Cloudflare's published ranges (cloudflare.com/ips-v4 and /ips-v6, read
# 2026-12-26; not fetched at run time, since that would be a Cloudflare call)
# plus the 1.1.1.1 / 1.0.0.1 resolver networks (AS13335).
CF_V4=(
  173.245.48.0/20 103.21.244.0/22 103.22.200.0/22 103.31.4.0/22 141.101.64.0/18
  108.162.192.0/18 190.93.240.0/20 188.114.96.0/20 197.234.240.0/22 198.41.128.0/17
  162.158.0.0/15 104.16.0.0/13 104.24.0.0/14 172.64.0.0/13 131.0.72.0/22
  1.1.1.0/24 1.0.0.0/24
)
CF_V6=(
  2400:cb00::/32 2606:4700::/32 2803:f800::/32 2405:b500::/32 2405:8100::/32
  2a06:98c0::/29 2c0f:f248::/32
)

# ---- output and the timed table --------------------------------------------------
STEP=""
STEP_T0=0
RESULTS=()
now() { date +%s.%N; }
say() { printf '\033[1m==>\033[0m %s\n' "$*"; }
die() { printf '\033[31mFAIL\033[0m [%s] %s\n' "$STEP" "$*" >&2; exit 1; }
summary() {
  local code=$?
  if [ -n "$STEP" ]; then RESULTS+=("FAIL|$STEP|$(elapsed)"); fi
  printf '\n%-6s  %-52s  %8s\n' "result" "check" "seconds"
  printf '%-6s  %-52s  %8s\n' "------" "----------------------------------------------------" "--------"
  local row
  for row in "${RESULTS[@]}"; do
    IFS='|' read -r r name secs <<<"$row"
    printf '%-6s  %-52s  %8s\n' "$r" "$name" "$secs"
  done
  if [ "$code" = 0 ]; then printf '\nacceptance test PASSED\n'; else printf '\nacceptance test FAILED (exit %s); forum logs: %s/forum.log\n' "$code" "$DATA"; fi
  rm -rf "$W"
}
trap summary EXIT
trap 'die "command failed at line $LINENO"' ERR
elapsed() { awk -v a="$STEP_T0" -v b="$(now)" 'BEGIN { printf "%.1f", b - a }'; }
step() {
  STEP="$1"; STEP_T0="$(now)"
  say "$1"
  "$2"
  RESULTS+=("PASS|$1|$(elapsed)")
  STEP=""
}

# ---- HTTP as a named actor (cookie jar + CSRF token per actor) --------------------
CODE=""
BODY=""
req() {
  local actor="$1" method="$2" path="$3" data="${4-}"
  local args=(-sS --max-time 60 --cacert "$CA" -A "$UA" -b "$W/$actor.jar" -c "$W/$actor.jar"
    -H "Origin: $BASE" -H "Accept: application/json" -o "$W/body" -w '%{http_code}' -X "$method")
  if [ -s "$W/$actor.csrf" ]; then args+=(-H "X-CSRF-Token: $(cat "$W/$actor.csrf")"); fi
  # JSON goes in on stdin, so no password ever shows up in the process list.
  if [ -n "$data" ]; then args+=(-H "Content-Type: application/json" --data-binary @-); fi
  CODE="$(printf '%s' "$data" | curl "${args[@]}" "$BASE$path")" || CODE="000"
  BODY="$(cat "$W/body" 2>/dev/null || true)"
}
expect() { [ "$CODE" = "$1" ] || die "$2: HTTP $CODE ${BODY:0:300}"; }
keep_csrf() {
  local token; token="$(jq -r '.csrfToken // empty' <<<"$BODY")"
  [ -n "$token" ] || die "no csrfToken for $1"
  printf '%s' "$token" > "$W/$1.csrf"
}
whoami_is() {
  req "$1" GET /api/session
  expect 200 "session check for $1"
  [ "$(jq -r '.user.username // empty' <<<"$BODY")" = "$2" ] || die "$1 is not signed in as $2: ${BODY:0:200}"
}
new_actor() { rm -f "$W/$1.jar" "$W/$1.csrf"; req "$1" GET /api/session; expect 200 "guest session for $1"; keep_csrf "$1"; }

# ---- database helpers ---------------------------------------------------------------
# Row count + content checksum of every table in both databases.
fingerprint() {
  "$NODE" --no-warnings "$W/fingerprint.mjs" "$1/forum.sqlite" "$1/search.sqlite"
}
write_fingerprint_tool() {
  cat > "$W/fingerprint.mjs" <<'JS'
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
const out = {};
for (const file of process.argv.slice(2)) {
  const db = new DatabaseSync(file, { readOnly: true });
  const tables = db.prepare("SELECT name, sql FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
    .filter((t) => !/^CREATE VIRTUAL TABLE/i.test(t.sql || ""));
  for (const { name } of tables) {
    const q = '"' + name.replaceAll('"', '""') + '"';
    const cols = db.prepare(`PRAGMA table_info(${q})`).all().map((c) => '"' + c.name.replaceAll('"', '""') + '"');
    const hash = createHash("sha256");
    let rows = 0;
    for (const row of db.prepare(`SELECT * FROM ${q} ORDER BY ${cols.join(", ")}`).iterate()) {
      rows += 1;
      hash.update(JSON.stringify(row, (_k, v) => (v instanceof Uint8Array ? Buffer.from(v).toString("base64") : typeof v === "bigint" ? String(v) : v)) + "\n");
    }
    out[file.split("/").pop() + ":" + name] = { rows, sha256: hash.digest("hex") };
  }
  db.close();
}
process.stdout.write(JSON.stringify(out) + "\n");
JS
}
sql() { sqlite3 -batch -noheader "file:$1?mode=ro" "$2"; }
counts() { forumctl counts; }

# ---- egress meters --------------------------------------------------------------------
# WF_CF counts packets from ANY process to Cloudflare's ranges. The installer
# legitimately downloads Node, pnpm packages, Caddy and Go from hosts that may
# sit behind Cloudflare, so install and update windows are left out of the sum.
# WF_FORUM covers everything the forum's own user does (the server, timed
# jobs, backups): Cloudflare addresses and sinkholed names are refused and
# counted, and must stay at zero for the whole run.
CF_OUTSIDE_INSTALLS=0
CF_MARK=0
cf_packets() {
  local v4 v6
  v4="$(iptables -L WF_CF -vnx | awk 'NR > 2 { s += $1 } END { print s + 0 }')"
  v6="$(ip6tables -L WF_CF -vnx 2>/dev/null | awk 'NR > 2 { s += $1 } END { print s + 0 }')"
  echo $((v4 + ${v6:-0}))
}
meter_pause() { CF_OUTSIDE_INSTALLS=$((CF_OUTSIDE_INSTALLS + $(cf_packets) - CF_MARK)); }
meter_resume() { CF_MARK="$(cf_packets)"; }
HAVE_V6=0
install_global_meter() {
  iptables -N WF_CF
  local cidr
  for cidr in "${CF_V4[@]}"; do iptables -A WF_CF -d "$cidr" -j RETURN; done
  iptables -I OUTPUT 1 -j WF_CF
  if ip6tables -N WF_CF 2>/dev/null; then
    HAVE_V6=1
    for cidr in "${CF_V6[@]}"; do ip6tables -A WF_CF -d "$cidr" -j RETURN; done
    ip6tables -I OUTPUT 1 -j WF_CF
  fi
}
install_forum_meter() {
  local cidr
  iptables -N WF_FORUM
  # A sinkholed name resolves to 0.0.0.0, which Linux connects as 127.0.0.1.
  iptables -A WF_FORUM -d 127.0.0.0/8 -p tcp -m multiport --dports 80,443 --syn -j REJECT --reject-with tcp-reset
  iptables -A WF_FORUM -d 127.0.0.0/8 -j RETURN
  for cidr in "${CF_V4[@]}"; do iptables -A WF_FORUM -d "$cidr" -j REJECT; done
  iptables -A WF_FORUM -j RETURN
  iptables -I OUTPUT 1 -m owner --uid-owner "$SERVICE_USER" -j WF_FORUM
  if [ "$HAVE_V6" = 1 ]; then
    ip6tables -N WF_FORUM
    ip6tables -A WF_FORUM -d ::1/128 -p tcp -m multiport --dports 80,443 --syn -j REJECT --reject-with tcp-reset
    ip6tables -A WF_FORUM -d ::1/128 -j RETURN
    for cidr in "${CF_V6[@]}"; do ip6tables -A WF_FORUM -d "$cidr" -j REJECT; done
    ip6tables -A WF_FORUM -j RETURN
    ip6tables -I OUTPUT 1 -m owner --uid-owner "$SERVICE_USER" -j WF_FORUM
  fi
}
# Packets the forum user sent that were refused: sinkholed names + Cloudflare.
forum_refused() {
  local v4 v6=0
  v4="$(iptables -L WF_FORUM -vnx | awk '$3 == "REJECT" { s += $1 } END { print s + 0 }')"
  if [ "$HAVE_V6" = 1 ]; then v6="$(ip6tables -L WF_FORUM -vnx | awk '$3 == "REJECT" { s += $1 } END { print s + 0 }')"; fi
  echo $((v4 + v6))
}
forum_other_egress() {
  iptables -L WF_FORUM -vnx | awk 'NR > 2 && $3 == "RETURN" && $9 == "0.0.0.0/0" { s += $1 } END { print s + 0 }'
}

# ---- made-up people and content ----------------------------------------------------------
RUN="$(openssl rand -hex 3 2>/dev/null || date +%s | tail -c 7)"
OWNER="owner_$RUN"
MEMBER="member_$RUN"
OWNER_PW=""
MEMBER_PW=""
WORD="zephyrquill$RUN"
POST_ID=""
IMAGE_POST_ID=""
ATTACHMENT_ID=""
IMAGE_SHA=""

# ================================ the steps ================================================
preflight() {
  [ "$(id -u)" = 0 ] || die "run as root (sudo bash deploy/acceptance/run.sh)"
  [ -f "$SRC/deploy/install.sh" ] && [ -f "$SRC/worker.js" ] || die "$SRC is not a forum checkout"
  [ ! -e "$DATA" ] || die "$DATA already exists: this test needs a clean machine"
  command -v apt-get >/dev/null 2>&1 || die "this test runs on Debian or Ubuntu"
  export DEBIAN_FRONTEND=noninteractive
  apt-get update -qq
  apt-get install -y -qq curl ca-certificates jq sqlite3 iptables openssl procps >/dev/null
  OWNER_PW="acc-$(openssl rand -base64 18 | tr -d '/+=')!9a"
  MEMBER_PW="acc-$(openssl rand -base64 18 | tr -d '/+=')!9b"
  local name
  {
    echo "# forum acceptance test: Cloudflare names sinkholed"
    for name in "${SINKHOLED_NAMES[@]}"; do echo "0.0.0.0 $name"; echo ":: $name"; done
  } >> /etc/hosts
  grep -qE '^(0\.0\.0\.0|::) ' <<<"$(getent hosts api.cloudflare.com)" || die "/etc/hosts sinkhole is not used for lookups"
  install_global_meter
  write_fingerprint_tool
}

install_forum() {
  bash "$SRC/deploy/install.sh" --source "$SRC" > "$W/install.log" 2>&1 || { tail -40 "$W/install.log" >&2; die "install.sh failed"; }
  command -v forumctl >/dev/null || die "forumctl is not on PATH after install"
  forumctl wait-healthy || die "forum not healthy after install"
  [ -f "$CA" ] || die "no Caddy root certificate at $CA"
  curl -fsS --cacert "$CA" -A "$UA" "$BASE/api/version" >/dev/null || die "Caddy does not serve the forum over HTTPS"
  install_forum_meter
  # Prove the forum meter sees and refuses a Cloudflare address and a
  # sinkholed name (refused on this machine; nothing leaves it), then zero it.
  runuser -u "$SERVICE_USER" -- curl -sS --max-time 5 -o /dev/null https://104.16.0.1/ 2>/dev/null || true
  runuser -u "$SERVICE_USER" -- curl -sS --max-time 5 -o /dev/null https://api.cloudflare.com/ 2>/dev/null || true
  [ "$(forum_refused)" -ge 2 ] || die "the egress meter did not catch the test connections ($(forum_refused))"
  iptables -Z WF_FORUM
  if [ "$HAVE_V6" = 1 ]; then ip6tables -Z WF_FORUM; fi
  meter_resume
}

accounts() {
  local key
  key="$(forumctl setup-key)"
  [ -n "$key" ] || die "forumctl setup-key printed nothing"
  new_actor owner
  req owner POST /api/setup "$(jq -cn --arg u "$OWNER" --arg p "$OWNER_PW" --arg k "$key" '{username: $u, password: $p, setupKey: $k, ownerName: "Kermit", ownerContact: "hello@frog-pond.example"}')"
  key=""
  expect 201 "owner setup"
  keep_csrf owner
  whoami_is owner "$OWNER"
  [ "$(jq -r '.user.role' <<<"$BODY")" = owner ] || die "setup did not make an owner"
  # Posting needs a country and age group on file; /setup asks for neither.
  req owner POST /api/me/facts '{"country":"CA","age":{"birthYear":1990,"birthMonth":3}}'
  [ "${CODE:0:1}" = 2 ] || die "owner facts: HTTP $CODE ${BODY:0:300}"

  new_actor member
  req member POST /api/auth/register "$(jq -cn --arg u "$MEMBER" --arg p "$MEMBER_PW" \
    '{username: $u, password: $p, consent: {agree: true, country: "CA"}, age: {birthYear: 1994, birthMonth: 7}}')"
  expect 201 "member registration"
  keep_csrf member
  whoami_is member "$MEMBER"
  # A separate, fresh sign-in with the password.
  new_actor member2
  req member2 POST /api/auth/login "$(jq -cn --arg u "$MEMBER" --arg p "$MEMBER_PW" '{username: $u, password: $p}')"
  expect 200 "member sign-in"
  keep_csrf member2
  whoami_is member2 "$MEMBER"
  req member2 POST /api/auth/login "$(jq -cn --arg u "$MEMBER" '{username: $u, password: "not-the-password-1!"}')"
  [ "$CODE" = 401 ] || [ "$CODE" = 403 ] || die "a wrong password was not refused (HTTP $CODE)"
}

session_survives_restart() {
  forumctl restart >/dev/null
  forumctl wait-healthy || die "forum not healthy after restart"
  whoami_is owner "$OWNER"
  whoami_is member "$MEMBER"
  whoami_is member2 "$MEMBER"
}

post_roundtrip() {
  req member POST /api/posts "$(jq -cn --arg w "$WORD" '{body: ("hello from the acceptance test! the magic word is " + $w + " :3")}')"
  expect 201 "member post"
  POST_ID="$(jq -r '.id' <<<"$BODY")"
  [[ "$POST_ID" =~ ^[0-9]+$ ]] || die "no post id: ${BODY:0:200}"
  new_actor reader
  req reader GET "/api/posts/$POST_ID"
  expect 200 "read the post back as a visitor"
  jq -e --arg w "$WORD" '(.body // "") | contains($w)' <<<"$BODY" >/dev/null || die "post body did not come back: ${BODY:0:300}"
}

make_png() {
  "$NODE" --input-type=module -e '
    import { deflateSync, crc32 } from "node:zlib";
    const [w, h] = [96, 64];
    const chunk = (type, data) => { const out = Buffer.alloc(data.length + 12); out.writeUInt32BE(data.length, 0); out.write(type, 4, "ascii"); data.copy(out, 8); out.writeUInt32BE(crc32(out.subarray(4, data.length + 8)), data.length + 8); return out; };
    const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
    const seed = parseInt(process.argv[1], 16) % 255;
    const rows = Buffer.alloc((w * 3 + 1) * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) rows.set([(x * 255 / w) | 0, (y * 255 / h) | 0, seed], y * (w * 3 + 1) + 1 + x * 3);
    process.stdout.write(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]));
  ' "$RUN" > "$1"
}

fetch_attachment_sha() {
  curl -fsS --max-time 30 --cacert "$CA" -A "$UA" "$BASE/api/attachments/$ATTACHMENT_ID" -o "$W/fetched.png" || die "fetching attachment $ATTACHMENT_ID failed"
  sha256sum "$W/fetched.png" | cut -d' ' -f1
}

attachment_roundtrip() {
  make_png "$W/upload.png"
  IMAGE_SHA="$(sha256sum "$W/upload.png" | cut -d' ' -f1)"
  CODE="$(curl -sS --max-time 60 --cacert "$CA" -A "$UA" -b "$W/owner.jar" -c "$W/owner.jar" -H "Origin: $BASE" \
    -H "X-CSRF-Token: $(cat "$W/owner.csrf")" -H "Accept: application/json" -o "$W/body" -w '%{http_code}' \
    --form-string "body=a picture from the acceptance test ($RUN)" -F "images=@$W/upload.png;type=image/png" \
    "$BASE/api/posts")" || CODE=000
  BODY="$(cat "$W/body")"
  expect 201 "owner post with an image"
  IMAGE_POST_ID="$(jq -r '.id' <<<"$BODY")"
  for _ in $(seq 1 20); do
    req reader GET "/api/posts/$IMAGE_POST_ID"
    if [ "$CODE" = 200 ]; then
      ATTACHMENT_ID="$(jq -r '[.attachments[]? | (.id // empty)][0] // empty' <<<"$BODY")"
      [ -z "$ATTACHMENT_ID" ] || break
    fi
    sleep 1
  done
  [ -n "$ATTACHMENT_ID" ] || die "the image post has no attachment: HTTP $CODE ${BODY:0:300}"
  local got
  got="$(fetch_attachment_sha)"
  [ "$got" = "$IMAGE_SHA" ] || die "attachment bytes differ: sent $IMAGE_SHA, got $got"
}

search_finds_post() {
  for _ in $(seq 1 30); do
    req reader GET "/api/search?q=$WORD"
    if [ "$CODE" = 200 ] && jq -e --argjson id "$POST_ID" '[.posts[]?.id] | map(tostring) | index($id | tostring)' <<<"$BODY" >/dev/null; then return 0; fi
    sleep 1
  done
  die "search for $WORD did not find post $POST_ID: HTTP $CODE ${BODY:0:300}"
}

jobs_and_notifications() {
  # Notifications: the owner replies to the member's post.
  req owner POST "/api/posts/$POST_ID/replies" "$(jq -cn --arg m "$MEMBER" '{body: ("welcome aboard @" + $m + "! glad you made it")}')"
  expect 201 "owner reply"
  local reply_id found=0
  reply_id="$(jq -r '.id // empty' <<<"$BODY")"
  [[ "$reply_id" =~ ^[0-9]+$ ]] || die "no reply id: ${BODY:0:200}"
  for _ in $(seq 1 20); do
    req member GET /api/me/notifications
    if [ "$CODE" = 200 ] && jq -e --argjson p "$POST_ID" --argjson r "$reply_id" '[.notifications[]? | select(.targetPostId == $p and .replyId == $r and .read == false)] | length == 1' <<<"$BODY" >/dev/null; then found=1; break; fi
    sleep 1
  done
  [ "$found" = 1 ] || die "the member got no notification from the owner's reply: HTTP $CODE ${BODY:0:400}"
  # Timed jobs: the every-minute job records a health check, but on a calm
  # forum only once the stored one is five minutes old. Make it old, then wait
  # for a newer one.
  local db="$DATA/forum.sqlite" before="2000-01-01T00:00:00.000Z" after
  runuser -u "$SERVICE_USER" -- sqlite3 -batch -cmd '.timeout 5000' "$db" \
    "UPDATE automatic_maintenance_state SET last_checked_at = '$before'"
  for _ in $(seq 1 80); do
    after="$(sql "$db" "SELECT COALESCE(MAX(last_checked_at), '') FROM automatic_maintenance_state")"
    if [ -n "$after" ] && [ "$after" != "$before" ]; then break; fi
    sleep 1
  done
  [ -n "$after" ] && [ "$after" != "$before" ] || die "the every-minute job did not run within 80 s"
  [ "$(sql "$db" "SELECT active = 0 AND failure_streak = 0 FROM automatic_maintenance_state WHERE id = 1")" = 1 ] \
    || die "the every-minute health check did not record a healthy forum"
}

state_snapshot() {
  sql "$DATA/forum.sqlite" "SELECT (SELECT COUNT(*) FROM users), (SELECT COUNT(*) FROM posts), (SELECT COUNT(*) FROM attachments), (SELECT COUNT(*) FROM notifications), (SELECT COUNT(*) FROM sessions WHERE user_id IS NOT NULL)"
}

restart_everything() {
  local before after
  before="$(state_snapshot)"
  forumctl stop
  ! curl -fsS --max-time 3 http://127.0.0.1:8787/api/version >/dev/null 2>&1 || die "the forum still answers after stop"
  forumctl start >/dev/null
  forumctl wait-healthy || die "forum not healthy after a full restart"
  after="$(state_snapshot)"
  [ "$before" = "$after" ] || die "state changed across a restart: $before -> $after"
  whoami_is owner "$OWNER"
  whoami_is member "$MEMBER"
  req reader GET "/api/posts/$POST_ID"
  expect 200 "post after restart"
  [ "$(fetch_attachment_sha)" = "$IMAGE_SHA" ] || die "attachment changed across a restart"
}

backup_and_restore() {
  forumctl stop
  forumctl backup "$W/acceptance-backup.tar.gz" >/dev/null
  forumctl verify "$W/acceptance-backup.tar.gz" >/dev/null || die "the fresh backup did not verify"
  # Checking a damaged backup says no and leaves the data folder alone.
  local listing; listing="$(find "$DATA" | sort)"
  head -c 5000 "$W/acceptance-backup.tar.gz" > "$W/damaged.tar.gz"
  if forumctl verify "$W/damaged.tar.gz" >/dev/null 2>&1; then die "a damaged backup passed verify"; fi
  [ "$(find "$DATA" | sort)" = "$listing" ] || die "verify left something in the data folder"
  fingerprint "$DATA" > "$W/source.json"
  # The backup file itself has to hold every table exactly, no exceptions.
  mkdir "$W/unpacked"
  tar -xzf "$W/acceptance-backup.tar.gz" -C "$W/unpacked"
  fingerprint "$(dirname "$(find "$W/unpacked" -name forum.sqlite)")" > "$W/backup.json"
  cmp -s "$W/source.json" "$W/backup.json" || die "the backup file does not match the forum it was made from"
  # Wipe: the data folder goes away entirely and a fresh install makes an
  # empty one (new secrets, empty databases), on another port like a new
  # machine might: the restore has to leave that alone or HTTPS stops working.
  mv "$DATA" "$W/source-data"
  meter_pause
  bash "$SRC/deploy/install.sh" --source "$SRC" --port 8790 > "$W/reinstall.log" 2>&1 || { tail -40 "$W/reinstall.log" >&2; die "reinstall into an empty data folder failed"; }
  meter_resume
  [ "$(counts | jq -r '.users')" = 0 ] || die "the reinstalled data folder is not empty"
  forumctl restore "$W/acceptance-backup.tar.gz" > "$W/restore.log" 2>&1 || { cat "$W/restore.log" >&2; die "forumctl restore failed"; }
  forumctl stop
  local db
  for db in forum.sqlite search.sqlite; do
    [ "$(sqlite3 "$DATA/$db" 'PRAGMA integrity_check')" = ok ] || die "$db fails integrity_check after restore"
    [ -z "$(sqlite3 "$DATA/$db" 'PRAGMA foreign_key_check')" ] || die "$db has foreign key orphans after restore"
  done
  fingerprint "$DATA" > "$W/restored.json"
  # The forum ran for a moment after the restore (forumctl restore starts it
  # and waits for health), so two running tallies may have moved on: the
  # every-minute health row and the day's count of non-browser requests.
  # Those two may change content, never their row count.
  local changed
  changed="$(jq -rn --slurpfile a "$W/source.json" --slurpfile b "$W/restored.json" '
    ($a[0] | keys) as $ka | ($b[0] | keys) as $kb
    | (($ka - $kb) + ($kb - $ka) | map("missing table " + .)) +
      [ $ka[] | select($b[0][.] != null) | . as $t
        | select($a[0][$t].rows != $b[0][$t].rows
            or ($a[0][$t].sha256 != $b[0][$t].sha256 and $t != "forum.sqlite:automatic_maintenance_state" and $t != "forum.sqlite:crawler_budget"))
        | "\($t): \($a[0][$t].rows) rows -> \($b[0][$t].rows) rows" ]
    | .[]')"
  [ -z "$changed" ] || die "restored data differs from the source: $changed"
  local tables
  tables="$(jq 'length' "$W/restored.json")"
  say "restore matches the source: $tables tables, row counts and checksums"
  forumctl start >/dev/null
  grep -qx 'PORT=8790' "$DATA/forum.env" || die "the restore changed this machine's port"
  whoami_is owner "$OWNER"
  whoami_is member "$MEMBER"
  req reader GET "/api/posts/$POST_ID"
  expect 200 "post after restore"
  [ "$(fetch_attachment_sha)" = "$IMAGE_SHA" ] || die "attachment bytes differ after restore"
  new_actor member3
  req member3 POST /api/auth/login "$(jq -cn --arg u "$MEMBER" --arg p "$MEMBER_PW" '{username: $u, password: $p}')"
  expect 200 "password sign-in after restore"
}

update_forum() {
  local old new before after
  old="$(readlink -f "$APP_HOME/current")"
  before="$(state_snapshot)"
  # Leftovers of failed updates, newer than any real release: cleaning up
  # after this update must not cost us the release to roll back to.
  mkdir "$APP_HOME/releases/failed-1" "$APP_HOME/releases/failed-2" "$APP_HOME/releases/failed-3"
  touch -d '+1 day' "$APP_HOME"/releases/failed-*
  sleep 1 # release folders are named by the second
  meter_pause
  forumctl update --source "$SRC" > "$W/update.log" 2>&1 || { tail -40 "$W/update.log" >&2; die "forumctl update failed"; }
  meter_resume
  new="$(readlink -f "$APP_HOME/current")"
  [ "$new" != "$old" ] || die "update did not switch to a new release"
  after="$(state_snapshot)"
  [ "$before" = "$after" ] || die "data changed across the update: $before -> $after"
  whoami_is owner "$OWNER"
  whoami_is member "$MEMBER"
  req reader GET "/api/posts/$POST_ID"
  expect 200 "post after update"
  jq -e --arg w "$WORD" '(.body // "") | contains($w)' <<<"$BODY" >/dev/null || die "post body changed across the update"
  [ "$(fetch_attachment_sha)" = "$IMAGE_SHA" ] || die "attachment bytes differ after update"
  req reader GET "/api/search?q=$WORD"
  jq -e --argjson id "$POST_ID" '[.posts[]?.id] | map(tostring) | index($id | tostring)' <<<"$BODY" >/dev/null || die "search lost the post across the update"
  [ -z "$(find "$APP_HOME/releases" -maxdepth 1 -name 'failed-*')" ] || die "the update left failed releases behind"
}

roll_back_by_hand() {
  local from before; from="$(readlink -f "$APP_HOME/current")"
  before="$(state_snapshot)"
  forumctl rollback > "$W/rollback.log" 2>&1 || { tail -40 "$W/rollback.log" >&2; die "forumctl rollback failed"; }
  [ "$(readlink -f "$APP_HOME/current")" != "$from" ] || die "rollback stayed on the same release"
  [ "$(state_snapshot)" = "$before" ] || die "rollback changed data"
  whoami_is owner "$OWNER"
  req reader GET "/api/posts/$POST_ID"
  expect 200 "post after rollback"
}

zero_cloudflare() {
  meter_pause
  local refused other
  refused="$(forum_refused)"
  other="$(forum_other_egress)"
  say "forum user: $refused packets to Cloudflare or sinkholed names; $other other outbound packets (not Cloudflare)"
  say "whole machine outside install/update windows: $CF_OUTSIDE_INSTALLS packets to Cloudflare ranges"
  if [ "$refused" != 0 ]; then iptables -L WF_FORUM -vnx >&2; die "the forum tried to reach Cloudflare $refused times"; fi
  if [ "$CF_OUTSIDE_INSTALLS" != 0 ]; then iptables -L WF_CF -vnx >&2; die "something on this machine reached Cloudflare outside installs"; fi
  if grep -qiE 'cloudflare|workers\.dev' "$DATA/forum.log" 2>/dev/null; then
    grep -iE 'cloudflare|workers\.dev' "$DATA/forum.log" | head -5 >&2
    die "the forum log mentions Cloudflare"
  fi
}

step "preflight: tools, Cloudflare sinkhole, egress meter" preflight
step "install from the checkout (deploy/install.sh)" install_forum
step "owner via /api/setup, member registers + signs in" accounts
step "sessions survive forumctl restart" session_survives_restart
step "post created, then read back" post_roundtrip
step "image attachment uploaded, fetched, bytes match" attachment_roundtrip
step "search finds the post" search_finds_post
step "notifications delivered, timed jobs run" jobs_and_notifications
step "restarting every service loses no state" restart_everything
step "backup, restore into an empty data folder, verify" backup_and_restore
step "forumctl update applies with data intact" update_forum
step "forumctl rollback goes back one release, data kept" roll_back_by_hand
step "zero Cloudflare calls" zero_cloudflare
