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
import { crc32, deflateSync } from "node:zlib";
import { handleAvatarRoutes, MAX_AVATAR_BYTES } from "../api/avatars.js";
import { createSession } from "../api/core/auth.js";
import { HttpError } from "../api/core/errors.js";
import { imageResponse, inspectImageUpload, sanitizeImage, sniffImageMime } from "../api/core/images.js";
import { testEnv } from "./helpers/d1.js";

const NOW = Math.floor(Date.now() / 1000);
const ORIGIN = "https://forum.test";

function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(new TextEncoder().encode(type), 4);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

const concat = (...parts) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
};

/** A real 1x1 PNG, optionally carrying a tEXt chunk the sanitizer must drop. */
function png(withText = false) {
  const ihdr = new Uint8Array([0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]);
  const parts = [new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), pngChunk("IHDR", ihdr)];
  if (withText) parts.push(pngChunk("tEXt", new TextEncoder().encode("GPS\0secret place")));
  parts.push(pngChunk("IDAT", deflateSync(new Uint8Array([0, 255, 0, 0]))), pngChunk("IEND", new Uint8Array()));
  return concat(...parts);
}

/** A minimal baseline JPEG skeleton with an APP1 (EXIF) segment and a comment. */
function jpeg() {
  const segment = (marker, body) => concat(new Uint8Array([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 255]), body);
  return concat(
    new Uint8Array([0xff, 0xd8]),
    segment(0xe0, new TextEncoder().encode("JFIF\0\x01\x01\0\0\x01\0\x01\0\0")),
    segment(0xe1, new TextEncoder().encode("Exif\0\0secret")),
    segment(0xfe, new TextEncoder().encode("comment")),
    segment(0xc0, new Uint8Array([8, 0, 1, 0, 1, 1, 1, 0x11, 0])),
    segment(0xda, new Uint8Array([1, 1, 0, 0, 0x3f, 0])),
    new Uint8Array([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]),
    new Uint8Array([0xff, 0xd9]),
  );
}

function webp(extra = "EXIF") {
  const chunk = (tag, data) => {
    const head = new Uint8Array(8);
    head.set(new TextEncoder().encode(tag));
    new DataView(head.buffer).setUint32(4, data.length, true);
    return concat(head, data, data.length % 2 ? new Uint8Array(1) : new Uint8Array());
  };
  const body = concat(new TextEncoder().encode("WEBP"), chunk("VP8L", new Uint8Array([0x2f, 0, 0, 0, 0])), chunk(extra, new TextEncoder().encode("secret")));
  const head = new Uint8Array(8);
  head.set(new TextEncoder().encode("RIFF"));
  new DataView(head.buffer).setUint32(4, body.length, true);
  return concat(head, body);
}

const hasText = (bytes, text) => Buffer.from(bytes).includes(text);

test("images: only the parts a picture needs are kept, so unknown ones can't carry a note", () => {
  const bytesOf = (text) => new TextEncoder().encode(text);
  const app = (name, data) => concat(new Uint8Array([0x21, 0xff, 11]), bytesOf(name), new Uint8Array([data.length]), data, new Uint8Array([0]));
  const head = concat(bytesOf("GIF89a"), new Uint8Array([1, 0, 1, 0, 0, 0, 0]));
  const loop = app("NETSCAPE2.0", new Uint8Array([1, 0, 0]));
  const timing = new Uint8Array([0x21, 0xf9, 4, 0, 10, 0, 0, 0]);
  const frame = new Uint8Array([0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 1, 0, 0]);
  const end = new Uint8Array([0x3b]);
  const clean = concat(head, loop, timing, frame, end);
  const withNotes = concat(head, loop, app("XMP DataXMP", bytesOf("secret place")), new Uint8Array([0x21, 0x99, 2, 65, 66, 0]), timing, frame, end);
  assert.deepEqual(sanitizeImage(withNotes).bytes, clean, "the loop and the timing stay, the notes go");
  assert.deepEqual(sanitizeImage(clean).bytes, clean);

  const parts = png();
  const afterHeader = 8 + 25;
  const withPngPart = concat(parts.subarray(0, afterHeader), pngChunk("gAMA", new Uint8Array([0, 0, 177, 143])),
    pngChunk("noTe", bytesOf("secret place")), parts.subarray(afterHeader));
  const cleanPng = sanitizeImage(withPngPart).bytes;
  assert.ok(!hasText(cleanPng, "secret place") && hasText(cleanPng, "gAMA"));

  const cleanWebp = sanitizeImage(webp("NOTE")).bytes;
  assert.ok(!hasText(cleanWebp, "secret") && hasText(cleanWebp, "VP8L"));
});

test("images: sniffing and metadata stripping", async () => {
  assert.equal(sniffImageMime(png()), "image/png");
  assert.equal(sniffImageMime(jpeg()), "image/jpeg");
  assert.equal(sniffImageMime(webp()), "image/webp");
  assert.equal(sniffImageMime(new TextEncoder().encode("GIF89a......")), "image/gif");
  assert.equal(sniffImageMime(new TextEncoder().encode("<svg></svg>  ")), null);
  assert.equal(sniffImageMime("not bytes"), null);

  const cleanPng = sanitizeImage(png(true));
  assert.ok(!hasText(cleanPng.bytes, "secret place"));
  assert.deepEqual(sanitizeImage(png()).bytes, png());
  assert.equal(sanitizeImage(png().subarray(0, 40)), null, "a PNG cut before IEND is refused");

  const cleanJpeg = sanitizeImage(jpeg()).bytes;
  assert.ok(!hasText(cleanJpeg, "Exif") && !hasText(cleanJpeg, "comment") && !hasText(cleanJpeg, "JFIF"));
  assert.equal(cleanJpeg.at(-1), 0xd9);

  const cleanWebp = sanitizeImage(webp()).bytes;
  assert.ok(!hasText(cleanWebp, "secret"));
  assert.equal(new DataView(cleanWebp.buffer).getUint32(4, true), cleanWebp.length - 8, "RIFF size is rewritten");

  const gif = concat(new TextEncoder().encode("GIF89a"), new Uint8Array([1, 0, 1, 0, 0, 0, 0]),
    new Uint8Array([0x21, 0xfe, 3]), new TextEncoder().encode("hey"), new Uint8Array([0]),
    new Uint8Array([0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 0x01, 0]), new Uint8Array([0x3b]));
  const cleanGif = sanitizeImage(gif).bytes;
  assert.ok(!hasText(cleanGif, "hey"));
  assert.equal(cleanGif.at(-1), 0x3b);

  const inspected = await inspectImageUpload(png(true));
  assert.equal(inspected.mime, "image/png");
  assert.deepEqual([inspected.width, inspected.height], [1, 1]);
  assert.equal(await inspectImageUpload(new TextEncoder().encode("RIFF\0\0\0\0WEBPnope")), null);
  assert.equal(imageResponse(png(), "image/jpeg", "no-store"), null, "bytes that don't match the saved type aren't served");
  const served = imageResponse(png(), "image/png", "no-store");
  assert.equal(served.headers.get("Content-Type"), "image/png");
  assert.equal(served.headers.get("X-Content-Type-Options"), "nosniff");
});

function forum() {
  const env = testEnv();
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync();
  const users = [[1, "member", 0], [2, "member", 0], [3, "moderator", 1]];
  for (const [id, role, totp] of users) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role, totp_enabled) VALUES (?, ?, ?, 's', 'h', ?, ?, ?)", id, "m" + id, "m" + id, NOW - 86400, role, totp);
    run("INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'CA', '', '18+', ?)", id, NOW);
  }
  return { env, run };
}

async function caller(env, userId) {
  const minted = userId ? await createSession(new Request(ORIGIN), env, userId) : null;
  const headers = minted
    ? { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", Cookie: minted.setCookie.split(";")[0], "X-CSRF-Token": minted.csrfToken }
    : { Origin: ORIGIN };
  return async (method, path, body) => {
    const typed = typeof body === "string" ? { ...headers, "Content-Type": "application/json" } : headers;
    const request = new Request(ORIGIN + path, { method, headers: typed, body });
    const url = new URL(request.url);
    return handleAvatarRoutes(request, env, url, url.pathname, method);
  };
}

const upload = (bytes) => {
  const form = new FormData();
  form.set("avatar", new File([bytes], "me.png", { type: "image/png" }));
  return form;
};
const rejects = (promise, status) => assert.rejects(promise, (e) => e instanceof HttpError && e.status === status);

test("avatars: member upload waits for review; only they and admins see it", async () => {
  const { env } = forum();
  const member = await caller(env, 1);
  const other = await caller(env, 2);
  const admin = await caller(env, 3);
  const guest = await caller(env, null);

  const saved = await (await member("POST", "/api/me/avatar", upload(png(true)))).json();
  assert.equal(saved.avatarStatus, "pending");
  assert.match(saved.avatarUrl, /^\/api\/avatars\/1\?v=/);

  const own = await member("GET", "/api/avatars/1");
  assert.equal(own.headers.get("Cache-Control"), "private, no-store");
  assert.ok(!hasText(new Uint8Array(await own.arrayBuffer()), "secret place"), "stored bytes are stripped");
  assert.equal((await admin("GET", "/api/avatars/1")).status, 200);
  await rejects(other("GET", "/api/avatars/1"), 404);
  await rejects(guest("GET", "/api/avatars/1"), 404);

  const queue = await (await admin("GET", "/api/admin/avatars")).json();
  assert.equal(queue.avatars.length, 1);
  assert.equal(queue.avatars[0].userId, 1);
  await rejects(member("GET", "/api/admin/avatars"), 403);

  await rejects(admin("POST", "/api/admin/avatars/1/approve", JSON.stringify({ pendingVersion: "stale" })), 409);
  await admin("POST", "/api/admin/avatars/1/approve", JSON.stringify({ pendingVersion: queue.avatars[0].pendingVersion }));
  const pub = await guest("GET", "/api/avatars/1?v=" + queue.avatars[0].pendingVersion);
  assert.equal(pub.headers.get("Cache-Control"), "public, max-age=31536000, immutable");
  assert.equal((await guest("GET", "/api/avatars/1")).headers.get("Cache-Control"), "public, max-age=3600");
  await rejects(admin("POST", "/api/admin/avatars/1/reject"), 409);
  await rejects(admin("POST", "/api/admin/avatars/99/approve"), 404);
});

test("avatars: reject keeps the old picture; admins skip review", async () => {
  const { env } = forum();
  const member = await caller(env, 1);
  const admin = await caller(env, 3);
  await member("POST", "/api/me/avatar", upload(png()));
  const { avatars: [{ pendingVersion }] } = await (await admin("GET", "/api/admin/avatars")).json();
  await admin("POST", "/api/admin/avatars/1/approve", JSON.stringify({ pendingVersion }));
  await member("POST", "/api/me/avatar", upload(jpeg()));
  await admin("POST", "/api/admin/avatars/1/reject");
  const row = await env.FORUM_DB.prepare("SELECT avatar_status, avatar_mime, pending_avatar_mime FROM users WHERE id = 1").first();
  assert.deepEqual({ ...row }, { avatar_status: "approved", avatar_mime: "image/png", pending_avatar_mime: null });

  const own = await (await admin("POST", "/api/me/avatar", upload(png()))).json();
  assert.equal(own.avatarStatus, "approved");
});

test("avatars: upload refusals", async () => {
  const { env, run } = forum();
  const member = await caller(env, 1);
  await rejects(member("POST", "/api/me/avatar", JSON.stringify({})), 415);
  await rejects(member("POST", "/api/me/avatar", new FormData()), 400);
  await rejects(member("POST", "/api/me/avatar", upload(new TextEncoder().encode("<svg onload=alert(1)>   "))), 415);
  await rejects(member("POST", "/api/me/avatar", upload(png().subarray(0, 50))), 400);
  await rejects(member("POST", "/api/me/avatar", upload(new Uint8Array(MAX_AVATAR_BYTES + 1))), 413);
  await rejects(member("GET", "/api/avatars/0"), 404);
  await rejects(member("POST", "/api/avatars/1"), 405);
  run("INSERT INTO bans (user_id, reason, created_at) VALUES (1, 'x', ?)", NOW);
  await rejects(member("POST", "/api/me/avatar", upload(png())), 403);
  assert.equal(handleAvatarRoutes(new Request(ORIGIN), env, null, "/api/me/avatar", "GET"), null);
});
