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

// Old-forum backups end to end: the browser half (upload-run.js) reads each
// kind of backup and sends pieces to the real owner routes, the cron tick
// writes them, and the count law holds: every post is imported or listed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { copyBlock, tarArchive } from "./fixtures/import-discourse/helpers.js";
import { runUpload } from "../public/js/import-readers/upload-run.js";
import { missingAsCsv } from "../public/js/shared/csv.js";
import { readPackedText } from "../public/js/shared/packed-rows.js";
import { encodeImageFrame, decodeImageFrame, stageImageNumber } from "../public/js/import-readers/upload-format.js";
import { linesToBatch, oldSiteHost, oldForumPictures } from "../api/import/staged.js";
import { runImportTick } from "../api/import/tick.js";
import { forumOrigin, runImport } from "../scripts/import-run.js";
import { forgetOwnerConfig } from "../api/core/owner-config.js";
import { inspectImageUpload } from "../api/core/images.js";
import { sha256Hex } from "../api/core/crypto.js";
import { ORIGIN, call, fileOf, makeEnv, seedUser, send, session } from "./helpers/import.js";

const NOW = Date.UTC(2026, 11, 26, 12, 0, 0);
const CONSENT = { ownerOfForum: true, membersTold: true };
/** The small test backups have no list of add-ons, and nothing hidden by one. */
const VOUCHED = ["*"];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const SHA = "a".repeat(40);
const PICTURE = "uploads/default/original/1X/" + SHA + ".png";
const fixture = (path) => readFileSync(new URL("./fixtures/" + path, import.meta.url));

function discourseBackup() {
  const at = "2024-03-01 09:00:00";
  const sql = [
    copyBlock("posts", ["id", "user_id", "topic_id", "post_number", "raw", "cooked", "created_at", "updated_at", "reply_to_post_number", "deleted_at", "hidden", "post_type"], [
      [1000, 1, 100, 1, "hello <img src=\"/" + PICTURE + "\">", "<p>hello <img src=\"/" + PICTURE + "\"></p>", at, at, null, null, false, 1],
      [1001, 2, 100, 2, "same picture <img src=\"/" + PICTURE + "\">", "<p>same picture <img src=\"/" + PICTURE + "\"></p>", at, at, null, null, false, 1],
      [1002, 2, 100, 3, "gone", "", at, at, null, at, false, 1],
    ]),
    copyBlock("categories", ["id", "name", "slug", "parent_category_id", "read_restricted"], [[10, "General", "general", null, false]]),
    copyBlock("site_settings", ["id", "name", "data_type", "value"], [[1, "title", 1, "Test"]]),
    copyBlock("topics", ["id", "title", "slug", "category_id", "archetype", "visible", "deleted_at", "pinned_at"], [[100, "Hello", "hello", 10, "regular", true, null, null]]),
    copyBlock("uploads", ["id", "user_id", "original_filename", "filesize", "url", "sha1", "extension"], [[1, 1, "cat.png", PNG.length, "/" + PICTURE, SHA, "png"]]),
    copyBlock("users", ["id", "username", "name", "created_at", "staged", "active"], [[1, "alice", "Alice", at, false, true], [2, "bob", null, at, false, true]]),
  ].join("");
  return gzipSync(tarArchive([{ name: "dump.sql.gz", data: gzipSync(Buffer.from(sql)) }, { name: PICTURE, data: PNG }]));
}

async function world() {
  const env = makeEnv();
  const owner = await session(env, seedUser(env, { username: "owner", role: "admin" }));
  const puts = [];
  const read = async (res) => {
    const body = await res.json();
    if (!res.ok) throw Object.assign(new Error(JSON.stringify(body)), { status: res.status });
    return body;
  };
  const io = {
    json: async (path, body) => read(await call(env, path, { method: "POST", as: owner, body })),
    put: async (path, bytes) => {
      puts.push(path);
      return read(await call(env, path, { method: "PUT", as: owner, body: Uint8Array.from(bytes) }));
    },
    sleep: async () => {},
  };
  return { env, owner, io, puts };
}

const row = (env, sql, ...binds) => env.FORUM_DB.database.prepare(sql).get(...binds);
const count = (env, sql, ...binds) => Number(row(env, sql, ...binds).n);
const jobStatus = (env) => String(row(env, "SELECT status FROM import_jobs ORDER BY id DESC LIMIT 1").status);

async function tickUntilDone(env, fetchImpl = async () => new Response("no", { status: 404 })) {
  for (let i = 0; i < 40; i += 1) {
    await runImportTick(env, NOW, { fetchImpl, sleep: async () => {} });
    if (jobStatus(env) === "done") return;
  }
  throw new Error("never done: " + JSON.stringify(row(env, "SELECT status, last_error, runner_json FROM import_jobs ORDER BY id DESC LIMIT 1")));
}

const BACKUPS = [
  ["phpbb", "phpBB 3.0", () => fixture("import-forums/phpbb30-mysqldump.sql")],
  ["phpbb", "phpBB 3.3", () => fixture("import-forums/phpbb33-backup.sql")],
  ["phpbb", "phpBB 3.3 gzipped", () => gzipSync(fixture("import-forums/phpbb33-backup.sql"))],
  ["xenforo", "XenForo 2", () => fixture("import-forums/xenforo2-phpmyadmin.sql")],
  ["mybb", "MyBB 1.8", () => fixture("import-mybb/mybb18-phpmyadmin.sql")],
  ["flarum", "Flarum 1", () => fixture("import-flarum/flarum1-mysqldump.sql")],
  ["flarum", "Flarum 2", () => fixture("import-flarum/flarum2-phpmyadmin.sql")],
  ["discourse", "Discourse", discourseBackup],
];

const CLOSED_TOPICS = { "MyBB 1.8": 1, "Flarum 1": 1 };

for (const [source, label, bytes] of BACKUPS) {
  test(label + " backup: uploaded, imported, nothing lost, staging emptied", async () => {
    const { env, io } = await world();
    let last = { posts: 0, missing: 0 };
    const out = await runUpload(fileOf(bytes()), { source, communityName: "Old Place", oldSiteUrl: "https://old.example.com/", consent: CONSENT, harmlessAddons: VOUCHED, sampleMatches: true }, io, (p) => { last = p; });
    assert.equal(jobStatus(env), "scanned", "waits for the owner's go");
    assert.equal(count(env, "SELECT COUNT(*) AS n FROM import_posts"), 0, "nothing written before go");
    await io.json("/api/admin/import/go", {});
    await tickUntilDone(env);
    const imported = count(env, "SELECT COUNT(*) AS n FROM import_posts WHERE job_id = ?", out.jobId);
    assert.ok(imported > 0);
    assert.equal(imported, last.posts, "every post the browser counted is in");
    assert.ok(count(env, "SELECT COUNT(*) AS n FROM import_missing WHERE job_id = ?", out.jobId) >= last.missing, "everything the reader listed is listed");
    assert.ok(count(env, "SELECT COUNT(*) AS n FROM import_topics WHERE job_id = ?", out.jobId) > 0, "old topic ids are kept for redirects");
    assert.equal(count(env, "SELECT COUNT(*) AS n FROM thread_locks"), CLOSED_TOPICS[label] ?? 0, "closed topics are closed here too");
    assert.equal(count(env, "SELECT COUNT(*) AS n FROM import_stage"), 0, "staged pieces are gone");
  });
}

test("Discourse pictures travel with the backup; one used twice goes up once", async () => {
  const { env, io, puts } = await world();
  await runUpload(fileOf(discourseBackup()), { source: "discourse", communityName: "Old Place", consent: CONSENT, harmlessAddons: VOUCHED, sampleMatches: true }, io);
  assert.equal(puts.filter((path) => path.includes("kind=image")).length, 1);
  await io.json("/api/admin/import/go", {});
  await tickUntilDone(env);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM attachments"), 2);
});

test("a picture removed under a takedown doesn't come back with a backup, and is listed", async () => {
  const { env, io } = await world();
  await runUpload(fileOf(discourseBackup()), { source: "discourse", communityName: "Old Place", consent: CONSENT, harmlessAddons: VOUCHED, sampleMatches: true }, io);
  const { bytes } = await inspectImageUpload(new Uint8Array(PNG));
  await env.FORUM_DB.prepare("INSERT INTO ncii_hashes (hash, created_at) VALUES (?, 1)").bind(await sha256Hex(bytes)).run();
  await io.json("/api/admin/import/go", {});
  await tickUntilDone(env);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM attachments"), 0);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM import_missing WHERE detail LIKE '%removed under a takedown%'"), 2);
});

test("old password hashes never leave the owner's browser", async () => {
  const { io } = await world();
  const seen = [];
  const { gunzipSync } = await import("node:zlib");
  const spy = { ...io, put: (path, bytes) => { seen.push(gunzipSync(bytes).toString("utf8")); return io.put(path, bytes); } };
  await runUpload(fileOf(fixture("import-mybb/mybb18-phpmyadmin.sql")), { source: "mybb", communityName: "Old Place", consent: CONSENT, harmlessAddons: VOUCHED, sampleMatches: true }, spy);
  assert.ok(seen.join("").includes('"t":"member"'));
  assert.ok(!seen.join("").includes("passwordHash"));
});

test("a cut-off upload carries on with the same file and doubles nothing", async () => {
  const { env, io } = await world();
  const backup = fileOf(discourseBackup());
  let jobId = 0;
  const flaky = {
    ...io,
    json: async (path, body) => { const out = await io.json(path, body); jobId ||= Number(out.jobId); return out; },
    put: async (path, bytes) => { if (path.includes("kind=image")) throw Object.assign(new Error("gone"), { status: 400 }); return io.put(path, bytes); },
  };
  const request = { source: "discourse", communityName: "Old Place", consent: CONSENT, harmlessAddons: VOUCHED, sampleMatches: true };
  await assert.rejects(runUpload(backup, request, flaky));
  assert.equal(jobStatus(env), "scanning");
  const tick = await runImportTick(env, NOW, { sleep: async () => {} });
  assert.equal(tick.ran, false, "the cron leaves a half upload alone");
  await runUpload(backup, { ...request, jobId }, io);
  await io.json("/api/admin/import/go", {});
  await tickUntilDone(env);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM import_posts"), 2);
});

test("a file that isn't that kind of backup says so, and sends no posts", async () => {
  const { env, io } = await world();
  await assert.rejects(runUpload(fileOf(Buffer.from("just some text, not a database")), { source: "phpbb", communityName: "Old Place", consent: CONSENT, harmlessAddons: VOUCHED, sampleMatches: true }, io),
    (e) => e.code === "backup_unreadable");
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM import_stage"), 0);
});

test("cancel drops the staged pieces", async () => {
  const { env, io } = await world();
  await runUpload(fileOf(discourseBackup()), { source: "discourse", communityName: "Old Place", consent: CONSENT, harmlessAddons: VOUCHED, sampleMatches: true }, io);
  assert.ok(count(env, "SELECT COUNT(*) AS n FROM import_stage") > 0);
  await io.json("/api/admin/import/cancel", {});
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM import_stage"), 0);
});

test("upload routes: owner only, consent, real address, gzip, piece numbers", async () => {
  const { env, io } = await world();
  const member = await session(env, seedUser(env, { username: "someone", role: "member" }));
  const start = "/api/admin/import/upload/start";
  const good = { source: "phpbb", communityName: "x", consent: CONSENT };
  assert.equal((await call(env, start, { method: "POST", as: member, body: good })).status, 403);
  const refused = async (body) => assert.rejects(io.json(start, body), (e) => e.status === 400);
  await refused({ ...good, source: "discord" });
  await refused({ ...good, consent: { ownerOfForum: true } });
  await refused({ ...good, oldSiteUrl: "https://127.0.0.1/" });
  const chunk = "/api/admin/import/upload/chunk";
  const gz = gzipSync("{}\n{}\n{}\n");
  await assert.rejects(io.put(chunk + "?seq=1&kind=records", gz), (e) => e.status === 409);
  await io.json(start, good);
  await assert.rejects(io.put(chunk + "?seq=1&kind=records", Buffer.from("not gzip at all, sorry")), (e) => e.status === 400);
  await assert.rejects(io.put(chunk + "?seq=1&kind=image", gz), (e) => e.status === 400);
  await io.put(chunk + "?seq=1&kind=records", gz);
  await assert.rejects(io.json("/api/admin/import/upload/done", {
    summary: { places: [], members: 0, posts: 0, images: 0, imageBytes: 0, missing: {} }, pieces: { records: 2, images: 0 },
  }), (e) => e.status === 409, "says when pieces are missing");
});

test("pictures are only fetched from the old forum's own address", async () => {
  for (const bad of ["ftp://old.example.com", "http://localhost", "http://10.0.0.1", "https://localhost", "https://10.0.0.1", "https://a.internal", "https://printer.local.", "http://localhost./", "https://old.example.com:8443", "https://u:p@old.example.com", "https://[::1]"]) {
    assert.equal(oldSiteHost(bad), null, bad);
  }
  const env = makeEnv();
  const asked = [];
  const pictures = (oldSiteUrl, fetch) => oldForumPictures({ db: env.FORUM_DB, job: { id: 1, settings: { oldSiteUrl } }, requests: { used: 0, cap: 40 }, fetch });
  const fetcher = pictures("https://old.example.com/", async (url, init) => {
    asked.push(url + " " + String(init.redirect));
    return new Response(PNG);
  });
  assert.equal(await fetcher("https://evil.example.net/a.png"), null);
  assert.equal(await fetcher("http://old.example.com/a.png"), null);
  assert.ok(await fetcher("https://old.example.com/a.png"));
  assert.deepEqual(asked, ["https://old.example.com/a.png manual"]);
  // A forum that never got https: its own host only, http or https.
  assert.equal(oldSiteHost("http://old.example.com/forum"), "old.example.com");
  const plain = pictures("http://old.example.com/forum", async (url) => { asked.push(url); return new Response(PNG); });
  assert.equal(await plain("http://evil.example.net/a.png"), null);
  assert.equal(await plain("http://old.example.com:8080/a.png"), null);
  assert.ok(await plain("http://old.example.com/forum/a.png"));
  assert.ok(await plain("https://old.example.com/a.png"));
  assert.deepEqual(asked.slice(1), ["http://old.example.com/forum/a.png", "https://old.example.com/a.png"]);
});

test("a line that can't be read is listed, never dropped", () => {
  const batch = linesToBatch(["not json", JSON.stringify({ t: "post", v: { sourceId: "9" } }), JSON.stringify({ t: "nope", v: {} })], 3, 10);
  assert.equal(batch.posts.length, 0);
  assert.deepEqual(batch.missing.map((item) => [item.kind, item.sourceId]), [["other", "line:3:10"], ["post", "9"], ["other", "line:3:12"]]);
});

test("picture frames round-trip and broken ones read as null", () => {
  const frame = encodeImageFrame({ n: 7, type: "image/png", size: PNG.length }, PNG);
  assert.deepEqual(decodeImageFrame(frame)?.header, { n: 7, type: "image/png", size: PNG.length });
  assert.equal(decodeImageFrame(frame.subarray(0, frame.length - 1)), null);
  assert.equal(stageImageNumber("stage-image:7"), 7);
  assert.equal(stageImageNumber("stage-image:0"), null);
  assert.equal(stageImageNumber("https://x/7"), null);
});

test("a piece squeezed differently is still the same piece", async () => {
  const { io } = await world();
  await io.json("/api/admin/import/upload/start", { source: "phpbb", communityName: "x", consent: CONSENT });
  const text = "{}\n".repeat(500);
  const path = "/api/admin/import/upload/chunk?seq=1&kind=records";
  await io.put(path, gzipSync(text, { level: 1 }));
  assert.deepEqual(await io.put(path, gzipSync(text, { level: 9 })), { ok: true, already: true });
});

test("a slow piece can't land once the job stopped taking them", async () => {
  const w = await world();
  await w.io.json("/api/admin/import/upload/start", { source: "phpbb", communityName: "x", consent: CONSENT });
  const body = new ReadableStream({
    pull(controller) {
      w.env.FORUM_DB.database.prepare("UPDATE import_jobs SET status = 'scanned'").run();
      controller.enqueue(new Uint8Array(gzipSync("late\n".repeat(20))));
      controller.close();
    },
  }, { highWaterMark: 0 });
  const res = await send(w.env, new Request(ORIGIN + "/api/admin/import/upload/chunk?seq=9&kind=records", { method: "PUT", headers: w.owner, body, duplex: "half" }));
  assert.equal(res.status, 409);
  assert.equal(count(w.env, "SELECT COUNT(*) AS n FROM import_stage"), 0);
});

test("a page upload has no key, so no key opens it", async () => {
  const w = await world();
  await w.io.json("/api/admin/import/upload/start", { source: "phpbb", communityName: "x", consent: CONSENT });
  const res = await call(w.env, "/api/admin/import/upload/attach", { method: "POST", headers: { "X-Import-Key": "" }, body: { fileBytes: 5 } });
  assert.equal(res.status, 401);
});

// ------------------------------------------------ pnpm import:run

const phpbb = () => fixture("import-forums/phpbb33-backup.sql");

async function command(w) {
  const made = await w.io.json("/api/admin/import/packed/start", {
    source: "phpbb", communityName: "Old Place", oldSiteUrl: "https://old.example.com/", consent: CONSENT, command: true,
  });
  const paths = [];
  const said = [];
  const fetchImpl = (url, init) => {
    paths.push(new URL(url).pathname);
    return send(w.env, new Request(url, init));
  };
  const run = (over = {}) => runImport({
    file: fileOf(phpbb()), forum: ORIGIN, key: made.key, fetchImpl, say: (line) => { said.push(line); }, confirm: async () => true, hidNothing: async () => true, looksTheSame: async () => true, ...over,
  });
  return { key: made.key, paths, said, run };
}

const packedStatus = (env) => row(env, "SELECT status FROM packed_forums").status;
const refusedWith = (status) => (e) => e.status === status;

test("one command brings a backup in with its one-time key, no sign-in", async () => {
  const w = await world();
  const { key, said, run } = await command(w);
  assert.ok(!JSON.stringify(row(w.env, "SELECT * FROM packed_forums")).includes(key), "only the key's hash is kept");
  assert.equal(await run(), true);
  assert.ok(!said.join("\n").includes(key));
  assert.deepEqual({ ...row(w.env, "SELECT status, key_json FROM packed_forums") }, { status: "open", key_json: "{}" });
  assert.ok(count(w.env, "SELECT COUNT(*) AS n FROM packed_threads") > 0);
  await assert.rejects(run(), refusedWith(401), "the key is spent once it's open");
});

test("the command stops when an add-on may have hidden things", async () => {
  const w = await world();
  const { said, paths, run } = await command(w);
  assert.equal(await run({ hidNothing: async () => false }), false);
  assert.equal(await run({ looksTheSame: async () => false }), false, "not sure: it stays put");
  assert.deepEqual(paths.filter((path) => path.endsWith("/rows")), [], "nothing was sent");
  assert.equal(packedStatus(w.env), "filling");
  assert.match(said.join("\n"), /can't come over/);
});

test("the command waits when the person says no, and carries on later", async () => {
  const w = await world();
  const { paths, run } = await command(w);
  assert.equal(await run({ confirm: async () => false }), false);
  assert.equal(packedStatus(w.env), "filling");
  assert.ok(!paths.some((path) => path.endsWith("/open")));
  const rowsNow = () => ["threads", "cards", "lists", "links", "members", "names"].map((table) => count(w.env, `SELECT COUNT(*) AS n FROM packed_${table}`));
  const before = rowsNow();
  assert.equal(await run(), true);
  assert.deepEqual(rowsNow(), before, "nothing is doubled");
  assert.equal(packedStatus(w.env), "open");
});

test("the command refuses another file than the one it started with", async () => {
  const w = await world();
  const { run } = await command(w);
  await run({ confirm: async () => false });
  await assert.rejects(run({ file: fileOf(discourseBackup()) }), refusedWith(409));
});

test("the key opens nothing else, and stops working when it should", async () => {
  const w = await world();
  const { key, run } = await command(w);
  const withKey = (path, value = key) => call(w.env, path, { method: "POST", headers: { "X-Import-Key": value }, body: {} });
  for (const path of ["go", "cancel", "pause", "upload/start", "packed/start", "packed/remove", "discord/check"]) {
    assert.ok([401, 403].includes((await withKey("/api/admin/import/" + path)).status), path);
  }
  assert.equal((await withKey("/api/admin/import/packed/attach", "A".repeat(43))).status, 401);
  assert.equal((await withKey("/api/admin/import/packed/names", "A".repeat(43))).status, 401);
  for (const path of ["status", "packed/status", "packed/missing?id=1"]) {
    assert.equal((await call(w.env, "/api/admin/import/" + path, { headers: { "X-Import-Key": key } })).status, 401, path);
  }
  const status = await (await call(w.env, "/api/admin/import/packed/status", { as: w.owner })).text();
  assert.ok(!status.includes("keyHash"), "the page never gets the hash");
  const setUser = (role) => w.env.FORUM_DB.database.prepare("UPDATE users SET role = ? WHERE username = 'owner'").run(role);
  setUser("moderator");
  await assert.rejects(run(), refusedWith(401), "the maker isn't the owner anymore");
  setUser("admin");
  w.env.FORUM_DB.database.prepare("UPDATE packed_forums SET key_json = json_set(key_json, '$.keyUntil', 1)").run();
  await assert.rejects(run(), refusedWith(401), "a day later");
});

test("signing out everywhere kills the key", async () => {
  const w = await world();
  const { run } = await command(w);
  w.env.FORUM_DB.database.prepare("DELETE FROM sessions").run();
  await assert.rejects(run(), refusedWith(401));
});

test("members-only mode lets the command in, and only with its key", async () => {
  const w = await world();
  const { run } = await command(w);
  w.env.FORUM_DB.database.prepare("INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('setting.login_required', 'true', 1)").run();
  forgetOwnerConfig();
  assert.ok([401, 403].includes((await call(w.env, "/api/admin/import/packed/open", { method: "POST", body: {} })).status));
  assert.equal(await run(), true);
});

test("the command only talks to https, or this computer", () => {
  assert.equal(forumOrigin("https://admin.example.com/admin?x"), "https://admin.example.com");
  assert.equal(forumOrigin("http://localhost:8787"), "http://localhost:8787");
  assert.throws(() => forumOrigin("http://example.com"));
});

test("a packed import started on the page has no key, so no key opens it", async () => {
  const w = await world();
  await w.io.json("/api/admin/import/packed/start", { source: "phpbb", communityName: "x", consent: CONSENT, fileBytes: 5 });
  for (const key of ["", "A".repeat(43)]) {
    const res = await call(w.env, "/api/admin/import/packed/attach", { method: "POST", headers: { "X-Import-Key": key }, body: { fileBytes: 5 } });
    assert.equal(res.status, 401);
  }
});

test("the owner gets the list of what couldn't come", async () => {
  const w = await world();
  const { run } = await command(w);
  await run();
  const get = async (path) => (await call(w.env, "/api/admin/import/packed/" + path, { as: w.owner })).json();
  const { forums: [{ id, summary }] } = await get("status");
  const { pieces, next } = await get(`missing?id=${id}`);
  assert.equal(next, null);
  const items = (await readPackedText(pieces[0])).split("\n").map((line) => JSON.parse(line));
  assert.equal(items.length, Object.values(summary.missing).reduce((sum, n) => sum + n, 0));
  assert.match(missingAsCsv([{ kind: "post", reason: "unsupported", sourceId: "=1", place: "a,b", detail: "" }]), /\npost,unsupported,'=1,"a,b",\n$/);
});

test("a forum rebuilt from saved pages says what it ran on, so its old addresses work", async () => {
  const w = await world();
  const start = (engine) => w.io.json("/api/admin/import/packed/start", { source: "pages", engine, communityName: "Saved Place", consent: CONSENT, fileBytes: 5 });
  await assert.rejects(start("myspace"), (error) => /which forum software/.test(error.message));
  await assert.rejects(start(undefined), (error) => /which forum software/.test(error.message));
  await start("smf");
  assert.deepEqual({ ...row(w.env, "SELECT source, engine FROM packed_forums") }, { source: "pages", engine: "smf" });
});
