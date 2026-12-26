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

// Self-host: moving a Cloudflare forum in from a D1 export. Made-up data only.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { importD1 } from "../deploy/host/import-d1.ts";

const ROOT = resolve(import.meta.dirname, "..");
const MIGRATIONS = join(ROOT, "migrations");
const quiet = (): void => undefined;

// A dump shaped like Cloudflare's export: every migration's schema, the
// ledger rows for all but the newest file, then data rows.
function fakeExport(dir: string, { skipNewest = true, withLedger = true } = {}): string {
  const files = readdirSync(MIGRATIONS).filter((name) => name.endsWith(".sql")).sort();
  const loaded = skipNewest ? files.slice(0, -1) : files;
  const parts = ["CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);"];
  for (const name of loaded) parts.push(readFileSync(join(MIGRATIONS, name), "utf8"));
  for (const name of loaded) parts.push(`INSERT INTO d1_migrations (name) VALUES ('${name}');`);
  parts.push(
    "INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at) VALUES (7, 'Pip', 'pip', 'c2FsdA', 'aGFzaA', '2026-01-02T03:04:05.000Z');",
    "INSERT INTO posts (id, author_id, created_at, body) VALUES (1, 7, '2026-01-02T03:05:00.000Z', 'frogs are great');",
  );
  if (!withLedger) parts.push("DROP TABLE d1_migrations;");
  const path = join(dir, "export.sql");
  writeFileSync(path, parts.join("\n"));
  return path;
}

function freshData(): string {
  return mkdtempSync(join(tmpdir(), "forum-import-"));
}

test("an export comes in whole, migrated, searchable, with the old files kept", async () => {
  const data = freshData();
  try {
    writeFileSync(join(data, "forum.sqlite"), "old");
    const report = await importD1(fakeExport(data), data, ROOT, quiet);
    assert.equal(report.users, 1);
    assert.equal(report.posts, 1);
    assert.equal(report.migrations, 1, "the one file the export lacked is applied");
    assert.equal(readFileSync(join(report.keptIn, "forum.sqlite"), "utf8"), "old");
    const db = new DatabaseSync(join(data, "forum.sqlite"), { readOnly: true });
    assert.equal((db.prepare("SELECT username FROM users WHERE id = 7").get() as { username: string }).username, "Pip");
    db.close();
    const search = new DatabaseSync(join(data, "search.sqlite"), { readOnly: true });
    const hits = search.prepare("SELECT rowid FROM post_search WHERE post_search MATCH 'frogs'").all();
    search.close();
    assert.equal(report.indexed, hits.length);
    assert.ok(readdirSync(data).every((name) => !name.includes(".import-")), "no staging files left behind");
  } finally {
    rmSync(data, { recursive: true, force: true });
  }
});

test("a file that isn't a forum export changes nothing", async () => {
  const data = freshData();
  try {
    writeFileSync(join(data, "forum.sqlite"), "old");
    await assert.rejects(importD1(fakeExport(data, { withLedger: false }), data, ROOT, quiet), /no d1_migrations table/);
    assert.equal(readFileSync(join(data, "forum.sqlite"), "utf8"), "old");
    assert.equal(existsSync(join(data, "before-import")), false);
    assert.ok(readdirSync(data).every((name) => !name.includes(".import-")));
  } finally {
    rmSync(data, { recursive: true, force: true });
  }
});

test("a missing file is refused", async () => {
  const data = freshData();
  try {
    await assert.rejects(importD1(join(data, "nope.sql"), data, ROOT, quiet), /no file/);
  } finally {
    rmSync(data, { recursive: true, force: true });
  }
});
