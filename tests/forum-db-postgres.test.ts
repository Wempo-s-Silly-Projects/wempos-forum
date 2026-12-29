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
import { PgForumDb, sqliteToPg, toPgSql, UnportedSqlError } from "../api/core/forum-db-postgres.ts";
import type { PgClient, PgQueryable, PgQueryResult } from "../api/core/forum-db-postgres.ts";

interface Call { readonly text: string; readonly values: unknown[]; readonly inTx: boolean }

function fakeClient(rows: Record<string, unknown>[] = [], failOn = ""): { client: PgClient; calls: Call[]; log: string[] } {
  const calls: Call[] = [];
  const log: string[] = [];
  const make = (inTx: boolean): PgQueryable => ({
    async query(text, values): Promise<PgQueryResult> {
      calls.push({ text, values, inTx });
      if (failOn !== "" && text.includes(failOn)) throw new Error("boom");
      return { rows, rowCount: rows.length };
    },
  });
  const client: PgClient = {
    ...make(false),
    async transaction(run) {
      log.push("BEGIN");
      try {
        const out = await run(make(true));
        log.push("COMMIT");
        return out;
      } catch (error) {
        log.push("ROLLBACK");
        throw error;
      }
    },
  };
  return { client, calls, log };
}

test("toPgSql numbers ? placeholders in order", () => {
  assert.equal(toPgSql("SELECT * FROM t WHERE a = ? AND b = ?"), "SELECT * FROM t WHERE a = $1 AND b = $2");
});

test("toPgSql leaves ? inside strings, identifiers and comments alone", () => {
  const sql = "SELECT 'what?', \"col?\" FROM t -- really?\nWHERE a = ? /* ? */ AND b = 'it''s ?' AND c = ?";
  assert.equal(
    toPgSql(sql),
    "SELECT 'what?', \"col?\" FROM t -- really?\nWHERE a = $1 /* ? */ AND b = 'it''s ?' AND c = $2",
  );
});

test("first() returns the row, a single column, or null", async () => {
  const { client } = fakeClient([{ id: 7, name: "wempo" }]);
  const db = new PgForumDb(client);
  assert.deepEqual(await db.prepare("SELECT id, name FROM users WHERE id = ?").bind(7).first(), { id: 7, name: "wempo" });
  assert.equal(await db.prepare("SELECT id, name FROM users WHERE id = ?").bind(7).first("name"), "wempo");
  const empty = new PgForumDb(fakeClient([]).client);
  assert.equal(await empty.prepare("SELECT 1 WHERE false").first(), null);
});

test("run() reports changes and the id of a RETURNING row", async () => {
  const { client } = fakeClient([{ id: 41 }]);
  const result = await new PgForumDb(client).prepare("INSERT INTO t (a) VALUES (?) RETURNING id").bind("x").run();
  assert.equal(result.meta.changes, 1);
  assert.equal(result.meta.last_row_id, 41);
});

test("bind() copies like D1: booleans become 1/0 and undefined throws", async () => {
  const { client, calls } = fakeClient();
  const db = new PgForumDb(client);
  await db.prepare("UPDATE t SET a = ?").bind(true).run();
  assert.deepEqual(calls[0]?.values, [1]);
  assert.throws(() => db.prepare("UPDATE t SET a = ?").bind(undefined), /D1_TYPE_ERROR/);
});

test("batch() runs every statement in one transaction", async () => {
  const { client, calls, log } = fakeClient();
  const db = new PgForumDb(client);
  const results = await db.batch([db.prepare("INSERT INTO a VALUES (?)").bind(1), db.prepare("INSERT INTO b VALUES (?)").bind(2)]);
  assert.equal(results.length, 2);
  assert.deepEqual(log, ["BEGIN", "COMMIT"]);
  assert.ok(calls.every((call) => call.inTx));
});

test("batch() rolls back when a statement fails", async () => {
  const { client, log } = fakeClient([], "INSERT INTO b");
  const db = new PgForumDb(client);
  await assert.rejects(db.batch([db.prepare("INSERT INTO a VALUES (?)").bind(1), db.prepare("INSERT INTO b VALUES (?)").bind(2)]), /boom/);
  assert.deepEqual(log, ["BEGIN", "ROLLBACK"]);
});

test("sqliteToPg ports the mechanical SQLite forms", () => {
  const cases: readonly (readonly [string, string])[] = [
    ["SELECT strftime('%s','now')", "SELECT CAST(EXTRACT(EPOCH FROM now()) AS bigint)"],
    ["SELECT strftime('%m-%d','now')", "SELECT to_char((now() AT TIME ZONE 'UTC'), 'MM-DD')"],
    ["SELECT strftime('%m-%d','now','-1 day')", "SELECT to_char((now() AT TIME ZONE 'UTC') + interval '-1 day', 'MM-DD')"],
    ["SELECT strftime('%Y', u.created_at, 'unixepoch') FROM users u", "SELECT to_char(to_timestamp(u.created_at) AT TIME ZONE 'UTC', 'YYYY') FROM users u"],
    ["SELECT instr(body, ?) FROM posts", "SELECT strpos(body, ?) FROM posts"],
    ["SELECT key FROM s WHERE key LIKE 'setting.%'", "SELECT key FROM s WHERE key ILIKE 'setting.%'"],
  ];
  for (const [input, expected] of cases) assert.equal(sqliteToPg(input).text, expected);
});

test("sqliteToPg drops SQLite's INDEXED BY planner hint (same rows, no Postgres twin)", () => {
  assert.equal(
    sqliteToPg("SELECT p.id FROM posts p INDEXED BY idx_posts_activity JOIN users u ON u.id = p.author_id").text,
    "SELECT p.id FROM posts p JOIN users u ON u.id = p.author_id",
  );
});

test("sqliteToPg turns INSERT OR IGNORE into ON CONFLICT DO NOTHING, before RETURNING", () => {
  assert.equal(sqliteToPg("INSERT OR IGNORE INTO t (a) VALUES (?);").text, "INSERT INTO t (a) VALUES (?) ON CONFLICT DO NOTHING RETURNING *");
  assert.equal(sqliteToPg("INSERT OR IGNORE INTO t (a) VALUES (?) RETURNING a").text, "INSERT INTO t (a) VALUES (?) ON CONFLICT DO NOTHING RETURNING a");
});

test("sqliteToPg asks every plain INSERT for its row, and says so", () => {
  assert.deepEqual(sqliteToPg("INSERT INTO t (a) VALUES (?)"), { text: "INSERT INTO t (a) VALUES (?) RETURNING *", addedReturning: true });
  assert.deepEqual(sqliteToPg("INSERT INTO t (a) VALUES (?) RETURNING id"), { text: "INSERT INTO t (a) VALUES (?) RETURNING id", addedReturning: false });
  assert.equal(sqliteToPg("UPDATE t SET a = 1").addedReturning, false);
});

test("sqliteToPg refuses SQLite-only SQL it can't port safely", () => {
  for (const sql of [
    "INSERT OR REPLACE INTO t VALUES (1)",
    "SELECT value FROM json_each(?)",
    "SELECT json_extract(meta, '$.a') FROM t",
    "SELECT * FROM u WHERE name = ? COLLATE NOCASE",
    "SELECT rowid FROM t",
    "SELECT changes()",
    "SELECT * FROM posts_fts WHERE posts_fts MATCH ?",
    "SELECT strftime('%W','now')",
  ]) {
    assert.throws(() => sqliteToPg(sql), UnportedSqlError, sql);
  }
});

test("an INSERT hides the rows it only fetched for last_row_id", async () => {
  const { client, calls } = fakeClient([{ id: 9, a: "x" }]);
  const result = await new PgForumDb(client).prepare("INSERT INTO t (a) VALUES (?)").bind("x").run();
  assert.equal(calls[0]?.text, "INSERT INTO t (a) VALUES ($1) RETURNING *");
  assert.deepEqual(result.results, []);
  assert.equal(result.meta.last_row_id, 9);
});
