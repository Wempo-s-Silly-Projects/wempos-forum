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

import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { createClient } from "@libsql/client";
import { boundDb, db, withRequestDb, wroteRow } from "../api/core/db.js";
import { LibsqlForumDb } from "../api/core/db-libsql.js";
import { PgForumDb, UnportedSqlError, sqliteToPg, toPgSql } from "../api/core/db-postgres.js";
import { ANN, forum } from "./helpers/forum.js";

async function libsql(options) {
  const handle = new LibsqlForumDb(createClient({ url: ":memory:", intMode: "number" }), options);
  await handle.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT, flag INTEGER, data BLOB);" +
    "CREATE TABLE site_settings (key TEXT PRIMARY KEY, value TEXT)");
  return handle;
}

test("libSQL run() reports changes and last_row_id like D1", async () => {
  const handle = await libsql();
  const result = await handle.prepare("INSERT INTO t (name) VALUES (?)").bind("a").run();
  assert.equal(result.success, true);
  assert.equal(result.meta.changes, 1);
  assert.equal(result.meta.last_row_id, 1);
});

test("libSQL binds booleans as 1/0 and refuses undefined", async () => {
  const handle = await libsql();
  await handle.prepare("INSERT INTO t (name, flag) VALUES (?, ?)").bind("a", true).run();
  assert.equal(await handle.prepare("SELECT flag FROM t").first("flag"), 1);
  assert.throws(() => handle.prepare("SELECT ?").bind(undefined), /D1_TYPE_ERROR/);
});

test("libSQL first(), first(column), all() and blobs match D1's shapes", async () => {
  const handle = await libsql();
  await handle.prepare("INSERT INTO t (name, data) VALUES (?, ?)").bind("a", new Uint8Array([1, 2, 3])).run();
  const row = await handle.prepare("SELECT id, name, data FROM t").first();
  assert.equal(row.name, "a");
  assert.deepEqual([...row.data], [1, 2, 3]);
  assert.equal(await handle.prepare("SELECT name FROM t WHERE id = 99").first(), null);
  assert.equal(await handle.prepare("SELECT name FROM t").first("missing"), null);
  assert.equal((await handle.prepare("SELECT * FROM t").all()).results.length, 1);
});

test("libSQL batch() is all or nothing", async () => {
  const handle = await libsql();
  await assert.rejects(handle.batch([
    handle.prepare("INSERT INTO t (id, name) VALUES (1, 'a')"),
    handle.prepare("INSERT INTO t (id, name) VALUES (1, 'dupe')"),
  ]));
  assert.equal((await handle.prepare("SELECT * FROM t").all()).results.length, 0);
  await assert.rejects(handle.batch([{ sql: "SELECT 1" }]), TypeError);
});

test("request views memoise config reads, clear on writes and roll trips up", async () => {
  const shared = await libsql();
  const view = shared.forRequest();
  const before = shared.roundTrips;
  const read = () => view.prepare("SELECT value FROM site_settings WHERE key = ?").bind("k").first("value");
  assert.equal(await read(), null);
  assert.equal(await read(), null);
  assert.equal(view.roundTrips, 1);
  await view.prepare("INSERT INTO site_settings (key, value) VALUES ('k', 'v')").run();
  assert.equal(await read(), "v");
  assert.equal(view.roundTrips, 3);
  assert.equal(shared.roundTrips - before, 3);
  await view.prepare("SELECT name FROM t").all();
  await view.prepare("SELECT name FROM t").all();
  assert.equal(view.roundTrips, 5, "only config tables are memoised");
});

test("db(env) uses D1 unless TURSO_DATABASE_URL is set; withRequestDb leaves D1 alone", () => {
  const d1 = { prepare() {} };
  assert.equal(db({ FORUM_DB: d1 }), d1);
  assert.equal(boundDb({}), null);
  assert.throws(() => db({}), /not bound/);
  const env = { FORUM_DB: d1 };
  assert.equal(withRequestDb(env), env);
  const turso = { FORUM_DB: d1, TURSO_DATABASE_URL: "http://127.0.0.1:1" };
  assert.ok(db(turso) instanceof LibsqlForumDb);
  assert.equal(db(turso), db({ ...turso }), "one client per URL");
  const perRequest = withRequestDb(turso);
  assert.equal(perRequest.TURSO_DATABASE_URL, undefined);
  assert.ok(perRequest.FORUM_DB instanceof LibsqlForumDb);
});

test("toPgSql numbers placeholders but skips strings, identifiers and comments", () => {
  assert.equal(toPgSql("SELECT ? , '?', \"a?\" -- ?\n, ? /* ? */ , ?"),
    "SELECT $1 , '?', \"a?\" -- ?\n, $2 /* ? */ , $3");
  assert.equal(toPgSql("SELECT 'it''s ?', ?"), "SELECT 'it''s ?', $1");
});

test("sqliteToPg ports the safe forms and refuses the rest loudly", () => {
  assert.deepEqual(sqliteToPg("INSERT OR IGNORE INTO t (a) VALUES (?);"),
    { text: "INSERT INTO t (a) VALUES (?) ON CONFLICT DO NOTHING RETURNING *", addedReturning: true });
  assert.equal(sqliteToPg("SELECT strftime('%s','now')").text, "SELECT CAST(EXTRACT(EPOCH FROM now()) AS bigint)");
  assert.equal(sqliteToPg("SELECT strftime('%Y-%m-%d', 'now', '-7 days')").text,
    "SELECT to_char((now() AT TIME ZONE 'UTC') + interval '-7 days', 'YYYY-MM-DD')");
  assert.equal(sqliteToPg("SELECT strftime('%H', created_at, 'unixepoch') FROM p").text,
    "SELECT to_char(to_timestamp(created_at) AT TIME ZONE 'UTC', 'HH24') FROM p");
  assert.equal(sqliteToPg("SELECT * FROM u WHERE name LIKE ? AND instr(a, b)").text,
    "SELECT * FROM u WHERE name ILIKE ? AND strpos(a, b)");
  for (const sql of ["REPLACE INTO t VALUES (1)", "SELECT json_extract(v, '$.a') FROM t", "PRAGMA foreign_keys",
    "SELECT strftime('%w', 'now')", "INSERT OR IGNORE INTO t (a) VALUES (1) ON CONFLICT DO NOTHING"]) {
    assert.throws(() => sqliteToPg(sql), UnportedSqlError, sql);
  }
});

function fakePg() {
  const queries = [];
  const target = {
    async query(text, values) {
      queries.push({ text, values });
      if (/^INSERT/i.test(text)) return { rows: [{ id: 7, a: 1 }], rowCount: 1 };
      return { rows: [{ id: 1, name: "x" }, { id: 2, name: "y" }], rowCount: 2 };
    },
  };
  return { queries, client: { ...target, transaction: (run) => run(target) } };
}

test("the Postgres driver maps results like D1", async () => {
  const { queries, client } = fakePg();
  const pg = new PgForumDb(client);
  const inserted = await pg.prepare("INSERT INTO t (a) VALUES (?)").bind(true).run();
  assert.deepEqual(queries[0], { text: "INSERT INTO t (a) VALUES ($1) RETURNING *", values: [1] });
  assert.deepEqual(inserted.results, []);
  assert.equal(inserted.meta.last_row_id, 7);
  assert.equal(await pg.prepare("SELECT name FROM t").first("name"), "x");
  assert.equal((await pg.prepare("SELECT * FROM t").all()).results.length, 2);
  assert.throws(() => pg.prepare("SELECT ?").bind(undefined), /D1_TYPE_ERROR/);
  const batch = await pg.batch([pg.prepare("SELECT 1"), pg.prepare("INSERT INTO t (a) VALUES (2)")]);
  assert.equal(batch.length, 2);
  await assert.rejects(pg.batch([{}]), TypeError);
});

test("a write whose triggers write too still counts as a hit, and a refused one doesn't", async () => {
  const { env, run, post } = await forum();
  post(1, ANN);
  post(2, ANN, { parent: 1 });
  const hide = () => db(env).prepare("UPDATE posts SET visibility = 'hidden' WHERE id = 2 AND visibility = 'public'").run();
  const hit = await hide();
  assert.ok(hit.meta.changes > 1, "the triggers' rows are in the number");
  assert.equal(wroteRow(hit), true);
  assert.equal(wroteRow(await hide()), false);
  assert.equal(run("SELECT visibility FROM posts WHERE id = 2")[0].visibility, "hidden");
});

test("nothing talks to the database binding directly", () => {
  const api = new URL("../api/", import.meta.url);
  const files = readdirSync(api, { recursive: true }).filter((file) => file.endsWith(".js") && file.replaceAll("\\", "/") !== "core/db.js");
  const sources = [new URL("../worker.js", import.meta.url), ...files.map((file) => new URL(file.replaceAll("\\", "/"), api))];
  assert.ok(sources.length > 100);
  assert.deepEqual(sources.filter((file) => /FORUM_DB\s*\??\.\s*\w/.test(readFileSync(file, "utf8"))).map(String), [], "use db(env)");
});
