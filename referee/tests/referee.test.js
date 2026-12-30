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
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { plainWords } from "../lib/args.js";
import { applyTriage, diffRecordings } from "../lib/compare.js";
import { openDatabase } from "../lib/d1.js";
import { EPOCH_MS, setClock } from "../lib/determinism.js";
import { templatesFor } from "../lib/record.js";
import { readJsonLines, readLines, recordingId, writeLines } from "../lib/lines.js";
import { loadTriage, notBuiltYet } from "../lib/report.js";
import { totpCode } from "../lib/scripted.js";
import { featureRequests } from "../lib/features.js";
import { fieldPlaces, withSpaces, withValueAt } from "../lib/cases.js";

const recording = (extra = {}) => ({ id: "x", status: 200, headers: {}, body: { kind: "json", value: { ok: true } }, ...extra });
const paths = (a, b) => diffRecordings(recording(a), recording(b)).map((diff) => diff.path);

test("identical recordings have no differences", () => {
  assert.deepEqual(paths({}, {}), []);
});

test("order inside a CSP directive, a Vary list or an object doesn't matter", () => {
  const a = { headers: { "content-security-policy": "script-src 'self' https://a.test; img-src *", vary: "Cookie, Accept" }, body: { kind: "json", value: { a: 1, b: 2 } } };
  const b = { headers: { "content-security-policy": "img-src *; script-src https://a.test 'self'", vary: "accept, cookie" }, body: { kind: "json", value: { b: 2, a: 1 } } };
  assert.deepEqual(paths(a, b), []);
});

test("a changed status, header, field, list order and next page are each named", () => {
  assert.deepEqual(paths({}, { status: 201 }), ["status"]);
  assert.deepEqual(paths({ headers: { "cache-control": "no-store" } }, {}), ["header cache-control"]);
  assert.deepEqual(paths({}, { body: { kind: "json", value: { ok: false } } }), ["body.ok"]);
  assert.deepEqual(paths({ body: { kind: "json", value: [1, 2] } }, { body: { kind: "json", value: [2, 1] } }), ["body[0]", "body[1]"]);
  assert.deepEqual(paths({ next: { path: "/a?before=1", status: 200 } }, { next: { path: "/a?before=2", status: 200 } }), ["next page"]);
});

test("a cookie's secret value is ignored but its flags are not", () => {
  const cookie = (value, flags) => ({ headers: { "set-cookie": [`sid=${value}; ${flags}`] } });
  assert.deepEqual(paths(cookie("one", "Path=/; HttpOnly"), cookie("two", "HttpOnly; Path=/")), []);
  assert.deepEqual(paths(cookie("one", "Path=/; HttpOnly"), cookie("one", "Path=/")), ["header set-cookie sid"]);
});

test("a different write, rate limit, AI call or outbound fetch is noticed", () => {
  const row = (body) => ({ db: { posts: { added: [{ id: 1, body }], removed: [] } } });
  assert.deepEqual(paths(row("a"), row("b")), ["db posts"]);
  assert.deepEqual(paths({ rateLimits: ["WRITE 3"] }, {}), ["rate limits"]);
  assert.deepEqual(paths({}, { ai: ["model"] }), ["AI calls"]);
  assert.deepEqual(paths({ outbound: ["GET https://a.test/"] }, {}), ["outbound fetches"]);
});

test("AI jobs that run side by side may start in any order", () => {
  assert.deepEqual(paths({ ai: ["one", "two"] }, { ai: ["two", "one"] }), []);
});

test("a page's comments don't count, its words and its scripts do, apart from each other", () => {
  const page = (inside) => ({ body: { kind: "text", value: `<!DOCTYPE html>\n<title>hi</title>${inside}` } });
  assert.deepEqual(paths(page("<!-- old -->  <p>a</p>"), page(" <!-- new --><p>a</p>")), []);
  assert.deepEqual(paths(page("<p>a</p>"), page("<p>b</p>")), ["body"]);
  assert.deepEqual(paths(page('<script src="/a.js"></script>'), page('<script src="/b.js"></script>')), ["body scripts"]);
  assert.deepEqual(paths(page('<script type="application/ld+json">{"a":1}</script>'), page('<script type="application/ld+json">{"a":2}</script>')), ["body"]);
});

test("a build is recorded with the migrations it brings", () => {
  const dir = mkdtempSync(join(tmpdir(), "referee-"));
  try {
    for (const [build, files] of [["base", ["0001_a.sql"]], ["new", ["0001_a.sql", "0002_b.sql"]]]) {
      mkdirSync(join(dir, build, "migrations"), { recursive: true });
      for (const file of files) writeFileSync(join(dir, build, "migrations", file), `CREATE TABLE t${file.slice(0, 4)} (id INTEGER);`);
    }
    mkdirSync(join(dir, "templates"));
    openDatabase(join(dir, "templates", "base.sqlite")).close();
    const where = { baseDir: join(dir, "base"), templatesDir: join(dir, "templates"), outDir: join(dir, "out") };
    assert.equal(templatesFor({ ...where, buildDir: join(dir, "base") }).templatesDir, join(dir, "templates"));
    const own = templatesFor({ ...where, buildDir: join(dir, "new") });
    assert.deepEqual(own.extra, ["0002_b.sql"]);
    const sqlite = openDatabase(join(own.templatesDir, "base.sqlite"));
    assert.deepEqual(sqlite.prepare("SELECT name FROM sqlite_master").all().map((row) => row.name), ["t0002"]);
    sqlite.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("SQL's own clock is the case's clock, in queries, triggers and defaults", () => {
  const db = openDatabase(":memory:");
  const NOON = EPOCH_MS / 1000;
  db.exec(`
    CREATE TABLE t (id INTEGER PRIMARY KEY, made INTEGER DEFAULT (CAST(strftime('%s','now') AS INTEGER)), stamp TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE log (at INTEGER);
    CREATE TRIGGER t_log AFTER INSERT ON t BEGIN INSERT INTO log VALUES (unixepoch()); END;
    INSERT INTO t (id) VALUES (1);`);
  const read = (sql, ...values) => Object.values(db.prepare(sql).get(...values));
  try {
    assert.deepEqual(read("SELECT made, stamp FROM t"), [NOON, "2026-12-20 12:00:00"]);
    assert.deepEqual(read("SELECT at FROM log"), [NOON]);
    assert.deepEqual(read("SELECT strftime('%m-%d','now','-1 day'), datetime('NOW'), date(), strftime('%H:%M')"), ["12-19", "2026-12-20 12:00:00", "2026-12-20", "12:00"]);
    assert.deepEqual(read("SELECT CURRENT_DATE, CURRENT_TIME"), ["2026-12-20", "12:00:00"]);
    // A time that isn't "now" is left as it was.
    assert.deepEqual(read("SELECT strftime('%s','2020-01-02'), unixepoch(?), date(NULL), datetime(0,'unixepoch')", "2020-01-01"), ["1577923200", 1577836800, null, "1970-01-01 00:00:00"]);
    setClock(EPOCH_MS + 3600_000);
    assert.deepEqual(read("SELECT unixepoch('now')"), [NOON + 3600]);
  } finally {
    setClock(EPOCH_MS);
    db.close();
  }
});

test("triage only accepts the difference it names", () => {
  const diffs = [{ path: "body.code" }, { path: "status" }];
  const { open, accepted } = applyTriage("default|guest|GET /api/nope|1", diffs, [{ case: "/api/nope", path: "^body\\.code$", reason: "wanted" }]);
  assert.deepEqual([open.map((d) => d.path), accepted.map((d) => d.reason)], [["status"], ["wanted"]]);
});

test("a triage entry can name the values and the error code it was reviewed with", () => {
  const accepted = (entry, diff, code) => applyTriage("x", [diff], [{ case: "", path: "", reason: "r", ...entry }], code).accepted.length;
  const status = { path: "status", kind: "value", before: 200, after: 403 };
  assert.equal(accepted({ code: "staff_2fa_required" }, status, "staff_2fa_required"), 1);
  assert.equal(accepted({ code: "staff_2fa_required" }, status, "banned"), 0);
  assert.equal(accepted({ before: "^200$", after: "^403$" }, status), 1);
  assert.equal(accepted({ after: "^404$" }, status), 0);
  assert.equal(accepted({ kind: "field added" }, status), 0);
});

test("a private triage list is added to the public one, and a missing one stops the run", () => {
  const dir = mkdtempSync(join(tmpdir(), "referee-triage-"));
  try {
    const file = join(dir, "private.json");
    writeFileSync(file, JSON.stringify({ entries: [{ case: "x", path: "^status$", reason: "not public yet" }] }));
    assert.equal(loadTriage(file).length, loadTriage("").length + 1);
    assert.throws(() => loadTriage(join(dir, "gone.json")), /ENOENT/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a missing route counts as not built only when the baseline has it", () => {
  const missing = recording({ status: 404, body: { kind: "json", value: { code: "api_not_found" } } });
  const old = recording({ status: 404, body: { kind: "json", value: { error: "that API endpoint doesn't exist!" } } });
  const notFound = recording({ status: 404, body: { kind: "json", value: { error: "couldn't find that post." } } });
  assert.equal(notBuiltYet(recording(), missing), true);
  assert.equal(notBuiltYet(old, missing), false);
  assert.equal(notBuiltYet(recording(), notFound), false);
});

test("lines longer than one read chunk survive, and ids read without parsing", () => {
  const dir = mkdtempSync(join(tmpdir(), "referee-lines-"));
  try {
    const file = join(dir, "a.jsonl");
    const rows = [{ id: "a|b", text: "é".repeat(900_000) }, { id: "c", text: "short" }];
    writeLines(file, rows.map((row) => JSON.stringify(row)));
    assert.deepEqual([...readJsonLines(file)], rows);
    assert.deepEqual([...readLines(file)].map(recordingId), ["a|b", "c"]);
    writeFileSync(file, "");
    assert.deepEqual([...readLines(file)], []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("two-factor codes match RFC 6238's published SHA-1 vectors", () => {
  const secret = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"; // "12345678901234567890"
  assert.equal(totpCode(secret, 59), "287082");
  assert.equal(totpCode(secret, 1111111109), "081804");
  assert.equal(totpCode(secret, 20000000000), "353130");
});

test("each step of a feature story carries the steps before it", () => {
  const requests = featureRequests();
  const last = requests.find((r) => r.method === "DELETE" && r.path === "/api/solved?post=16" && r.viewer === "member-2");
  assert.equal(last.before.length, 5);
  assert.ok(last.before.every((earlier) => earlier.viewer && earlier.method && earlier.path));
});

test("every field of a body can be found and changed without touching the original", () => {
  const body = { title: "a", items: [{ text: "b" }, { text: "c" }], meta: { n: 1 } };
  assert.deepEqual(fieldPlaces(body), [["title"], ["items"], ["items", 0, "text"], ["meta"], ["meta", "n"]]);
  assert.deepEqual(withValueAt(body, ["items", 0, "text"], "z").items, [{ text: "z" }, { text: "c" }]);
  assert.equal(JSON.stringify(withValueAt(body, ["title"], undefined)), JSON.stringify({ items: body.items, meta: body.meta }));
  assert.equal(body.items[0].text, "b");
  assert.deepEqual(fieldPlaces(null), []);
});

test("spaces go around every text in a body, or nowhere", () => {
  assert.equal(withSpaces('{"a":"x","b":["y",1]}'), '{"a":"  x ","b":["  y ",1]}');
  assert.equal(withSpaces('{"a":1}'), null);
  assert.equal(withSpaces("not json"), null);
});

test("an option's value is never taken for the name of a run", () => {
  assert.deepEqual(plainWords(["--base", "abc123", "my-run", "--quick"]), ["my-run"]);
  assert.deepEqual(plainWords(["one", "two", "--quick"]), ["one", "two"]);
});
