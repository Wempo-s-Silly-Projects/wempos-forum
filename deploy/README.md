<!--
Copyright 2026 ItsWempo
SPDX-License-Identifier: AGPL-3.0-or-later
SPDX-FileCopyrightText: 2026 ItsWempo
-->

# deploy: rebuild the forum on any Linux box

**status: skeleton.** the forum still runs as a Cloudflare Worker. these
files are the target shape from [docs/off-cloudflare.md](../docs/off-cloudflare.md),
kept here so any host can rebuild it. nothing in here is bought or running.

## the plan in 6 steps (once the images exist)

1. rent or borrow a Debian/Fedora server, turn on unattended upgrades
2. install Docker (or Podman) and clone this repo
3. copy `.env.example` to `.env` and fill in the secrets (never commit it)
4. `docker compose up -d`
5. restore the newest backup (below), then open your domain
6. enable the systemd timer for `backup.sh`

## backup and restore

`backup.sh` writes a custom-format `pg_dump` per night and keeps 14 days.
restore with `pg_restore -U postgres -d forum --clean --if-exists FILE`
into an empty database. a backup that hasn't been restored is not a
backup: see the exit tests in docs/off-cloudflare.md.
