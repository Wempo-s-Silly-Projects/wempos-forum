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

// "One place sets a password": only api/core/set-password.ts may write
// users.password_hash. passwords.ts keeps its rehash of the SAME password at
// sign-in (upgradeStalePasswordHash), which changes no credential. A new
// module that stores a password some other way fails here, by name.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = new URL("..", import.meta.url).pathname;
const SKIP_DIRS = new Set(["node_modules", ".git", "tests", "lab", "public", "docs", ".wrangler", "dist", "migrations", "migrations-search"]);
const WRITER = "api/core/set-password.ts";
const REHASH = "api/core/passwords.ts";
// Imported members get an account nobody can sign in to: a fixed placeholder
// that is no hash at all. The test below pins that it stays one.
const IMPORT_PLACEHOLDERS = "api/import/writer.ts";
// Fills a throwaway local database for cost measurements; never deployed.
const LOCAL_SEED = "scripts/cost/seed-forum.ts";
// Load test on a forum it starts and throws away itself.
const LOCAL_SOAK = "scripts/live-soak.ts";
// Made-up members for a public demo: SQL with a placeholder, like the importer.
const DEMO_PLACEHOLDERS = "scripts/demo-content.ts";
const ALLOWED = new Set([WRITER, REHASH, IMPORT_PLACEHOLDERS, LOCAL_SEED, LOCAL_SOAK, DEMO_PLACEHOLDERS]);

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (!SKIP_DIRS.has(name) && !name.startsWith(".")) sourceFiles(path, out);
    } else if (/\.(ts|mts|mjs|js)$/.test(name) && !name.endsWith(".d.ts")) {
      out.push(relative(ROOT, path));
    }
  }
  return out;
}

// SQL that writes the column: an UPDATE ... SET listing it, or an INSERT
// naming it. Line breaks and string concatenation are folded first.
function writesPasswordHash(text: string): boolean {
  const folded = text.replace(/["'`]\s*\+\s*["'`]/g, "").replace(/\s+/g, " ");
  return /UPDATE\s+users\s+SET\s[^;"'`]*password_hash\s*=/i.test(folded) ||
    /INSERT\s+(?:OR\s+\w+\s+)?INTO\s+users\s*\([^)]*password_hash/i.test(folded);
}

const files = sourceFiles(ROOT);

test("the scan sees the writer and the route modules", () => {
  for (const name of [WRITER, "api/session.ts", "api/profiles.ts", "api/recovery-email.ts", "api/accounts-v2.ts", "worker.ts"]) {
    assert.ok(files.includes(name), name);
  }
  assert.ok(writesPasswordHash(readFileSync(join(ROOT, WRITER), "utf8")), "the detector finds the real writer");
});

test("no module but set-password.ts writes password_hash (passwords.ts may only rehash)", () => {
  const writers = files.filter((name) => writesPasswordHash(readFileSync(join(ROOT, name), "utf8")));
  assert.deepEqual(writers.filter((name) => !ALLOWED.has(name)), []);
});

test("the importer only ever writes the placeholder, never a password", () => {
  const text = readFileSync(join(ROOT, IMPORT_PLACEHOLDERS), "utf8");
  assert.equal(text.match(/password_hash/g)?.length, 1);
  assert.match(text, /\.bind\(username, username\.toLowerCase\(\), PLACEHOLDER_SECRET, PLACEHOLDER_SECRET,/);
  assert.doesNotMatch(text, /hashPassword/);
});

test("the demo's members can't sign in, and the load test only uses a forum of its own", () => {
  const demo = readFileSync(join(ROOT, DEMO_PLACEHOLDERS), "utf8");
  assert.match(demo, /export const NO_PASSWORD = "!";/);
  assert.equal(demo.match(/password_hash/g)?.length, 1);
  assert.match(demo, /\$\{sqlText\(NO_PASSWORD\)\}, \$\{sqlText\(NO_PASSWORD\)\}/);
  const soak = readFileSync(join(ROOT, LOCAL_SOAK), "utf8");
  assert.match(soak, /import \{ ROOT, startForum \} from "\.\.\/tests\/e2e\/server\.ts";/);
  assert.doesNotMatch(soak, /wempos-forum\.com/);
});

test("passwords.ts's only write is the same-password rehash, guarded on the old hash", () => {
  const text = readFileSync(join(ROOT, REHASH), "utf8");
  const updates = text.match(/UPDATE users SET/g) ?? [];
  assert.equal(updates.length, 1);
  assert.match(text, /WHERE id = \? AND password_salt = \? AND password_hash = \?/);
});

test("only set-password.ts (and passwords.ts) call hashPassword", () => {
  const callers = files.filter((name) => /\bhashPassword\s*\(/.test(readFileSync(join(ROOT, name), "utf8")));
  assert.deepEqual(callers.filter((name) => name !== WRITER && name !== REHASH), []);
});

test("every password-setting route goes through set-password.ts", () => {
  for (const [name, fn] of [
    ["api/session.ts", "newAccountStatement"],
    ["api/profiles.ts", "setPassword"],
    ["api/recovery-email.ts", "setPassword"],
    ["api/accounts-v2.ts", "setPassword"],
  ] as const) {
    const text = readFileSync(join(ROOT, name), "utf8");
    assert.match(text, /from "\.\/core\/set-password\.ts"/, name);
    assert.match(text, new RegExp("\\b" + fn + "\\("), name);
  }
});

test("the relay has no password-set path", () => {
  const code = (name: string) => readFileSync(join(ROOT, name), "utf8").replace(/^\s*\/\/.*$/gm, "");
  const relay = code("api/relay.ts") + code("api/internal-entrypoints.ts");
  assert.doesNotMatch(relay, /password-set|setPassword|password_hash\s*=/);
});
