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


// Old-forum backups end to end: the browser half (upload-run.ts) reads each
// kind of backup and sends pieces to the real owner routes, the cron tick
// writes them, and the count law holds: every post is imported or listed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, makeRequest, seedUser } from "./helpers/seed.ts";
import { copyBlock, tarArchive } from "./fixtures/import-discourse/helpers.ts";
import worker from "../worker.ts";
import { runUpload, type UploadIo, type UploadSource } from "../api/import/forums/upload-run.ts";
import { encodeImageFrame, decodeImageFrame, stageImageNumber } from "../api/import/forums/upload-format.ts";
import { linesToBatch, oldSiteHost, stagedImageFetcher } from "../api/import/jobs-staged.ts";
import { runImportTick } from "../api/import/jobs.ts";
import { forumOrigin, runImport } from "../scripts/import-run.ts";
import { forgetConfigCache } from "../api/core/config-cache.ts";
import { forumDb } from "../api/core/forum-db.ts";

const TEST_CONTEXT = { waitUntil() {} } as unknown as ExecutionContext;
const NOW = Date.UTC(2026, 11, 26, 12, 0, 0);
const CONSENT = { ownerOfForum: true, membersTold: true };
/** The small test backups have no list of add-ons, and nothing hidden by one. */
const VOUCHED = ["*"];
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const SHA = "a".repeat(40);
const PICTURE = "uploads/default/original/1X/" + SHA + ".png";
const fixture = (path: string): Uint8Array => readFileSync(new URL("./fixtures/" + path, import.meta.url));

function discourseBackup(): Uint8Array {
  const at = "2024-03-01 09:00:00";
  const sql = [
    copyBlock("posts", ["id", "user_id", "topic_id", "post_number", "raw", "cooked", "created_at", "updated_at", "reply_to_post_number", "deleted_at", "hidden", "post_type"], [
      [1000, 1, 100, 1, "hello <img src=\"/" + PICTURE + "\">", "", at, at, null, null, false, 1],
      [1001, 2, 100, 2, "same picture <img src=\"/" + PICTURE + "\">", "", at, at, null, null, false, 1],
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

const fileOf = (bytes: Uint8Array) => ({ size: bytes.length, stream: () => new Blob([Uint8Array.from(bytes)]).stream() });

interface World { env: TestEnv; owner: ReturnType<typeof forgeSession>; io: UploadIo; puts: string[] }

async function world(): Promise<World> {
  const env = makeEnv();
  const owner = forgeSession(env.__sqlite, await seedUser(env.__sqlite, { username: "owner", role: "admin" }));
  const puts: string[] = [];
  const read = async (res: Response): Promise<unknown> => {
    const body: unknown = await res.json();
    if (!res.ok) throw Object.assign(new Error(JSON.stringify(body)), { status: res.status });
    return body;
  };
  const io: UploadIo = {
    json: async (path, body) => read(await call(env, path, { method: "POST", session: owner, body })),
    put: async (path, bytes) => {
      puts.push(path);
      const base = makeRequest(path, { method: "PUT", session: owner });
      return read(await worker.fetch(new Request(base, { body: bytes as BodyInit }), env, TEST_CONTEXT));
    },
    sleep: async () => {},
  };
  return { env, owner, io, puts };
}

const row = (env: TestEnv, sql: string, ...binds: (string | number)[]) => env.__sqlite.prepare(sql).get(...binds) as Record<string, unknown>;
const count = (env: TestEnv, sql: string, ...binds: (string | number)[]) => Number(row(env, sql, ...binds).n);
const jobStatus = (env: TestEnv) => String(row(env, "SELECT status FROM import_jobs ORDER BY id DESC LIMIT 1").status);

async function tickUntilDone(env: TestEnv, fetchImpl = async () => new Response("no", { status: 404 })): Promise<void> {
  for (let i = 0; i < 40; i += 1) {
    await runImportTick(env, NOW, { fetchImpl, sleep: async () => {} });
    if (jobStatus(env) === "done") return;
  }
  throw new Error("never done: " + JSON.stringify(row(env, "SELECT status, last_error, runner_json FROM import_jobs ORDER BY id DESC LIMIT 1")));
}

const BACKUPS: readonly [UploadSource, string, () => Uint8Array][] = [
  ["phpbb", "phpBB 3.0", () => fixture("import-forums/phpbb30-mysqldump.sql")],
  ["phpbb", "phpBB 3.3", () => fixture("import-forums/phpbb33-backup.sql")],
  ["phpbb", "phpBB 3.3 gzipped", () => gzipSync(fixture("import-forums/phpbb33-backup.sql"))],
  ["xenforo", "XenForo 2", () => fixture("import-forums/xenforo2-phpmyadmin.sql")],
  ["mybb", "MyBB 1.8", () => fixture("import-mybb/mybb18-phpmyadmin.sql")],
  ["flarum", "Flarum 1", () => fixture("import-flarum/flarum1-mysqldump.sql")],
  ["flarum", "Flarum 2", () => fixture("import-flarum/flarum2-phpmyadmin.sql")],
  ["discourse", "Discourse", discourseBackup],
];

for (const [source, label, bytes] of BACKUPS) {
  test(label + " backup: uploaded, imported, nothing lost, staging emptied", async () => {
    const { env, io } = await world();
    let last = { posts: 0, missing: 0 };
    const out = await runUpload(fileOf(bytes()), { source, communityName: "Old Place", oldSiteUrl: "https://old.example.com/", consent: CONSENT, harmlessAddons: VOUCHED }, io, (p) => { last = p; });
    assert.equal(jobStatus(env), "scanned", "waits for the owner's go");
    assert.equal(count(env, "SELECT COUNT(*) AS n FROM import_posts"), 0, "nothing written before go");
    await io.json("/api/admin/import/go", {});
    await tickUntilDone(env);
    const imported = count(env, "SELECT COUNT(*) AS n FROM import_posts WHERE job_id = ?", out.jobId);
    assert.ok(imported > 0);
    assert.equal(imported, last.posts, "every post the browser counted is in");
    assert.ok(count(env, "SELECT COUNT(*) AS n FROM import_missing WHERE job_id = ?", out.jobId) >= last.missing, "everything the reader listed is listed");
    assert.ok(count(env, "SELECT COUNT(*) AS n FROM import_topics WHERE job_id = ?", out.jobId) > 0, "old topic ids are kept for redirects");
    assert.equal(count(env, "SELECT COUNT(*) AS n FROM import_stage"), 0, "staged pieces are gone");
  });
}

test("Discourse pictures travel with the backup; one used twice goes up once", async () => {
  const { env, io, puts } = await world();
  await runUpload(fileOf(discourseBackup()), { source: "discourse", communityName: "Old Place", consent: CONSENT, harmlessAddons: VOUCHED }, io);
  assert.equal(puts.filter((path) => path.includes("kind=image")).length, 1);
  await io.json("/api/admin/import/go", {});
  await tickUntilDone(env);
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM attachments"), 2);
});

test("old password hashes never leave the owner's browser", async () => {
  const { io } = await world();
  const seen: string[] = [];
  const { gunzipSync } = await import("node:zlib");
  const spy: UploadIo = { ...io, put: (path, bytes) => { seen.push(gunzipSync(bytes).toString("utf8")); return io.put(path, bytes); } };
  await runUpload(fileOf(fixture("import-mybb/mybb18-phpmyadmin.sql")), { source: "mybb", communityName: "Old Place", consent: CONSENT, harmlessAddons: VOUCHED }, spy);
  assert.ok(seen.join("").includes('"t":"member"'));
  assert.ok(!seen.join("").includes("passwordHash"));
});

test("a cut-off upload carries on with the same file and doubles nothing", async () => {
  const { env, io } = await world();
  const backup = fileOf(discourseBackup());
  let jobId = 0;
  const flaky: UploadIo = {
    ...io,
    json: async (path, body) => { const out = await io.json(path, body); jobId ||= Number((out as { jobId?: number }).jobId); return out; },
    put: async (path, bytes) => { if (path.includes("kind=image")) throw Object.assign(new Error("gone"), { status: 400 }); return io.put(path, bytes); },
  };
  const request = { source: "discourse" as const, communityName: "Old Place", consent: CONSENT, harmlessAddons: VOUCHED };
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
  await assert.rejects(runUpload(fileOf(Buffer.from("just some text, not a database")), { source: "phpbb", communityName: "Old Place", consent: CONSENT, harmlessAddons: VOUCHED }, io),
    (e: { code?: string }) => e.code === "backup_unreadable");
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM import_stage"), 0);
});

test("cancel drops the staged pieces", async () => {
  const { env, io } = await world();
  await runUpload(fileOf(discourseBackup()), { source: "discourse", communityName: "Old Place", consent: CONSENT, harmlessAddons: VOUCHED }, io);
  assert.ok(count(env, "SELECT COUNT(*) AS n FROM import_stage") > 0);
  await io.json("/api/admin/import/cancel", {});
  assert.equal(count(env, "SELECT COUNT(*) AS n FROM import_stage"), 0);
});

test("upload routes: owner only, consent, real address, gzip, piece numbers", async () => {
  const { env, io } = await world();
  const member = forgeSession(env.__sqlite, await seedUser(env.__sqlite, { username: "someone", role: "member" }));
  const start = "/api/admin/import/upload/start";
  const good = { source: "phpbb", communityName: "x", consent: CONSENT };
  assert.equal((await call(env, start, { method: "POST", session: member, body: good })).status, 403);
  const refused = async (body: Record<string, unknown>) => assert.rejects(io.json(start, body), (e: { status?: number }) => e.status === 400);
  await refused({ ...good, source: "discord" });
  await refused({ ...good, consent: { ownerOfForum: true } });
  await refused({ ...good, oldSiteUrl: "https://127.0.0.1/" });
  const chunk = "/api/admin/import/upload/chunk";
  const gz = gzipSync("{}\n{}\n{}\n");
  await assert.rejects(io.put(chunk + "?seq=1&kind=records", gz), (e: { status?: number }) => e.status === 409);
  await io.json(start, good);
  await assert.rejects(io.put(chunk + "?seq=1&kind=records", Buffer.from("not gzip at all, sorry")), (e: { status?: number }) => e.status === 400);
  await assert.rejects(io.put(chunk + "?seq=1&kind=image", gz), (e: { status?: number }) => e.status === 400);
  await io.put(chunk + "?seq=1&kind=records", gz);
  await assert.rejects(io.json("/api/admin/import/upload/done", {
    summary: { places: [], members: 0, posts: 0, images: 0, imageBytes: 0, missing: {} }, pieces: { records: 2, images: 0 },
  }), (e: { status?: number }) => e.status === 409, "says when pieces are missing");
});

test("pictures are only fetched from the old forum's own address", async () => {
  for (const bad of ["ftp://old.example.com", "http://localhost", "http://10.0.0.1", "https://localhost", "https://10.0.0.1", "https://a.internal", "https://old.example.com:8443", "https://u:p@old.example.com", "https://[::1]"]) {
    assert.equal(oldSiteHost(bad), null, bad);
  }
  const env = makeEnv();
  const asked: string[] = [];
  const fetcher = stagedImageFetcher(forumDb(env), 1, "https://old.example.com/", async (url, init) => {
    asked.push(url + " " + String(init.redirect));
    return new Response(PNG);
  }, { used: 0, cap: 40 });
  assert.equal(await fetcher("https://evil.example.net/a.png"), null);
  assert.equal(await fetcher("http://old.example.com/a.png"), null);
  assert.ok(await fetcher("https://old.example.com/a.png"));
  assert.deepEqual(asked, ["https://old.example.com/a.png manual"]);
  // A forum that never got https: its own host only, http or https.
  assert.equal(oldSiteHost("http://old.example.com/forum"), "old.example.com");
  const plain = stagedImageFetcher(forumDb(env), 1, "http://old.example.com/forum", async (url) => { asked.push(url); return new Response(PNG); }, { used: 0, cap: 40 });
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

// ------------------------------------------------ pnpm import:run

const ORIGIN = "https://wempos-forum.com";
const phpbb = (): Uint8Array => fixture("import-forums/phpbb33-backup.sql");

interface Command { readonly key: string; readonly paths: string[]; readonly said: string[]; readonly run: (over?: Partial<Parameters<typeof runImport>[0]>) => Promise<boolean> }

async function command(w: World): Promise<Command> {
  const made = await w.io.json("/api/admin/import/upload/start", {
    source: "phpbb", communityName: "Old Place", oldSiteUrl: "https://old.example.com/", consent: CONSENT, command: true,
  }) as { key: string };
  const paths: string[] = [];
  const said: string[] = [];
  const fetchImpl = (url: string, init: RequestInit) => {
    paths.push(new URL(url).pathname);
    return worker.fetch(new Request(url, init), w.env, TEST_CONTEXT);
  };
  const run: Command["run"] = (over = {}) => runImport({
    file: fileOf(phpbb()), forum: ORIGIN, key: made.key, fetchImpl, say: (line) => { said.push(line); }, confirm: async () => true, hidNothing: async () => true, ...over,
  });
  return { key: made.key, paths, said, run };
}

const refusedWith = (status: number) => (e: { status?: number }): boolean => e.status === status;

test("one command brings a backup in with its one-time key, no sign-in", async () => {
  const w = await world();
  const { key, said, run } = await command(w);
  assert.ok(!JSON.stringify(row(w.env, "SELECT * FROM import_jobs")).includes(key), "only the key's hash is kept");
  assert.equal(await run(), true);
  assert.ok(!said.join("\n").includes(key));
  await tickUntilDone(w.env);
  assert.ok(count(w.env, "SELECT COUNT(*) AS n FROM import_posts") > 0);
  await assert.rejects(run(), refusedWith(401), "the key is spent once the import starts");
});

test("the command stops when an add-on may have hidden things", async () => {
  const w = await world();
  const { said, paths, run } = await command(w);
  assert.equal(await run({ hidNothing: async () => false }), false);
  assert.deepEqual(paths.filter((path) => path.endsWith("/chunk")), [], "nothing was sent");
  assert.equal(jobStatus(w.env), "scanning");
  assert.match(said.join("\n"), /can't come over/);
});

test("the command waits when the person says no, and carries on later", async () => {
  const w = await world();
  const { paths, run } = await command(w);
  assert.equal(await run({ confirm: async () => false }), false);
  assert.equal(jobStatus(w.env), "scanned");
  const sent = paths.filter((path) => path.endsWith("/chunk")).length;
  assert.equal(await run(), true);
  assert.equal(paths.filter((path) => path.endsWith("/chunk")).length, sent, "nothing is sent twice");
  assert.equal(jobStatus(w.env), "importing");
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
  const withKey = (path: string, value = key) => call(w.env, path, { method: "POST", headers: { "X-Import-Key": value }, body: {} });
  for (const path of ["go", "cancel", "pause", "upload/start", "discord/check"]) {
    assert.ok([401, 403].includes((await withKey("/api/admin/import/" + path)).status), path);
  }
  assert.equal((await withKey("/api/admin/import/upload/attach", "A".repeat(43))).status, 401);
  assert.equal((await withKey("/api/admin/import/upload/go")).status, 409, "not before the backup is here");
  assert.equal((await call(w.env, "/api/admin/import/status", { headers: { "X-Import-Key": key } })).status, 401);
  const status = await (await call(w.env, "/api/admin/import/status", { session: w.owner })).text();
  assert.ok(!status.includes("keyHash"), "the page never gets the hash");
  const setUser = (role: string) => w.env.__sqlite.prepare("UPDATE users SET role = ? WHERE username = 'owner'").run(role);
  setUser("moderator");
  await assert.rejects(run(), refusedWith(401), "the maker isn't the owner anymore");
  setUser("admin");
  w.env.__sqlite.prepare("UPDATE import_jobs SET settings_json = json_set(settings_json, '$.keyUntil', 1)").run();
  await assert.rejects(run(), refusedWith(401), "a day later");
});

test("signing out everywhere kills the key", async () => {
  const w = await world();
  const { run } = await command(w);
  w.env.__sqlite.prepare("DELETE FROM sessions").run();
  await assert.rejects(run(), refusedWith(401));
});

test("a planted piece stops the upload instead of getting imported", async () => {
  const w = await world();
  const { key, run } = await command(w);
  const planted = await worker.fetch(new Request(ORIGIN + "/api/admin/import/upload/chunk?seq=1&kind=records", {
    method: "PUT", headers: { "X-Import-Key": key }, body: gzipSync("something else entirely\n"),
  }), w.env, TEST_CONTEXT);
  assert.equal(planted.status, 201);
  await assert.rejects(run(), refusedWith(409));
  assert.equal(jobStatus(w.env), "scanning");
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
  const base = makeRequest("/api/admin/import/upload/chunk?seq=9&kind=records", { method: "PUT", session: w.owner });
  const body = new ReadableStream({
    pull(controller) {
      w.env.__sqlite.prepare("UPDATE import_jobs SET status = 'scanned'").run();
      controller.enqueue(new Uint8Array(gzipSync("late\n".repeat(20))));
      controller.close();
    },
  }, { highWaterMark: 0 });
  const res = await worker.fetch(new Request(base, { body, duplex: "half" } as RequestInit), w.env, TEST_CONTEXT);
  assert.equal(res.status, 409);
  assert.equal(count(w.env, "SELECT COUNT(*) AS n FROM import_stage"), 0);
});

test("members-only mode lets the command in, and only with its key", async () => {
  const w = await world();
  const { run } = await command(w);
  w.env.__sqlite.prepare("INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('setting.login_required', 'true', 1)").run();
  forgetConfigCache();
  assert.ok([401, 403].includes((await call(w.env, "/api/admin/import/upload/done", { method: "POST", body: {} })).status));
  assert.equal(await run(), true);
});

test("a page upload has no key, so no key opens it", async () => {
  const w = await world();
  await w.io.json("/api/admin/import/upload/start", { source: "phpbb", communityName: "x", consent: CONSENT });
  const res = await call(w.env, "/api/admin/import/upload/attach", { method: "POST", headers: { "X-Import-Key": "" }, body: { fileBytes: 5 } });
  assert.equal(res.status, 401);
});

test("the command only talks to https, or this computer", () => {
  assert.equal(forumOrigin("https://admin.example.com/admin?x"), "https://admin.example.com");
  assert.equal(forumOrigin("http://localhost:8787"), "http://localhost:8787");
  assert.throws(() => forumOrigin("http://example.com"));
});
