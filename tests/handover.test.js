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

// The hand-over kit (handover/): envelope rules, agent refusal, and that a
// backup survives the trip to D1-ready SQL byte for byte. Runs offline.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";
import { MAX_STATEMENT_BYTES, digests, health, loadDump, snapshot, writeRemoteSql } from "../handover/bin/dump.js";
import { SECRETS, makeEnvelope, mergeDevVars, parseEnvelope, isRehearsalPath } from "../handover/bin/envelope.js";
import { ROOT, insideAgent, parseArgs } from "../handover/bin/lib.js";
import { pickSecrets, writeDevVars } from "../handover/bin/unseal.js";
import { readRecipients } from "../handover/bin/backup.js";
import { compareTables } from "../handover/bin/restore.js";

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? sourceFiles(path) : name.endsWith(".js") ? [path] : [];
  });
}

test("the envelope lists every secret the Worker reads", () => {
  const files = [...sourceFiles(join(ROOT, "api")), join(ROOT, "worker.js")];
  const read = new Set();
  for (const file of files) {
    for (const match of readFileSync(file, "utf8").matchAll(/env\.([A-Z][A-Z0-9_]*(?:SECRET|TOKEN|TOKENS|KEY|PEPPER|PASSWORD)[A-Z0-9_]*)/g)) read.add(String(match[1]));
  }
  const listed = new Set(SECRETS.map((s) => s.name));
  const missing = [...read].filter((name) => !listed.has(name));
  assert.deepEqual(missing, [], "add these to SECRETS in handover/bin/envelope.js and SECRETS.md");
  assert.ok(read.has("PASSWORD_PEPPER"));
});

test("secret tools refuse agent shells and non-terminals", () => {
  assert.match(String(insideAgent({ CLAUDECODE: "1" }, true)), /agent/);
  assert.match(String(insideAgent({ OPENCODE: "1" }, true)), /agent/);
  assert.match(String(insideAgent({}, false)), /real terminal/);
  assert.equal(insideAgent({}, true), null);
});

test("seal and unseal exit before touching anything inside an agent", () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-kit-"));
  const fake = join(dir, "real.age");
  writeFileSync(fake, "not really an envelope");
  for (const [script, args] of [["seal.js", ["--out", join(dir, "x.age")]], ["unseal.js", [fake, "--names"]]]) {
    const run = spawnSync(process.execPath, [join(ROOT, "handover", "bin", script), ...args], { env: { ...process.env, CLAUDECODE: "1" }, encoding: "utf8" });
    assert.equal(run.status, 1, script);
    assert.match(run.stderr, /refusing/, script);
  }
});

test("envelopes round-trip, reject unknown names, and merge into .dev.vars", () => {
  const env = makeEnvelope({ PASSWORD_PEPPER: "p".repeat(64), RELAY_TOKEN: "" }, "notes", true, new Date("2026-12-26T00:00:00Z"));
  assert.deepEqual(Object.keys(env.secrets), ["PASSWORD_PEPPER"]);
  assert.deepEqual(parseEnvelope(JSON.stringify(env)), env);
  assert.throws(() => makeEnvelope({ NOT_A_SECRET: "x" }, "", false), /unknown secret/);
  assert.throws(() => parseEnvelope("{\"kind\":\"other\",\"secrets\":{}}"), /isn't a forum envelope/);
  assert.equal(mergeDevVars("CAPTCHA=off\nPASSWORD_PEPPER=old\n", { PASSWORD_PEPPER: "new" }), "CAPTCHA=off\nPASSWORD_PEPPER=new\n");
  assert.throws(() => mergeDevVars("", { PASSWORD_PEPPER: "a\nb" }), /line break/);
  assert.ok(isRehearsalPath("x.rehearsal.age") && !isRehearsalPath("x.age"));
});

test("writing secrets into .dev.vars replaces old values and locks the file down", () => {
  const path = join(mkdtempSync(join(tmpdir(), "handover-vars-")), ".dev.vars");
  writeDevVars(path, { PASSWORD_PEPPER: "a-much-longer-first-value" });
  assert.equal(readFileSync(path, "utf8"), "CAPTCHA=off\nPASSWORD_PEPPER=a-much-longer-first-value\n");
  chmodSync(path, 0o644);
  writeDevVars(path, { PASSWORD_PEPPER: "new" });
  assert.equal(readFileSync(path, "utf8"), "CAPTCHA=off\nPASSWORD_PEPPER=new\n");
  assert.equal(statSync(path).mode & 0o777, 0o600);
});

test("--only picks one secret and refuses one the envelope doesn't hold", () => {
  const secrets = { PASSWORD_PEPPER: "a", RELAY_TOKEN: "b" };
  assert.deepEqual(pickSecrets(secrets), secrets);
  assert.deepEqual(pickSecrets(secrets, "PASSWORD_PEPPER"), { PASSWORD_PEPPER: "a" });
  assert.throws(() => pickSecrets(secrets, "AUTOMOD_KEY"), /isn't in this envelope/);
  assert.throws(() => pickSecrets(secrets, true), /name a secret/);
});

test("recipient files keep only public keys", () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-kit-"));
  const file = join(dir, "r.txt");
  const key = "age1" + "q".repeat(58);
  const longKey = "age1pq1" + "q".repeat(1952);
  writeFileSync(file, "# comment\n" + key + "\n" + longKey + "\nage1pq1tooshort\nAGE-SECRET-KEY-1NOPE\nAGE-SECRET-KEY-PQ-1NOPE\n");
  assert.deepEqual(readRecipients(file), [key, longKey]);
  assert.deepEqual(parseArgs(["a", "--x", "1", "--y", "--z=2"]).rest, ["a"]);
});

function sampleDb(path) {
  const db = new DatabaseSync(path);
  db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL)");
  db.exec("CREATE TABLE posts (id INTEGER PRIMARY KEY AUTOINCREMENT, author_id INTEGER NOT NULL REFERENCES users(id), body TEXT)");
  db.exec("CREATE TABLE chunks (post_id INTEGER NOT NULL REFERENCES posts(id), part INTEGER NOT NULL, data BLOB, PRIMARY KEY (post_id, part))");
  db.exec("CREATE TABLE loose (note TEXT)");
  db.exec("CREATE INDEX posts_author ON posts(author_id)");
  db.exec("CREATE TRIGGER posts_touch AFTER INSERT ON posts BEGIN INSERT INTO loose(note) VALUES ('fired'); END");
  db.prepare("INSERT INTO users VALUES (?, ?)").run(1, "wempo 'the owner'");
  db.prepare("INSERT INTO posts(author_id, body) VALUES (?, ?)").run(1, "hi\nthere ".repeat(30_000));
  db.prepare("INSERT INTO chunks VALUES (?, ?, ?)").run(1, 0, new Uint8Array(250_000).map((_, i) => i % 251));
  db.prepare("INSERT INTO loose VALUES (?)").run("ünïcode ✓ 👑");
  db.close();
}

test("a copy written as D1-ready SQL rebuilds the same data with foreign keys on", () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-kit-"));
  const original = join(dir, "a.sqlite");
  sampleDb(original);
  const sql = join(dir, "d1.sql");
  const made = writeRemoteSql(original, sql);
  assert.equal(made.split, 2);
  const text = readFileSync(sql, "utf8");
  for (const line of text.split("\n")) assert.ok(Buffer.byteLength(line) < MAX_STATEMENT_BYTES + 1000);
  const rebuilt = join(dir, "b.sqlite");
  const db = new DatabaseSync(rebuilt);
  db.exec(text);
  db.close();
  assert.deepEqual(digests(rebuilt), digests(original));
  assert.equal(health(rebuilt).foreignKeyProblems, 0);
  assert.equal(snapshot(rebuilt).tables.loose, 2, "the trigger must not fire while rows are restored");
});

test("a D1 export with child rows before their parent table still loads", () => {
  const dir = mkdtempSync(join(tmpdir(), "wf-kit-"));
  const dump = join(dir, "dump.sql");
  writeFileSync(dump, [
    "PRAGMA defer_foreign_keys=TRUE;",
    "CREATE TABLE kids (id INTEGER PRIMARY KEY, mom INTEGER REFERENCES moms(id));",
    "INSERT INTO \"kids\" (\"id\",\"mom\") VALUES(1,1);",
    "CREATE TABLE moms (id INTEGER PRIMARY KEY);",
    "INSERT INTO \"moms\" (\"id\") VALUES(1);",
    "CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT);",
    "INSERT INTO \"d1_migrations\" (\"id\",\"name\") VALUES(1,'0001_init.sql');",
  ].join("\n"));
  const db = join(dir, "x.sqlite");
  loadDump(dump, db);
  const snap = snapshot(db);
  assert.equal(snap.lastMigration, "0001_init.sql");
  assert.deepEqual(compareTables({ kids: 1, moms: 1 }, snap), []);
  assert.deepEqual(compareTables({ kids: 2 }, snap), ["kids: expected 2, got 1"]);
  assert.equal(health(db).foreignKeyProblems, 0);
});

// A temp folder holds a decrypted copy of everyone's data, so it has to go
// however the command ends: a refusal, a crash or Ctrl+C.
for (const [how, ending] of [
  ["a refused restore", "fail('no');"],
  ["a crash", "throw new TypeError('boom');"],
  ["Ctrl+C", "process.kill(process.pid, 'SIGINT'); await new Promise((r) => setTimeout(r, 5000));"],
]) {
  test(how + " leaves no decrypted data behind, and files are owner-only", () => {
    const tmp = mkdtempSync(join(tmpdir(), "wf-test-tmp-"));
    const kept = join(tmp, "kept.txt");
    const lib = JSON.stringify(pathToFileURL(join(ROOT, "handover", "bin", "lib.js")).href);
    const code = "import { fail, main, tempDir } from " + lib + "; import { writeFileSync } from 'node:fs';"
      + "await main(async () => { const d = tempDir('wf-restore-'); writeFileSync(d + '/forum.sqlite', 'x'); writeFileSync(" + JSON.stringify(kept) + ", 'x'); " + ending + " });";
    const result = spawnSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8", env: { ...process.env, TMPDIR: tmp } });
    assert.notEqual(result.status, 0);
    assert.deepEqual(readdirSync(tmp), ["kept.txt"], result.stderr);
    assert.equal(statSync(kept).mode & 0o077, 0);
  });
}
