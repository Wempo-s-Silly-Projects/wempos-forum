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

// The picture scanner (docs/image-scanner.md) against a fake provider that
// answers whatever the test says. Every picture here is a few generated
// bytes; nothing is ever sent anywhere.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, ORIGIN, seedPost, seedUser } from "./helpers/seed.ts";
import { runImageScanTick } from "../api/image-scan-job.ts";
import { checkUpload } from "../api/core/image-scan.ts";
import { resetR2UsageForTests } from "../api/core/media-store.ts";
import { requestsPerImage } from "../api/import/jobs-drain.ts";
import worker from "../worker.ts";

type Answer = "no-known-match" | "csam" | "harmful-abusive-material" | "test" | "something-new" | "wrong-picture" | "throw" | number;
interface Provider { answer: Answer; asked: { url: string; headers: Headers; bytes: Uint8Array }[]; mails: { to: string[]; text: string }[]; mailWorks: boolean }

const hex = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const ascii = (text: string) => Uint8Array.from([...text].map((c) => c.charCodeAt(0)));
const concat = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((part) => [...part]));
const u32be = (n: number) => Uint8Array.from([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const chunk = (type: string, data = new Uint8Array(0)) => concat(u32be(data.length), ascii(type), data, new Uint8Array(4));
const png = (seed = 0) => concat(
  Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", concat(u32be(8), u32be(8), Uint8Array.from([8, 6, 0, 0, 0]))), chunk("IDAT", Uint8Array.from([seed])), chunk("IEND"),
);

const READY = {
  IMAGE_SCAN: "on", IMAGE_SCAN_USERNAME: "user", IMAGE_SCAN_PASSWORD: "pass",
  IMAGE_SCAN_ALERT_EMAILS: "adult@example.com, backup@example.com", RESEND_API_KEY: "test", MAIL_FROM: "forum@example.com",
};

function makeProvider(): Provider & { fetches: Record<string, unknown> } {
  const provider: Provider = { answer: "no-known-match", asked: [], mails: [], mailWorks: true };
  const scan = async (url: string, init: RequestInit) => {
    const bytes = new Uint8Array(init.body as Uint8Array<ArrayBuffer>);
    provider.asked.push({ url, headers: new Headers(init.headers), bytes });
    const { answer } = provider;
    if (answer === "throw") throw new TypeError("network");
    if (typeof answer === "number") return Response.json({ detail: "no" }, { status: answer });
    const wrong = answer === "wrong-picture";
    return Response.json({
      sha256_hex: wrong ? "0".repeat(64) : hex(bytes).toUpperCase(), classification: wrong ? "no-known-match" : answer,
      match_type: answer === "csam" ? "near" : null,
    });
  };
  const mail = async (_url: string, init: RequestInit) => {
    if (!provider.mailWorks) return new Response("", { status: 500 });
    provider.mails.push(JSON.parse(String(init.body)) as { to: string[]; text: string });
    return Response.json({ id: "x" });
  };
  return Object.assign(provider, { fetches: { IMAGE_SCAN_FETCH: scan, MAIL_FETCH: mail } });
}

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const username = "scan" + role.slice(0, 3) + counter;
  const id = await seedUser(env.__sqlite, { username, role });
  return { id, username, session: forgeSession(env.__sqlite, id) };
}
type Person = Awaited<ReturnType<typeof person>>;

async function setup(settings: Record<string, unknown> = READY) {
  const provider = makeProvider();
  const env = makeEnv({ CAPTCHA: "off", ...settings, ...provider.fetches });
  return { env, provider, admin: await person(env, "moderator"), member: await person(env), other: await person(env) };
}
const get = (env: TestEnv, sql: string, ...args: (string | number)[]) => env.__sqlite.prepare(sql).get(...args) as Record<string, unknown> | undefined;
const count = (env: TestEnv, table: string) => Number(get(env, `SELECT COUNT(*) AS n FROM ${table}`)?.n);
const errorOf = async (res: Response) => String((await res.json<{ error?: string }>()).error);
const upload = (env: TestEnv, who: Person, path: string, field: string, bytes: Uint8Array, extra: Record<string, string> = {}) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(extra)) form.append(key, value);
  form.append(field, new File([bytes], "x.png", { type: "image/png" }));
  const headers = { Origin: ORIGIN, Cookie: who.session.cookie, "X-CSRF-Token": who.session.csrf };
  return worker.fetch(new Request(ORIGIN + path, { method: "POST", headers, body: form }), env, { waitUntil() {} } as unknown as ExecutionContext);
};
async function everyDoor(env: TestEnv, who: Person, other: Person, bytes: () => Uint8Array): Promise<[string, Response][]> {
  await call(env, "/api/dm/threads", { method: "POST", session: who.session, body: { userId: other.id } });
  const threadId = Number(get(env, "SELECT MAX(id) AS id FROM dm_threads")?.id);
  return [
    ["gif", await upload(env, who, "/api/gifs", "gif", bytes())],
    ["avatar", await upload(env, who, "/api/me/avatar", "avatar", bytes())],
    ["emoji", await upload(env, who, "/api/emoji", "image", bytes(), { name: "sc_" + who.id })],
    ["post", await upload(env, who, "/api/posts", "images", bytes(), { body: "hi" })],
    ["dm", await upload(env, who, `/api/dm/threads/${threadId}/images`, "image", bytes())],
  ];
}
const pictureCount = (env: TestEnv) => ["attachments", "gifs", "community_emoji", "dm_images"].reduce((sum, table) => sum + count(env, table), 0) +
  Number(get(env, "SELECT COUNT(*) AS n FROM users WHERE avatar_mime IS NOT NULL OR pending_avatar_mime IS NOT NULL")?.n);
const minute = (n: number) => new Date(Date.UTC(2026, 11, 26, 5, n));

test("off by default: uploads work as before, the provider is never asked, and the tables aren't needed", async () => {
  const { env, provider, member, other } = await setup({});
  for (const table of ["image_scan_hold_chunks", "image_scan_holds", "image_scan_progress", "image_scans"]) env.__sqlite.exec(`DROP TABLE ${table}`);
  for (const [door, res] of await everyDoor(env, member, other, png)) assert.ok(res.ok, door + " " + res.status);
  assert.deepEqual(await runImageScanTick(env, minute(5)), { checked: 0 });
  assert.equal(provider.asked.length, 0);
});

test("a login without the switch keeps the scanner off", async () => {
  const { env, provider, member } = await setup({ ...READY, IMAGE_SCAN: undefined });
  assert.equal((await upload(env, member, "/api/gifs", "gif", png())).status, 201);
  assert.equal(provider.asked.length, 0);
});

test("a clear answer lets every door through, and the provider gets the exact bytes with the login", async () => {
  const { env, provider, member, other } = await setup();
  for (const [door, res] of await everyDoor(env, member, other, png)) assert.ok(res.ok, door + " " + res.status);
  assert.equal(provider.asked.length, 5);
  const [first] = provider.asked;
  assert.equal(first?.url, "https://shield.projectarachnid.com/v1/media");
  assert.equal(first?.headers.get("Authorization"), "Basic " + Buffer.from("user:pass").toString("base64"));
  assert.equal(first?.headers.get("Content-Type"), "image/png");
  assert.deepEqual(first?.bytes, png());
  assert.equal(get(env, "SELECT verdict FROM image_scans WHERE hash = ?", hex(png()))?.verdict, "clear");
});

test("no clear answer means nothing is stored, for staff too", async () => {
  const { env, provider, member, admin, other } = await setup();
  for (const answer of ["throw", 500, 401, 429, 415, "test", "something-new", "wrong-picture"] as const) {
    provider.answer = answer;
    for (const who of [member, admin]) {
      const res = await upload(env, who, "/api/gifs", "gif", png());
      assert.equal(res.status, 503, String(answer));
      assert.match(await errorOf(res), /try again/);
    }
  }
  provider.answer = "throw";
  for (const [door, res] of await everyDoor(env, admin, other, png)) assert.equal(res.status, 503, door);
  assert.equal(pictureCount(env), 0);
  assert.equal(count(env, "image_scan_holds"), 0);
  assert.equal(count(env, "posts"), 0);
});

test("switched on but not fully set up: uploads are refused, and the provider isn't asked", async () => {
  for (const missing of ["IMAGE_SCAN_USERNAME", "IMAGE_SCAN_PASSWORD", "IMAGE_SCAN_ALERT_EMAILS", "RESEND_API_KEY", "MAIL_FROM"]) {
    const { env, provider, member } = await setup({ ...READY, [missing]: undefined });
    assert.equal((await upload(env, member, "/api/gifs", "gif", png())).status, 503, missing);
    assert.deepEqual(await runImageScanTick(env, minute(5)), { checked: 0 });
    assert.equal(provider.asked.length, 0, missing);
  }
});

test("switched on without the migration: uploads are refused", async () => {
  const { env, member } = await setup();
  env.__sqlite.exec("DROP TABLE image_scans");
  assert.equal((await upload(env, member, "/api/gifs", "gif", png())).status, 503);
  assert.equal(count(env, "gifs"), 0);
});

test("a match is refused at every door, locked, emailed to the adults and blocked from then on", async () => {
  let seed = 10;
  for (const answer of ["csam", "harmful-abusive-material"] as const) {
    const { env, provider, admin, other } = await setup();
    provider.answer = answer;
    const doors = await everyDoor(env, admin, other, () => png(seed += 1));
    for (const [door, res] of doors) {
      assert.equal(res.status, 400, door);
      assert.equal(await errorOf(res), "this image can't be posted here.", door);
    }
    assert.equal(pictureCount(env), 0, "nothing reached a picture table");
    assert.equal(count(env, "image_scan_holds"), 5);
    assert.equal(count(env, "image_scan_holds WHERE alerted_at IS NULL"), 0);
    const hold = get(env, "SELECT * FROM image_scan_holds ORDER BY id DESC LIMIT 1");
    assert.equal(hold?.source, "dm");
    assert.equal(hold?.uploader_id, admin.id);
    assert.equal(hold?.uploader_name, admin.username);
    assert.equal(hold?.classification, answer);
    const kept = get(env, "SELECT data FROM image_scan_hold_chunks WHERE hold_id = ?", Number(hold?.id));
    assert.equal(hex(kept?.data as Uint8Array), hold?.hash, "the locked copy is whole");
    assert.equal(provider.mails.length, 10, "both adults, five times");
    for (const mail of provider.mails) assert.ok(!mail.text.includes(admin.username) && !mail.text.includes(String(hold?.hash)));
    // The same file again: refused from our own list, without a second hold.
    const asked = provider.asked.length;
    assert.equal((await upload(env, other, "/api/gifs", "gif", png(seed))).status, 400);
    assert.equal(provider.asked.length, asked);
  }
});

test("deleting the uploader's account leaves the locked copy alone", async () => {
  const { env, provider, member } = await setup();
  provider.answer = "csam";
  await upload(env, member, "/api/gifs", "gif", png());
  env.__sqlite.prepare("DELETE FROM users WHERE id = ?").run(member.id);
  assert.equal(count(env, "image_scan_holds"), 1);
  assert.equal(count(env, "image_scan_hold_chunks"), 1);
});

test("an alert that didn't go out is tried again on the hour", async () => {
  const { env, provider, member } = await setup();
  provider.answer = "csam";
  provider.mailWorks = false;
  assert.equal((await upload(env, member, "/api/gifs", "gif", png())).status, 400);
  provider.mailWorks = true;
  await runImageScanTick(env, minute(5));
  assert.equal(provider.mails.length, 0);
  await runImageScanTick(env, minute(0));
  assert.equal(provider.mails.length, 2);
  await runImageScanTick(env, minute(0));
  assert.equal(provider.mails.length, 2, "once is enough");
});

test("imports skip a picture that isn't cleared", async () => {
  const { env, provider } = await setup();
  const image = { bytes: png(), mime: "image/png" };
  const origin = { source: "import", uploaderId: null } as const;
  assert.equal(await checkUpload(env, image, origin), "clear");
  provider.answer = "throw";
  assert.equal(await checkUpload(env, image, origin), "down", "the import stops and tries again");
  provider.answer = "something-new";
  assert.equal(await checkUpload(env, image, origin), "unsure");
  provider.answer = "csam";
  assert.equal(await checkUpload(env, image, origin), "match");
  assert.equal(count(env, "image_scan_holds"), 1);
  assert.equal(requestsPerImage(env), 2);
  assert.equal(requestsPerImage((await setup({})).env), 1);
});

// Stored before the switch went on: one picture per kind of table.
async function storedPictures() {
  const off = await setup({});
  const { env, admin, member, other } = off;
  const doors = await everyDoor(env, admin, other, () => png(1));
  for (const [door, res] of doors) assert.ok(res.ok, door);
  assert.equal((await upload(env, member, "/api/me/avatar", "avatar", png(2))).status, 200);
  const on = Object.assign(env, READY);
  return { ...off, env: on };
}

test("stored pictures are checked one per minute, once each, and new uploads aren't sent twice", async () => {
  const { env, provider } = await storedPictures();
  for (let n = 1; n <= 12; n += 1) await runImageScanTick(env, minute(n));
  // The same bytes sit in four tables and one profile, and are asked about once.
  assert.equal(provider.asked.length, 2);
  assert.equal(pictureCount(env), 6, "clear pictures stay");
  const before = provider.asked.length;
  await runImageScanTick(env, minute(13));
  assert.equal(provider.asked.length, before);
});

test("a stored match is locked first and then gone everywhere", async () => {
  const { env, provider, admin, member, other } = await storedPictures();
  const attachment = String(get(env, "SELECT id FROM attachments")?.id);
  const dm = String(get(env, "SELECT id FROM dm_images")?.id);
  const gif = String(get(env, "SELECT id FROM gifs")?.id);
  const postId = Number(get(env, "SELECT post_id FROM attachments")?.post_id);
  provider.answer = "csam";
  for (let n = 1; n <= 12; n += 1) await runImageScanTick(env, minute(n));
  for (const path of [`/api/attachments/${attachment}`, `/api/gifs/${gif}`, `/api/dm/images/${dm}`, `/api/avatars/${admin.id}`, `/api/avatars/${member.id}`]) {
    for (const who of [admin, member, other]) assert.equal((await call(env, path, { session: who.session })).status, 404, path);
  }
  const first = get(env, "SELECT * FROM image_scan_holds ORDER BY id LIMIT 1");
  assert.equal(first?.source, "attachment");
  assert.equal(first?.post_id, postId);
  assert.equal(first?.uploader_id, admin.id);
  assert.equal(get(env, "SELECT visibility FROM posts WHERE id = ?", postId)?.visibility, "public", "the words stay");
  assert.equal(get(env, "SELECT avatar_status AS s FROM users WHERE id = ?", member.id)?.s, null);
  assert.ok(provider.mails.length > 0);
});

test("only the waiting profile picture goes when only that one matched", async () => {
  const { env, provider, member } = await storedPictures();
  env.__sqlite.prepare("UPDATE users SET avatar_mime = 'image/png', avatar_data = ?, avatar_updated_at = 1, avatar_version = 'old' WHERE id = ?").run(png(3), member.id);
  env.__sqlite.prepare("INSERT INTO image_scan_progress (source, last_row, tries) VALUES ('attachment', 99, 0), ('gif', 99, 0), ('emoji', 99, 0), ('dm', 99, 0)").run();
  provider.answer = "csam";
  await runImageScanTick(env, minute(1));
  const row = get(env, "SELECT avatar_status, avatar_version, pending_avatar_mime FROM users WHERE id = ?", member.id);
  assert.deepEqual({ ...row }, { avatar_status: "approved", avatar_version: "old", pending_avatar_mime: null });
});

test("a held post keeps its row, but nobody gets the picture, waiting or not", async () => {
  const { env, provider, admin, member } = await setup({});
  const res = await upload(env, member, "/api/posts", "images", png(1), { body: "hi" });
  assert.ok(res.ok);
  const { id, post_id: postId } = get(env, "SELECT id, post_id FROM attachments") as { id: string; post_id: number };
  env.__sqlite.prepare("INSERT INTO legal_holds (target_kind, target_id, created_at) VALUES ('post', ?, 1)").run(postId);
  assert.equal((await call(env, `/api/attachments/${id}`, { session: admin.session })).status, 200);
  provider.answer = "csam";
  await runImageScanTick(Object.assign(env, READY), minute(1));
  assert.equal(count(env, "attachments"), 1);
  for (const who of [admin, member]) assert.equal((await call(env, `/api/attachments/${id}`, { session: who.session })).status, 404);
});

test("the background check waits while the provider is down and gives up on a picture that keeps breaking it", async () => {
  const { env, provider, member } = await setup({});
  assert.ok((await upload(env, member, "/api/gifs", "gif", png(1))).ok);
  Object.assign(env, READY);
  provider.answer = 503;
  for (let n = 1; n <= 5; n += 1) assert.deepEqual(await runImageScanTick(env, minute(n)), { checked: 0 });
  assert.equal(count(env, "image_scans"), 0, "still to do");
  assert.equal(get(env, "SELECT no_answers FROM image_scan_progress WHERE source = 'gif'")?.no_answers, 5);
  env.__sqlite.prepare("UPDATE image_scan_progress SET tries = 3 WHERE source = 'gif'").run();
  const asked = provider.asked.length;
  assert.deepEqual(await runImageScanTick(env, minute(6)), { checked: 1 });
  assert.equal(provider.asked.length, asked);
  assert.equal(get(env, "SELECT verdict FROM image_scans")?.verdict, "unsure");
  assert.ok(seedPost(env.__sqlite, { authorId: member.id, body: "still fine" }) > 0);
});

test("a stored match without a hash of its own is still gone", async () => {
  const { env, provider, admin } = await storedPictures();
  const attachment = String(get(env, "SELECT id FROM attachments")?.id);
  env.__sqlite.prepare("UPDATE attachments SET hash = ''").run();
  provider.answer = "csam";
  await runImageScanTick(env, minute(1));
  assert.equal(count(env, "image_scan_holds"), 1);
  assert.equal((await call(env, `/api/attachments/${attachment}`, { session: admin.session })).status, 404);
});

test("a match at upload also takes down the copies that were already there", async () => {
  const { env, provider, member, admin } = await storedPictures();
  env.__sqlite.prepare("UPDATE users SET pending_avatar_mime = 'image/png', pending_avatar_data = ? WHERE id = ?").run(png(1), member.id);
  provider.answer = "csam";
  assert.equal((await upload(env, member, "/api/gifs", "gif", png(1))).status, 400);
  assert.equal(count(env, "gifs") + count(env, "community_emoji") + count(env, "attachments"), 0);
  assert.equal(get(env, "SELECT avatar_mime AS m FROM users WHERE id = ?", admin.id)?.m, null);
  assert.equal(get(env, "SELECT pending_avatar_mime AS m FROM users WHERE id = ?", member.id)?.m, null);
});

test("no answer for an hour lets the next picture have its turn, and the month's start asks again", async () => {
  const { env, provider, member } = await setup({});
  for (const seed of [1, 2]) assert.ok((await upload(env, member, "/api/gifs", "gif", png(seed))).ok);
  Object.assign(env, READY);
  provider.answer = 503;
  for (let n = 1; n <= 61; n += 1) await runImageScanTick(env, minute(n));
  assert.equal(get(env, "SELECT verdict FROM image_scans WHERE hash = ?", hex(png(1)))?.verdict, "unsure");
  provider.answer = "no-known-match";
  await runImageScanTick(env, minute(62));
  assert.equal(get(env, "SELECT verdict FROM image_scans WHERE hash = ?", hex(png(2)))?.verdict, "clear");
  await runImageScanTick(env, new Date(Date.UTC(2027, 0, 1)));
  assert.equal(get(env, "SELECT verdict FROM image_scans WHERE hash = ?", hex(png(1)))?.verdict, "clear");
});

test("clear pictures are asked about again after about three months, and a new match is found", async () => {
  const { env, provider, member } = await setup({});
  assert.ok((await upload(env, member, "/api/gifs", "gif", png(1))).ok);
  Object.assign(env, READY);
  const first = new Date(Date.UTC(2026, 11, 15));
  await runImageScanTick(env, first);
  assert.equal(provider.asked.length, 1);
  await runImageScanTick(env, new Date(Date.UTC(2027, 1, 1)));
  assert.equal(provider.asked.length, 1, "too soon to ask again");
  provider.answer = "csam";
  await runImageScanTick(env, new Date(Date.UTC(2027, 3, 1)));
  assert.equal(provider.asked.length, 2);
  assert.equal(get(env, "SELECT verdict FROM image_scans WHERE hash = ?", hex(png(1)))?.verdict, "match");
  assert.equal(pictureCount(env), 0);
});

test("the profile picture search uses its own index", async () => {
  const { env } = await setup({});
  for (const column of ["avatar", "pending_avatar"]) {
    const plan = env.__sqlite.prepare(`EXPLAIN QUERY PLAN SELECT id FROM users INDEXED BY idx_users_scan_${column} WHERE id > 0 AND ${column}_mime IS NOT NULL ORDER BY id LIMIT 1`).all();
    assert.match(JSON.stringify(plan), new RegExp("idx_users_scan_" + column));
  }
});

// Bytes in R2 (docs/r2-migration.md): at MEDIA_STEP 4 the database holds only
// a zero-length marker, so the scanner has to look where the picture really is.
const buffer = (bytes: Uint8Array) => bytes.slice().buffer;
function fakeBucket() {
  const objects = new Map<string, Uint8Array>();
  const state = { objects, down: false };
  return Object.assign(state, {
    get: async (key: string) => {
      if (state.down) throw new Error("R2 is away");
      const bytes = objects.get(key);
      return bytes ? { arrayBuffer: async () => buffer(bytes) } : null;
    },
    head: async (key: string) => {
      const bytes = objects.get(key);
      return bytes ? { size: bytes.length, checksums: { sha256: buffer(Uint8Array.from(Buffer.from(hex(bytes), "hex"))) } } : null;
    },
    put: async (key: string, value: Uint8Array) => { objects.set(key, value.slice()); },
    delete: async (keys: string | string[]) => { for (const key of [keys].flat()) objects.delete(key); },
  });
}

async function picturesInR2() {
  resetR2UsageForTests();
  const bucket = fakeBucket();
  const off = await setup({ MEDIA: bucket, MEDIA_STEP: "4" });
  const { env, admin, member, other } = off;
  for (const [door, res] of await everyDoor(env, admin, other, () => png(1))) assert.ok(res.ok, door);
  assert.equal((await upload(env, member, "/api/me/avatar", "avatar", png(2))).status, 200);
  assert.equal(bucket.objects.size, 4, "attachment, gif and two profile pictures");
  assert.equal(get(env, "SELECT SUM(length(data)) AS n FROM attachment_chunks")?.n, 0);
  return { ...off, bucket, env: Object.assign(env, READY) };
}

test("pictures that live only in R2 are checked with their real bytes", async () => {
  const { env, provider } = await picturesInR2();
  for (let n = 1; n <= 12; n += 1) await runImageScanTick(env, minute(n));
  assert.deepEqual(provider.asked.map(({ bytes }) => hex(bytes)).sort(), [hex(png(1)), hex(png(2))].sort());
  assert.equal(pictureCount(env), 6, "clear pictures stay");
});

test("a match in R2 is locked with its real bytes and gone everywhere", async () => {
  const { env, provider, admin, member } = await picturesInR2();
  provider.answer = "csam";
  for (let n = 1; n <= 12; n += 1) await runImageScanTick(env, minute(n));
  assert.equal(count(env, "attachments") + count(env, "gifs"), 0);
  for (const { id } of [admin, member]) {
    assert.equal(get(env, "SELECT COALESCE(avatar_mime, pending_avatar_mime) AS m FROM users WHERE id = ?", id)?.m, null);
  }
  assert.equal(get(env, "SELECT MIN(length(data)) AS n FROM image_scan_hold_chunks")?.n, png(1).length);
  assert.equal(count(env, "r2_attachment_objects") + count(env, "r2_gif_objects") + count(env, "r2_avatar_objects"), 0);
});

test("a match also clears other people's profile pictures that live only in R2, and nobody else's", async () => {
  const { env, provider, admin, member, other } = await picturesInR2();
  Object.assign(env, { IMAGE_SCAN: "off" });
  assert.equal((await upload(env, other, "/api/me/avatar", "avatar", png(1))).status, 200);
  Object.assign(env, READY);
  provider.answer = "csam";
  assert.equal((await upload(env, member, "/api/gifs", "gif", png(1))).status, 400);
  const has = (id: number) => Boolean(get(env, "SELECT COALESCE(avatar_mime, pending_avatar_mime) AS m FROM users WHERE id = ?", id)?.m);
  assert.deepEqual([has(admin.id), has(other.id), has(member.id)], [false, false, true]);
});

test("a picture R2 can't hand over right now is waited for, not skipped", async () => {
  const { env, provider, bucket } = await picturesInR2();
  bucket.down = true;
  assert.deepEqual(await runImageScanTick(env, minute(1)), { checked: 0 });
  assert.equal(get(env, "SELECT last_row FROM image_scan_progress WHERE source = 'attachment'")?.last_row, 0);
  assert.equal(get(env, "SELECT no_answers FROM image_scan_progress WHERE source = 'attachment'")?.no_answers, 1);
  assert.equal(provider.asked.length, 0);
  bucket.down = false;
  assert.deepEqual(await runImageScanTick(env, minute(2)), { checked: 1 });
  assert.equal(hex(provider.asked[0]?.bytes ?? new Uint8Array(0)), hex(png(1)));
});
