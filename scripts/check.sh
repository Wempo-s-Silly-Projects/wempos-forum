#!/usr/bin/env bash
# SPDX-FileCopyrightText: 2026 ItsWempo
# SPDX-License-Identifier: AGPL-3.0-or-later
#
# The checks that have to pass before a PR: ESLint, dependency licences,
# TypeScript and the whole test suite, on the Workers fakes and again on the
# self-host runtime's pieces (pnpm run test:server). The Stop hook
# (.claude/hooks/on-stop.sh) and CI (.github/workflows/check.yml) both run it.
# Works from a fresh clone, needs no secrets and touches nothing remote.
# Left to CI because they need their own tools: REUSE, Semgrep, Gitleaks,
# ShellCheck and pnpm audit.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1

# Dependencies: only when they are missing or older than the lockfile.
if [ ! -f node_modules/.modules.yaml ] || [ pnpm-lock.yaml -nt node_modules/.modules.yaml ]; then
  pnpm install --frozen-lockfile || { echo "check.sh: pnpm install failed"; exit 1; }
fi

# They don't depend on each other, so they run side by side. The output of
# each comes out in one piece, in this order.
checks=("pnpm run lint" "pnpm run typecheck" "pnpm test" "pnpm run test:server")
logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT
pids=()
for i in "${!checks[@]}"; do
  ${checks[$i]} > "$logs/$i" 2>&1 &
  pids+=("$!")
done

failed=()
for i in "${!checks[@]}"; do
  wait "${pids[$i]}" || failed+=("${checks[$i]}")
  echo "== ${checks[$i]}"
  cat "$logs/$i"
done

if [ "${#failed[@]}" -gt 0 ]; then
  echo
  echo "check.sh: ${#failed[@]} failed:"
  printf '  %s\n' "${failed[@]}"
  exit 1
fi
echo "check.sh: everything passed"
