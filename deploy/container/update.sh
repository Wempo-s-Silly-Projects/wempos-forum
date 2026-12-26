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
# Update a Docker-hosted forum to the source in this checkout, the way the
# installer's `forumctl update` does: back up, build, switch, and roll back
# by itself (old image and pre-update data) if the new build isn't healthy.
#   git pull && bash deploy/container/update.sh
set -Eeuo pipefail

cd "$(dirname "$0")/.."
say() { printf '\033[1m==>\033[0m %s\n' "$*"; }
die() { printf '\033[31merror:\033[0m %s\n' "$*" >&2; exit 1; }
compose() { docker compose "$@"; }

IMAGE="wempos-forum:${FORUM_TAG:-local}"
commit="$(git rev-parse HEAD 2>/dev/null || true)"

say "backing up before the update"
pre="$(compose exec -T forum forumctl backup | sed -n 's/^backup written: \([^ ]*\) .*/\1/p')"
[ -n "$pre" ] || die "couldn't take the safety backup; update cancelled"
old="$(docker image inspect --format '{{.Id}}' "$IMAGE")"
docker tag "$old" wempos-forum:before-update

say "building the new version${commit:+ ($commit)}"
FORUM_COMMIT="$commit" compose build forum || die "the new version didn't build; you're still on the old one"
say "restarting on it"
compose up -d --force-recreate forum
if compose exec -T forum forumctl wait-healthy "$commit"; then
  say "updated${commit:+ to ${commit:0:12}}. The old image is kept as wempos-forum:before-update"
  exit 0
fi

say "the new version didn't come up healthy, so rolling back"
docker tag "$old" "$IMAGE"
compose stop forum
compose run --rm -T forum restore "$pre" || die "the old image is back but restoring $pre failed; see: docker compose logs forum"
compose up -d --force-recreate forum
compose exec -T forum forumctl wait-healthy || die "rolled back but the forum isn't answering; see: docker compose logs forum"
die "update failed and was rolled back; your data is as it was before the update"
