#!/bin/sh
# Copyright 2026 ItsWempo
# SPDX-License-Identifier: AGPL-3.0-or-later
# SPDX-FileCopyrightText: 2026 ItsWempo
#
# SKELETON nightly backup: dump Postgres, keep 14 days. Uploading the dump
# to object storage and the restore steps are in README.md. Run it from a
# systemd timer (see README.md).
set -eu
dir="${BACKUP_DIR:-/var/backups/wempos-forum}"
mkdir -p "$dir"
docker compose exec -T postgres pg_dump -U postgres -Fc forum > "$dir/forum-$(date -u +%Y%m%dT%H%M%SZ).dump"
find "$dir" -name 'forum-*.dump' -mtime +14 -delete
