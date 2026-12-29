#!/usr/bin/env bash
# SessionStart hook: keep the local awesome mirror fresh in the background.
# Non-blocking: runs the idempotent sync and never stalls startup.
cd "$(dirname "$0")/../.." || exit 0
nohup bash awesome/pull-all.sh >/dev/null 2>&1 &
