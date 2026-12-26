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

// The expand-then-contract rules, statement by statement and on the forum's
// own migrations.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { statements, tokenize } from "../../scripts/release/gate/sql-tokens.ts";
import { isBlocking, lintMigrations, type Finding, type MigrationFile } from "../../scripts/release/migration-rules.ts";

const SHIPPED: MigrationFile = {
  name: "0001.sql",
  sql: `CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT);
    CREATE TABLE posts (id INTEGER PRIMARY KEY, author_id INTEGER REFERENCES users(id) ON DELETE CASCADE, body TEXT);
    CREATE INDEX idx_posts_author ON posts(author_id);
    CREATE TRIGGER keep_count AFTER INSERT ON posts BEGIN SELECT 1; END;`,
};

function lint(sql: string, live: readonly string[] = []): Promise<readonly Finding[]> {
  return lintMigrations([{ name: "0002.sql", sql }], { shipped: [SHIPPED], isLive: (ref) => Promise.resolve(live.includes(ref)) });
}

// The last statement's verdict: "level rule".
async function last(sql: string): Promise<string> {
  const finding = (await lint(sql)).at(-1);
  return `${finding?.level} ${finding?.rule}`;
}

const NEW_TABLE = "CREATE TABLE moods (id INTEGER PRIMARY KEY, post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE);";
const NEW_COLUMN = "ALTER TABLE posts ADD COLUMN mood TEXT;";

const CASES: readonly (readonly [string, string])[] = [
  // Additions
  [NEW_TABLE, "safe create-table"],
  ["CREATE TABLE IF NOT EXISTS main.\"Moods\" (id INTEGER)", "safe create-table"],
  ["CREATE VIRTUAL TABLE words USING fts5(body)", "safe create-table"],
  ["CREATE INDEX idx_a ON posts(body)", "safe create-index"],
  [NEW_COLUMN, "safe add-column"],
  ["ALTER TABLE posts ADD mood INTEGER NOT NULL DEFAULT 0 CHECK (mood IN (0, 1))", "safe add-column"],
  ["ALTER TABLE posts ADD COLUMN mood TEXT CHECK (mood IS NULL OR length(mood) <= 9)", "safe add-column"],
  [`${NEW_TABLE} INSERT INTO moods (id) VALUES (1)`, "safe fill-new"],
  [`${NEW_TABLE} INSERT OR REPLACE INTO moods (id) SELECT id FROM posts WHERE true ON CONFLICT DO UPDATE SET id = 1`, "safe fill-new"],
  [`${NEW_TABLE} DELETE FROM moods`, "safe fill-new"],
  [`${NEW_TABLE} UPDATE moods SET id = 2`, "safe fill-new"],
  [`${NEW_TABLE} CREATE UNIQUE INDEX u ON moods(post_id)`, "safe create-index"],
  [`${NEW_TABLE} ALTER TABLE moods RENAME TO feelings; INSERT INTO feelings (id) VALUES (1)`, "safe fill-new"],
  [`${NEW_TABLE} DROP TABLE moods`, "safe drop-new"],
  [`${NEW_COLUMN} CREATE UNIQUE INDEX u ON posts(author_id, mood)`, "safe create-index"],
  [`${NEW_COLUMN} CREATE TRIGGER t BEFORE UPDATE OF mood ON posts BEGIN SELECT RAISE(ABORT, 'no'); END`, "safe create-trigger"],
  [`${NEW_TABLE} CREATE TRIGGER t AFTER DELETE ON moods BEGIN SELECT RAISE(ABORT, 'no'); END`, "safe create-trigger"],
  ["PRAGMA defer_foreign_keys = ON", "safe pragma"],
  ["SELECT 1", "safe read"],
  ["CREATE VIEW v AS SELECT id FROM posts", "safe create-view"],
  // Fine with a second look
  ["CREATE TABLE IF NOT EXISTS posts (id INTEGER)", "warning table-exists"],
  ["CREATE TABLE notes (id INTEGER, post_id INTEGER REFERENCES posts(id), n INTEGER REFERENCES users(id) ON DELETE CASCADE)", "warning blocks-deletes"],
  ["CREATE TRIGGER t AFTER DELETE ON posts BEGIN DELETE FROM users WHERE id = OLD.id; END", "warning trigger"],
  ["DROP TRIGGER keep_count; CREATE TRIGGER keep_count AFTER INSERT ON posts BEGIN SELECT 2; END", "warning trigger"],
  ["INSERT INTO users (id) VALUES (1)", "warning add-rows"],
  ["INSERT INTO users (id) VALUES (1) ON CONFLICT (id) DO UPDATE SET name = ''", "warning change-rows"],
  ["UPDATE posts SET body = '' WHERE id = 1", "warning change-rows"],
  ["DELETE FROM posts WHERE author_id IS NULL", "warning delete-rows"],
  ["WITH x AS (SELECT 1 AS id WHERE 1) DELETE FROM posts WHERE id IN (SELECT id FROM x)", "warning delete-rows"],
  [`${NEW_COLUMN} UPDATE posts SET mood = lower(body)`, "warning backfill"],
  // What old code can't live with
  ["DROP TABLE posts", "unsafe drop-table"],
  ["drop table if exists [Posts]", "unsafe drop-table"],
  ["DROP TABLE never_seen", "unsafe drop-table"],
  ["ALTER TABLE posts DROP COLUMN body", "unsafe drop-column"],
  ["ALTER TABLE `posts` DROP body", "unsafe drop-column"],
  ["ALTER TABLE posts RENAME TO threads", "unsafe rename-table"],
  ["ALTER TABLE posts RENAME COLUMN body TO text", "unsafe rename-column"],
  ["ALTER TABLE posts RENAME TO posts_old; CREATE TABLE posts (id INTEGER)", "unsafe table-exists"],
  ["CREATE TABLE p2 (id INTEGER); DROP TABLE posts; ALTER TABLE p2 RENAME TO posts", "unsafe rebuild-table"],
  ["DROP TABLE posts; CREATE TABLE posts (id INTEGER); DELETE FROM posts", "unsafe delete-all"],
  [`${NEW_COLUMN} ALTER TABLE posts DROP COLUMN body; ALTER TABLE posts RENAME COLUMN mood TO body`, "unsafe replace-column"],
  ["ALTER TABLE posts ADD COLUMN mood TEXT NOT NULL", "unsafe required-column"],
  ["ALTER TABLE posts ADD COLUMN mood TEXT NOT /* DEFAULT 1 */ NULL DEFAULT NULL", "unsafe required-column"],
  ["ALTER TABLE posts ADD COLUMN mood TEXT CHECK (mood IS NOT NULL OR body <> '')", "unsafe wide-check"],
  ["ALTER TABLE posts ADD COLUMN mood TEXT UNIQUE", "unsafe unique-column"],
  ["CREATE UNIQUE INDEX u ON posts(author_id)", "unsafe unique-index"],
  ["ALTER TABLE posts ADD COLUMN mood TEXT DEFAULT 'ok'; CREATE UNIQUE INDEX u ON posts(mood)", "unsafe unique-index"],
  [`${NEW_COLUMN} CREATE UNIQUE INDEX u ON posts(ifnull(mood, ''))`, "unsafe unique-index"],
  ["CREATE TRIGGER t BEFORE INSERT ON posts WHEN NEW.id > 1 BEGIN SELECT RAISE(IGNORE); END", "unsafe trigger-refuses"],
  ["DROP TRIGGER keep_count", "unsafe drop-trigger"],
  ["DROP INDEX idx_posts_author", "unsafe drop-index"],
  ["DELETE FROM posts", "unsafe delete-all"],
  ["DELETE FROM posts WHERE 1 = 1", "unsafe delete-all"],
  ["DELETE FROM posts -- WHERE id = 1", "unsafe delete-all"],
  ["UPDATE posts SET body = 'WHERE id = 1'", "unsafe update-all"],
  ["UPDATE posts SET body = (SELECT name FROM users WHERE id = 1)", "unsafe update-all"],
  [`${NEW_COLUMN} UPDATE posts SET mood = 1, body = ''`, "unsafe update-all"],
  ["WITH x AS (SELECT 1) UPDATE posts SET body = ''", "unsafe update-all"],
  ["REPLACE INTO users (id) VALUES (1)", "unsafe replace-rows"],
  ["INSERT OR REPLACE INTO users (id) VALUES (1)", "unsafe replace-rows"],
  // Unknown is a no
  ["VACUUM", "unsafe unknown"],
  ["PRAGMA writable_schema = ON", "unsafe unknown"],
  ["ALTER TABLE posts ALTER COLUMN body SET NOT NULL", "unsafe unknown"],
  ["ALTER TABLE posts ADD CONSTRAINT c CHECK (id > 1)", "unsafe unknown"],
  ["SELECT 'never closed", "unsafe unreadable"],
  ["CREATE TRIGGER t AFTER INSERT ON posts BEGIN SELECT 1;", "unsafe unreadable"],
];
for (const [sql, expected] of CASES) test(`${expected}: ${sql}`, async () => assert.equal(await last(sql), expected));

test("comments, strings and names never start a statement", async () => {
  const sql = `-- DROP TABLE posts;
    /* DROP TABLE posts; */
    CREATE TABLE "a;b" (x TEXT DEFAULT 'it''s; DROP TABLE posts;', [y;z] TEXT, \`q\`\`;\` TEXT);`;
  assert.deepEqual((await lint(sql)).map(({ level, line }) => [level, line]), [["safe", 3]]);
});

test("a trigger is one statement, CASE and END columns included", () => {
  const sql = `CREATE TEMP TRIGGER t AFTER UPDATE ON posts WHEN CASE WHEN NEW.id THEN 1 ELSE 0 END BEGIN
      UPDATE posts SET body = CASE WHEN 1 THEN CASE 1 WHEN 1 THEN 'END;' END ELSE NEW.end END WHERE id = 1;
      DELETE FROM users WHERE id = 1; END; SELECT 1;`;
  assert.equal(statements(sql).length, 2);
});

test("a contract comment covers its file, and only once its commit is live", async () => {
  const drop = "ALTER TABLE posts DROP COLUMN body;";
  const comment = "-- release: contract after 1a2b3c4d (nothing reads body)";
  assert.deepEqual((await lint(`${comment}\n${drop}`, ["1a2b3c4d"])).map(({ level }) => level), ["contract"]);
  assert.deepEqual((await lint(`${comment}\n${drop}`)).map(({ rule }) => rule), ["contract-too-early", "drop-column"]);
  assert.ok((await lint(`-- release: contract\n${drop}`, ["contract"])).some(({ rule }) => rule === "release-comment"));
  assert.ok((await lint(`SELECT '\n-- release: contract after 1a2b3c4d\n';${drop}`, ["1a2b3c4d"])).some(isBlocking), "a string isn't a comment");
  assert.ok((await lint(`${comment}\nVACUUM;`, ["1a2b3c4d"])).some(isBlocking), "unknown stays unknown");
  const next = await lintMigrations([{ name: "2", sql: `${comment}\nSELECT 1;` }, { name: "3", sql: drop }], { shipped: [SHIPPED], isLive: () => Promise.resolve(true) });
  assert.ok(next.some(isBlocking), "another file needs its own comment");
});

test("new things stay new across the files of one release", async () => {
  const files = [{ name: "2", sql: NEW_TABLE }, { name: "3", sql: "DROP TABLE moods;" }];
  assert.ok(!(await lintMigrations(files, { shipped: [SHIPPED], isLive: () => Promise.resolve(false) })).some(isBlocking));
});

const FOLDER = new URL("../../migrations/", import.meta.url);
const OURS = readdirSync(FOLDER).filter((name) => name.endsWith(".sql")).sort()
  .map((name) => ({ name, sql: readFileSync(new URL(name, FOLDER), "utf8") }));

test("SQLite accepts every one of our migrations cut up our way", () => {
  const db = new DatabaseSync(":memory:");
  for (const { name, sql } of OURS) {
    db.exec("BEGIN");
    for (const { tokens, line } of statements(sql)) {
      const text = sql.slice(tokens[0]?.start, tokens.at(-1)?.end);
      // prepare() refuses text with a second statement cut short in it.
      assert.doesNotThrow(() => db.prepare(text).run(), `${name}:${line}`);
    }
    db.exec("COMMIT");
  }
  assert.ok(tokenize(OURS.map(({ sql }) => sql).join("\n")).every(({ kind }) => kind !== "broken"));
  db.close();
});

test("the rules know every statement in our migrations", async () => {
  for (const [at, file] of OURS.entries()) {
    const findings = await lintMigrations([file], { shipped: OURS.slice(0, at), isLive: () => Promise.resolve(false) });
    assert.deepEqual(findings.filter(({ rule }) => rule === "unknown" || rule === "unreadable"), [], file.name);
  }
});

test("our known drops, rebuilds and refusing triggers are caught", async () => {
  for (const name of ["0039_auto_mod_removal", "0100_moderation_v4", "0103_drop_altcha_spent", "0125_posts_body_no_max", "0129_take_it_down"]) {
    const at = OURS.findIndex((file) => file.name === `${name}.sql`);
    const file = OURS[at];
    assert.ok(file, name);
    const findings = await lintMigrations([file], { shipped: OURS.slice(0, at), isLive: () => Promise.resolve(false) });
    assert.ok(findings.some(isBlocking), name);
  }
});
