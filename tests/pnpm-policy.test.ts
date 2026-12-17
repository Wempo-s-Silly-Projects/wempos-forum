// Copyright 2026 ItsWempo
//
// This file is part of Wempo's Forum.
//
// Wempo's Forum is free software: you can redistribute it and/or modify it
// under the terms of the GNU Affero General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed in the hope that it will be useful, but
// WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU Affero General Public License for more details.
//
// You should have received a copy of the
// GNU Affero General Public License along with this program.  If not,
// see <https://www.gnu.org/licenses/>.
// SPDX-License-Identifier: AGPL-3.0-or-later
// SPDX-FileCopyrightText: 2026 ItsWempo

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-tests.json (docs/typescript.md)
// Guards the supply-chain settings in pnpm-workspace.yaml and package.json,
// and the hookify rules that block the commands AGENTS.md bans. If one of
// these fails, the setting was loosened: put it back, or change the rule on
// purpose and update this test in the same commit.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const workspace = read('pnpm-workspace.yaml');
const pkg = JSON.parse(read('package.json'));

// Top-level `key: value` from the YAML (no library needed for these scalars).
function scalar(key) {
  const match = workspace.match(new RegExp(`^${key}:\\s*([^#\\n]+?)\\s*(?:#.*)?$`, 'm'));
  return match ? match[1] : undefined;
}

// The `  - item  # comment` or `  key: value  # comment` lines under a block.
function block(key) {
  const lines = workspace.split('\n');
  const start = lines.findIndex((line) => line === `${key}:`);
  assert.notEqual(start, -1, `${key} is missing from pnpm-workspace.yaml`);
  const out = [];
  for (const line of lines.slice(start + 1)) {
    if (!line.startsWith('  ')) break;
    out.push(line.trim());
  }
  return out;
}

test('pnpm itself is pinned to one exact version', () => {
  assert.match(pkg.packageManager, /^pnpm@\d+\.\d+\.\d+$/);
});

test('new versions wait 7 days and missing publish times fail the install', () => {
  assert.ok(Number(scalar('minimumReleaseAge')) >= 10080);
  assert.equal(scalar('minimumReleaseAgeIgnoreMissingTime'), 'false');
  assert.equal(scalar('strictDepBuilds'), 'true');
  assert.equal(scalar('trustPolicy'), 'no-downgrade');
});

test('release-age exceptions are few and pinned to exact versions', () => {
  const entries = block('minimumReleaseAgeExclude').map((line) =>
    line.replace(/^-\s*/, '').replace(/\s*#.*$/, '').replace(/^'|'$/g, ''),
  );
  assert.ok(entries.length <= 10, `${entries.length} exceptions: prune some`);
  for (const entry of entries) {
    assert.match(entry, /^(@[\w.-]+\/)?[\w.-]+@\d+\.\d+\.\d+([-+][\w.]+)?$/, `${entry} must name one exact version`);
  }
});

test('every package allowed to run build scripts says why', () => {
  const entries = block('allowBuilds');
  assert.ok(entries.length > 0);
  for (const line of entries) {
    assert.match(line, /^[@\w./-]+:\s*true\s+#\s*\S.{5,}/, `allowBuilds entry needs a reason: ${line}`);
  }
});

// hookify rule files: YAML front matter with a `pattern:` line.
function rulePatterns(name) {
  const text = read(`.claude/hookify.${name}.local.md`);
  assert.match(text, /^action: block$/m, `${name} must block`);
  return [...text.matchAll(/^\s*(?:-\s*)?pattern:\s*(.+)$/gm)].map((m) => m[1].trim());
}

test('the npm/npx ban blocks both tools and lets pnpm through', () => {
  const [pattern] = rulePatterns('block-npm-npx');
  const banned = new RegExp(pattern);
  for (const cmd of ['npm install', 'npx wrangler deploy', 'cd x && npm ci', '(npx eslint .)']) {
    assert.ok(banned.test(cmd), `should block: ${cmd}`);
  }
  for (const cmd of ['pnpm install', 'pnpx eslint .', 'pnpm dlx wrangler', 'cat .npmrc']) {
    assert.ok(!banned.test(cmd), `should allow: ${cmd}`);
  }
});

test('bare wrangler deploy is blocked, the dry run and pnpm script are not', () => {
  const [deploy, dryRun] = rulePatterns('block-bare-wrangler-deploy');
  const blocked = (cmd) => new RegExp(deploy).test(cmd) && !cmd.includes(dryRun);
  assert.ok(blocked('pnpx wrangler deploy'));
  assert.ok(blocked('wrangler  deploy --env beta'));
  assert.ok(!blocked('wrangler deploy --dry-run'));
  assert.ok(!blocked('pnpm run deploy'));
});

test('skipping permissions is blocked', () => {
  const [pattern] = rulePatterns('block-skip-permissions');
  const banned = new RegExp(pattern);
  assert.ok(banned.test('claude --dangerously-skip-permissions'));
  assert.ok(banned.test('claude --permission-mode bypassPermissions'));
  assert.ok(!banned.test('claude --permission-mode auto'));
});
