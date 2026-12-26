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

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

const apiFiles = [...walk(join(ROOT, "api")), join(ROOT, "worker.ts")]
  .filter((path) => path.endsWith(".ts") && !path.endsWith(".d.ts"));

test("the api reaches the forum database only through forumDb(env)", () => {
  const offenders = apiFiles
    .filter((path) => !path.endsWith(join("core", "forum-db.ts")))
    .filter((path) => /(?<![\w.?])env\.FORUM_DB\b/.test(readFileSync(path, "utf8")))
    .map((path) => relative(ROOT, path));
  assert.deepEqual(offenders, [], "use forumDb(env) from api/core/forum-db.ts");
});

test("the api never names the Cloudflare D1 types directly", () => {
  const offenders = apiFiles
    .filter((path) => !path.endsWith(join("core", "forum-db.ts")))
    .filter((path) => /\bD1(Database|PreparedStatement|Result)\b/.test(readFileSync(path, "utf8")))
    .map((path) => relative(ROOT, path));
  assert.deepEqual(offenders, [], "use ForumDb / ForumStatement / ForumResult");
});

// These talk about Cloudflare's API to a fake `fetch` they hand in themselves.
const FAKE_CLOUDFLARE = ["tests/release/platform-cf.test.ts", "tests/release/rollback.test.ts"];

test("tests never touch a remote D1 database", () => {
  const offenders = walk(join(ROOT, "tests"))
    .filter((path) => path.endsWith(".ts") && !path.endsWith("forum-db-port.test.ts"))
    .filter((path) => /--remote|CLOUDFLARE_API_TOKEN|api\.cloudflare\.com/.test(readFileSync(path, "utf8")))
    .map((path) => relative(ROOT, path))
    .filter((path) => !FAKE_CLOUDFLARE.includes(path));
  assert.deepEqual(offenders, [], "the suite runs on the local node:sqlite D1 fake only");
});
