#!/usr/bin/env bash
# SPDX-License-Identifier: AGPL-3.0-or-later
# SessionStart hook: gives anyone who opens this repo in Claude Code (the CLI,
# or a self-hosted environment) the project's recommended Claude Code setup:
# https://github.com/Wempo-s-Silly-Projects/claude-setup
#
# - Already installed: exits at once and prints nothing.
# - No personal Claude Code config yet (a fresh install, a runner, a cloud
#   container): installs the setup and its plugins in the background.
# - You already have your own ~/.claude/settings.json or CLAUDE.md: leaves
#   them alone and says once how to opt in.
#
#   bash .claude/hooks/claude-setup.sh --force   install anyway (your current
#                                                files are backed up first)
#   WEMPO_CLAUDE_SETUP=off                       never run this hook
#
# It always exits 0, so it can never stop a session from starting.
repo=https://github.com/Wempo-s-Silly-Projects/claude-setup.git
# Pinned to one reviewed commit of claude-setup, so a push there can't run
# new code on everyone who opens this repo. To move it, change the SHA here
# in a forum commit (after reading what changed in claude-setup).
pin=a6e6af98551b97ca286d7b94c4f6bba69de036c7
dest="${CLAUDE_CONFIG_DIR:-$HOME/.claude}"
stamp="$dest/.claude-setup-installed"
lock="$dest/.claude-setup.lock"
log="$dest/claude-setup-install.log"
force=0
[ "${1:-}" = "--force" ] && force=1

install() {
  src="$(mktemp -d)/claude-setup"
  # Plugins are not bound by the cloud's five minute limit here.
  git init -q "$src" \
    && git -C "$src" fetch -q --depth 1 "$repo" "$pin" \
    && git -C "$src" checkout -q FETCH_HEAD \
    && [ "$(git -C "$src" rev-parse HEAD)" = "$pin" ] \
    && CLAUDE_SETUP_PLUGIN_DEADLINE=900 bash "$src/install.sh" --plugins
  rmdir "$lock" 2>/dev/null
}

[ "${WEMPO_CLAUDE_SETUP:-}" = "off" ] && exit 0
command -v git >/dev/null 2>&1 || exit 0
mkdir -p "$dest" 2>/dev/null || exit 0

if [ "$force" = 1 ]; then
  mkdir "$lock" 2>/dev/null
  install
  exit 0
fi

[ -e "$stamp" ] && exit 0

# Someone's own setup is theirs to keep. A cloud or self-hosted container is
# thrown away afterwards, so there is nothing personal in it to protect.
if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ] && { [ -e "$dest/settings.json" ] || [ -e "$dest/CLAUDE.md" ]; }; then
  echo "skipped: personal config found" > "$stamp"
  echo "Wempo's Forum has a recommended Claude Code setup. Your own ~/.claude config was left untouched. To use it (your files are backed up first): bash .claude/hooks/claude-setup.sh --force"
  exit 0
fi

# One install at a time; a second session started meanwhile just carries on.
mkdir "$lock" 2>/dev/null || exit 0
( install ) > "$log" 2>&1 < /dev/null &
disown 2>/dev/null
echo "Installing the Wempo's Forum Claude Code setup in the background (log: $log). Restart Claude Code in a few minutes to use it."
exit 0
