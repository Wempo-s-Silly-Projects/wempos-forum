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
# Turns a clean Linux computer into a running Wempo's Forum. No Cloudflare
# account, no Docker, nothing to sign up for.
#
#   curl -fsSLO https://raw.githubusercontent.com/Wempo-s-Silly-Projects/wempos-forum/development/deploy/install.sh
#   sudo bash install.sh                          # try it: https://<this computer>/
#   sudo bash install.sh --domain forum.example   # real site with HTTPS
#
# Options:
#   --domain NAME     your site's domain; Caddy gets an HTTPS certificate for it
#   --port N          the forum's internal port (default 8787)
#   --ref NAME        git branch or tag to install (default: development)
#   --source PATH     install from a source folder or .tar.gz instead of GitHub
#   --no-start        set everything up but don't start the forum
# Run it again any time: it keeps your data and secrets and only fills gaps.
set -Eeuo pipefail
# Programs and releases are world-readable; the data folder is locked down below.
umask 022

REPO="Wempo-s-Silly-Projects/wempos-forum"
HOME_DIR="/opt/wempos-forum"
DATA_DIR="/var/lib/wempos-forum"
CADDY_DATA="/var/lib/wempos-forum-caddy"
SERVICE_USER="wempos-forum"
CADDY_USER="wempos-forum-caddy"

DOMAIN=""
PORT=8787
DOMAIN_SET=0
PORT_SET=0
REF="${FORUM_REF:-development}"
SOURCE=""
START=1

say() { printf '\033[1m==>\033[0m %s\n' "$*"; }
die() { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }
trap 'die "install stopped at line $LINENO. Nothing you had was deleted; fix the problem above and run the same command again."' ERR

while [ $# -gt 0 ]; do
  case "$1" in
    --domain) DOMAIN="${2:?--domain needs a name}"; DOMAIN_SET=1; shift 2 ;;
    --port) PORT="${2:?--port needs a number}"; PORT_SET=1; shift 2 ;;
    --ref) REF="${2:?--ref needs a name}"; shift 2 ;;
    --source) SOURCE="${2:?--source needs a path}"; shift 2 ;;
    --no-start) START=0; shift ;;
    -h|--help) sed -n '22,35p' "$0"; exit 0 ;;
    *) die "unknown option: $1 (try --help)" ;;
  esac
done

[ "$(id -u)" = 0 ] || die "run this as root, for example: sudo bash install.sh"
[ "$(uname -s)" = Linux ] || die "this installer is for Linux."
case "$(uname -m)" in
  x86_64|amd64) ARCH=x64; GOARCH=amd64; CADDYARCH=amd64 ;;
  aarch64|arm64) ARCH=arm64; GOARCH=arm64; CADDYARCH=arm64 ;;
  *) die "unsupported processor $(uname -m); x86_64 and arm64 work." ;;
esac
# A rerun (or forumctl update) without --domain/--port keeps what the last
# install chose, so updating never turns a real HTTPS site back into localhost.
if [ -f "$DATA_DIR/install.conf" ]; then
  if [ "$DOMAIN_SET" = 0 ]; then DOMAIN="$(sed -n 's/^DOMAIN=//p' "$DATA_DIR/install.conf" | head -1)"; fi
  if [ "$PORT_SET" = 0 ]; then PORT="$(sed -n 's/^PORT=//p' "$DATA_DIR/install.conf" | head -1)"; PORT="${PORT:-8787}"; fi
fi
[[ "$PORT" =~ ^[0-9]+$ ]] || die "--port must be a number"
if [ -n "$DOMAIN" ] && ! [[ "$DOMAIN" =~ ^[A-Za-z0-9.-]+$ ]]; then die "--domain must be a plain host name like forum.example.com"; fi

HAS_SYSTEMD=0
if [ -d /run/systemd/system ] && command -v systemctl >/dev/null 2>&1; then HAS_SYSTEMD=1; fi

# ---- system packages ---------------------------------------------------------
need=()
for tool in curl tar xz gzip sha256sum sha512sum openssl runuser; do command -v "$tool" >/dev/null 2>&1 || need+=("$tool"); done
if [ ! -e /etc/ssl/certs/ca-certificates.crt ] && [ ! -e /etc/pki/tls/certs/ca-bundle.crt ]; then need+=(ca-certificates); fi
# Node.js needs libatomic, which minimal images leave out.
if ! grep -q 'libatomic\.so\.1' < <(ldconfig -p 2>/dev/null); then need+=(libatomic); fi
if [ ${#need[@]} -gt 0 ]; then
  say "installing system tools: ${need[*]}"
  if command -v apt-get >/dev/null 2>&1; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq
    apt-get install -y -qq curl ca-certificates tar xz-utils gzip coreutils openssl util-linux libatomic1 >/dev/null
  elif command -v dnf >/dev/null 2>&1; then
    dnf install -y -q curl ca-certificates tar xz gzip coreutils openssl util-linux libatomic
  elif command -v zypper >/dev/null 2>&1; then
    zypper --non-interactive install curl ca-certificates tar xz gzip coreutils openssl util-linux libatomic1
  elif command -v pacman >/dev/null 2>&1; then
    pacman -Sy --noconfirm --needed curl ca-certificates tar xz gzip coreutils openssl util-linux gcc-libs
  elif command -v apk >/dev/null 2>&1; then
    die "Alpine (musl) isn't supported: Node's official builds need glibc. Debian, Ubuntu, Fedora, openSUSE and Arch work."
  else
    die "couldn't find a package manager; install these yourself, then rerun: ${need[*]}"
  fi
fi

fetch() { curl -fsSL --retry 3 --retry-delay 2 -o "$2" "$1"; }

mkdir -p "$HOME_DIR"/{runtime,releases,cache,bin} "$DATA_DIR"
WORK="$(mktemp -d "$HOME_DIR/cache/.install-XXXXXX")"
cleanup() { rm -rf "$WORK"; }
trap cleanup EXIT

# ---- app source --------------------------------------------------------------
say "getting the forum source ($([ -n "$SOURCE" ] && echo "$SOURCE" || echo "github.com/$REPO @ $REF"))"
SRC="$WORK/src"
mkdir -p "$SRC"
COMMIT=""
if [ -n "$SOURCE" ]; then
  if [ -d "$SOURCE" ]; then
    tar -C "$SOURCE" --exclude=./node_modules --exclude=./.git --exclude=./data --exclude=./anubis/build -cf - . | tar -C "$SRC" -xf -
    if command -v git >/dev/null 2>&1 && git -C "$SOURCE" rev-parse HEAD >/dev/null 2>&1; then
      COMMIT="$(git -C "$SOURCE" rev-parse HEAD)"
    fi
  else
    tar -xzf "$SOURCE" -C "$SRC" --strip-components=1
  fi
else
  fetch "https://codeload.github.com/$REPO/tar.gz/$REF" "$WORK/src.tar.gz" \
    || die "couldn't download $REF from GitHub. Check the name, or pass --source."
  tar -xzf "$WORK/src.tar.gz" -C "$SRC" --strip-components=1
  # GitHub's archive names its commit in the tar header; the API is a fallback.
  COMMIT="$({ gzip -dc "$WORK/src.tar.gz" 2>/dev/null || true; } | head -c 1024 | grep -ao 'comment=[0-9a-f]\{40\}' | cut -d= -f2 || true)"
  [ -n "$COMMIT" ] || COMMIT="$(curl -fsSL -H 'Accept: application/vnd.github.sha' "https://api.github.com/repos/$REPO/commits/$REF" 2>/dev/null || true)"
fi
[ -f "$SRC/worker.js" ] && [ -f "$SRC/deploy/host/start.js" ] || die "that source has no self-host files (deploy/host/start.js); pick a newer --ref."
[[ "$COMMIT" =~ ^[0-9a-f]{40}$ ]] || COMMIT=""
printf '%s\n' "$COMMIT" > "$SRC/COMMIT"
# shellcheck disable=SC1091 # versions.env sits next to this script
. "$SRC/deploy/versions.env"

# ---- runtimes (checked against upstream checksums) ------------------------------
NODE_DIR="$HOME_DIR/runtime/node-v$NODE_VERSION"
if [ ! -x "$NODE_DIR/bin/node" ]; then
  say "downloading Node.js $NODE_VERSION"
  file="node-v$NODE_VERSION-linux-$ARCH.tar.xz"
  fetch "https://nodejs.org/dist/v$NODE_VERSION/$file" "$WORK/$file"
  fetch "https://nodejs.org/dist/v$NODE_VERSION/SHASUMS256.txt" "$WORK/node.sums"
  (cd "$WORK" && grep " $file\$" node.sums | sha256sum -c --quiet -) || die "Node.js download failed its checksum"
  rm -rf "$NODE_DIR.tmp" && mkdir -p "$NODE_DIR.tmp" && tar -xJf "$WORK/$file" -C "$NODE_DIR.tmp" --strip-components=1 && mv "$NODE_DIR.tmp" "$NODE_DIR"
fi
PNPM_DIR="$HOME_DIR/runtime/pnpm-$PNPM_VERSION"
if [ ! -x "$PNPM_DIR/pnpm" ]; then
  say "downloading pnpm $PNPM_VERSION"
  want="$([ "$ARCH" = x64 ] && echo "$PNPM_SHA256_X64" || echo "$PNPM_SHA256_ARM64")"
  fetch "https://github.com/pnpm/pnpm/releases/download/v$PNPM_VERSION/pnpm-linux-$ARCH.tar.gz" "$WORK/pnpm.tgz"
  echo "$want  $WORK/pnpm.tgz" | sha256sum -c --quiet - || die "pnpm download failed its checksum"
  rm -rf "$PNPM_DIR.tmp" && mkdir -p "$PNPM_DIR.tmp" && tar -xzf "$WORK/pnpm.tgz" -C "$PNPM_DIR.tmp" && mv "$PNPM_DIR.tmp" "$PNPM_DIR"
fi
CADDY_BIN="$HOME_DIR/runtime/caddy-$CADDY_VERSION"
if [ ! -x "$CADDY_BIN" ]; then
  say "downloading Caddy $CADDY_VERSION (web server and HTTPS)"
  file="caddy_${CADDY_VERSION}_linux_$CADDYARCH.tar.gz"
  fetch "https://github.com/caddyserver/caddy/releases/download/v$CADDY_VERSION/$file" "$WORK/$file"
  fetch "https://github.com/caddyserver/caddy/releases/download/v$CADDY_VERSION/caddy_${CADDY_VERSION}_checksums.txt" "$WORK/caddy.sums"
  (cd "$WORK" && grep " $file\$" caddy.sums | sha512sum -c --quiet -) || die "Caddy download failed its checksum"
  tar -xzf "$WORK/$file" -C "$WORK" caddy && install -m 0755 "$WORK/caddy" "$CADDY_BIN"
fi
export PATH="$NODE_DIR/bin:$PNPM_DIR:$PATH"

# ---- build the release ---------------------------------------------------------
STAMP="$(date -u +%Y%m%d%H%M%S)${COMMIT:+-${COMMIT:0:8}}"
RELEASE="$HOME_DIR/releases/$STAMP"
say "installing forum packages"
(cd "$SRC" && CI=1 pnpm install --prod --frozen-lockfile --ignore-scripts >/dev/null) || die "pnpm install failed"
# The two downloads a phone starts the forum from. Without them it still works, only slower.
(cd "$SRC" && node --no-warnings scripts/app-pack.js >/dev/null) || echo "couldn't make the start-up archives; going on without them" >&2

# The CAPTCHA (Anubis) is a Go program compiled to WebAssembly. The build is
# cached by its recipe, so updates only rebuild it when Anubis changes.
ANUBIS_KEY="$(sha256sum "$SRC/scripts/build-anubis.js" | cut -c1-16)"
ANUBIS_CACHE="$HOME_DIR/cache/anubis-$ANUBIS_KEY"
if [ ! -f "$ANUBIS_CACHE/anubis.wasm" ]; then
  GO_DIR="$HOME_DIR/runtime/go-$GO_VERSION"
  if [ ! -x "$GO_DIR/bin/go" ]; then
    say "downloading Go $GO_VERSION (only to build the CAPTCHA)"
    file="go$GO_VERSION.linux-$GOARCH.tar.gz"
    fetch "https://go.dev/dl/$file" "$WORK/$file"
    want="$(curl -fsSL "https://go.dev/dl/?mode=json&include=all" | node -e '
      let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const r of JSON.parse(s))for(const f of r.files)if(f.filename===process.argv[1]){console.log(f.sha256);return}})' "$file")"
    [ -n "$want" ] || die "couldn't find Go's checksum"
    echo "$want  $WORK/$file" | sha256sum -c --quiet - || die "Go download failed its checksum"
    rm -rf "$GO_DIR.tmp" && mkdir -p "$GO_DIR.tmp" && tar -xzf "$WORK/$file" -C "$GO_DIR.tmp" --strip-components=1 && mv "$GO_DIR.tmp" "$GO_DIR"
  fi
  say "building the CAPTCHA (a minute or two)"
  (cd "$SRC" && PATH="$GO_DIR/bin:$PATH" GOCACHE="$HOME_DIR/cache/go-build" GOPATH="$HOME_DIR/cache/go" GOFLAGS=-modcacherw node --no-warnings scripts/build-anubis.js >/dev/null) \
    || die "building the CAPTCHA failed"
  mkdir -p "$ANUBIS_CACHE" && cp "$SRC/anubis/build/"* "$ANUBIS_CACHE/"
else
  mkdir -p "$SRC/anubis/build" && cp "$ANUBIS_CACHE/"* "$SRC/anubis/build/"
fi

mv "$SRC" "$RELEASE"

# ---- users, settings, secrets -------------------------------------------------------
add_user() {
  id "$1" >/dev/null 2>&1 && return 0
  useradd --system --home-dir "$2" --no-create-home --shell /usr/sbin/nologin "$1" 2>/dev/null \
    || useradd -r -d "$2" -M -s /sbin/nologin "$1"
}
add_user "$SERVICE_USER" "$DATA_DIR"
add_user "$CADDY_USER" "$CADDY_DATA"
mkdir -p "$DATA_DIR/backups" "$CADDY_DATA"

ORIGIN=""
if [ -n "$DOMAIN" ]; then ORIGIN="https://$DOMAIN"; fi
if [ ! -f "$DATA_DIR/forum.env" ]; then
  cat > "$DATA_DIR/forum.env" <<EOF
# Wempo's Forum settings. Edit, then run: sudo forumctl restart
# The address people type to reach your forum. Empty = whatever they typed.
SITE_ORIGIN=$ORIGIN
# The forum listens here, on this machine only; Caddy forwards visitors to it.
PORT=$PORT
# CAPTCHA for new visitors: anubis or off
CAPTCHA=anubis
# Flood limits for one visitor address (0 = off). Remove the # to change one.
#FLOOD_PER_MINUTE=300
#FLOOD_BURST=300
#FLOOD_CONCURRENT=50
EOF
else
  if [ -n "$ORIGIN" ]; then sed -i "s|^SITE_ORIGIN=.*|SITE_ORIGIN=$ORIGIN|" "$DATA_DIR/forum.env"; fi
  sed -i "s|^PORT=.*|PORT=$PORT|" "$DATA_DIR/forum.env"
fi
printf '# What install.sh last used; reruns and updates keep it.\nDOMAIN=%s\nPORT=%s\n' "$DOMAIN" "$PORT" > "$DATA_DIR/install.conf"
FORUM_APP="$RELEASE" FORUM_DATA="$DATA_DIR" node --no-warnings "$RELEASE/deploy/host/ctl.js" init-secrets >/dev/null

# Caddy: a real HTTPS certificate for a domain. Without one, HTTPS with
# Caddy's own local certificate (browsers warn once): sign-in cookies are
# Secure-only, so the forum never runs over plain http.
if [ -n "$DOMAIN" ]; then SITE="$DOMAIN"; TLS=""
else
  SITE="localhost, 127.0.0.1"
  for ip in $(hostname -I 2>/dev/null || true); do
    if [[ "$ip" == *:* ]]; then SITE="$SITE, [$ip]"; else SITE="$SITE, $ip"; fi
  done
  TLS="tls internal"
fi
cat > "$DATA_DIR/Caddyfile" <<EOF
# Made by the installer; rerun it with --domain to change the address.
{
	admin off
	skip_install_trust
	storage file_system $CADDY_DATA
	# Visitors who send slowly on purpose get cut off.
	servers {
		timeouts {
			read_header 20s
			read_body 120s
			idle 2m
		}
	}
}
$SITE {
	$TLS
	encode zstd gzip
	request_body {
		max_size 25MB
	}
	reverse_proxy 127.0.0.1:$PORT {
		# The forum believes this header only from 127.0.0.1, and Caddy sets
		# it to the visitor's real address, replacing anything they sent.
		header_up X-Forwarded-For {remote_host}
		header_up -CF-Connecting-IP
	}
}
EOF
chown -R "$SERVICE_USER:$SERVICE_USER" "$DATA_DIR"
chown -R "$CADDY_USER:$CADDY_USER" "$CADDY_DATA"
# Only the forum's user reads its data (the database holds password hashes).
find "$DATA_DIR" -mindepth 1 ! -name Caddyfile -exec chmod go-rwx {} +
chmod 750 "$DATA_DIR" && chmod o+x "$DATA_DIR"
chmod 600 "$DATA_DIR/secrets.env"
chown "root:$CADDY_USER" "$DATA_DIR/Caddyfile" && chmod 640 "$DATA_DIR/Caddyfile"
chmod -R a+rX "$HOME_DIR/releases" "$HOME_DIR/runtime"

# ---- switch to the new release ------------------------------------------------------
PREVIOUS="$(readlink "$HOME_DIR/current" 2>/dev/null || true)"
ln -sfn "$RELEASE" "$HOME_DIR/current.new" && mv -Tf "$HOME_DIR/current.new" "$HOME_DIR/current"
ln -sfn "$NODE_DIR" "$HOME_DIR/runtime/node"
ln -sfn "$CADDY_BIN" "$HOME_DIR/runtime/caddy"
install -m 0755 "$RELEASE/deploy/forumctl.sh" "$HOME_DIR/bin/forumctl"
ln -sfn "$HOME_DIR/bin/forumctl" /usr/local/bin/forumctl
# What `forumctl rollback` goes back to, oldest first (see deploy/forumctl.sh).
if [ -n "$PREVIOUS" ] && [ "$PREVIOUS" != "$RELEASE" ]; then printf '%s\n' "$PREVIOUS" >> "$HOME_DIR/previous"; fi

if [ "$HAS_SYSTEMD" = 1 ]; then
  for unit in wempos-forum.service wempos-forum-caddy.service wempos-forum-backup.service wempos-forum-backup.timer; do
    install -m 0644 "$RELEASE/deploy/systemd/$unit" "/etc/systemd/system/$unit"
  done
  systemctl daemon-reload
  systemctl enable --quiet wempos-forum.service wempos-forum-caddy.service wempos-forum-backup.timer
fi

if [ "$START" = 1 ]; then
  say "starting the forum"
  forumctl restart >/dev/null
  forumctl wait-healthy || die "the forum didn't come up; see: sudo forumctl logs"
fi

if [ "$START" != 1 ]; then
  say "everything is in place, nothing started yet"
  exit 0
fi

ADDR="$ORIGIN"
[ -n "$ADDR" ] || ADDR="https://$({ hostname -I 2>/dev/null || true; } | awk '{print $1}')"
[ "$ADDR" != "https://" ] || ADDR="https://localhost"
CERT_NOTE=""
[ -n "$DOMAIN" ] || CERT_NOTE="
  No --domain, so the certificate is this machine's own: your browser warns
  once. Click through it, or trust $CADDY_DATA/pki/authorities/local/root.crt.
  For a real site, point a domain here and rerun with --domain your.domain"
OWNER_NOTE="  Owner account:   already made"
if grep -q '"required":true' < <(curl -fsS "http://127.0.0.1:$PORT/api/setup/status" 2>/dev/null); then
  OWNER_NOTE="  Make the owner:  $ADDR/setup   (it asks for a setup key; get it with:
                   sudo forumctl setup-key )
                   or, without a browser: sudo forumctl make-owner NAME"
fi
cat <<EOF

  Wempo's Forum is running.$([ "$HAS_SYSTEMD" = 1 ] || printf '  (No systemd here, so forumctl runs it in the background;\n  run "sudo forumctl start" after a reboot.)')

  Open:            $ADDR/
$OWNER_NOTE
  Your data:       $DATA_DIR  (backups go in $DATA_DIR/backups)
  Everything else: sudo forumctl help
$CERT_NOTE

EOF
