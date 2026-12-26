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

// A picture that was taken down stays down: every route that stores or
// approves an image checks the same list. Each test drives the real routes
// with small generated files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, ORIGIN, seedUser } from "./helpers/seed.ts";
import worker from "../worker.ts";

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const username = "ri" + role.slice(0, 3) + counter;
  const id = await seedUser(env.__sqlite, { username, role });
  return { id, username, session: forgeSession(env.__sqlite, id) };
}
type Person = Awaited<ReturnType<typeof person>>;
async function setup() {
  const env = makeEnv({ CAPTCHA: "off" });
  const admin = await person(env, "moderator");
  const member = await person(env);
  const other = await person(env);
  return { env, db: env.__sqlite, admin, member, other };
}
const send = (env: TestEnv, who: Person | null, method: string, path: string, body?: unknown) =>
  call(env, path, { method, session: who?.session ?? null, body });
const get = (env: TestEnv, sql: string, ...args: (string | number)[]) => env.__sqlite.prepare(sql).get(...args) as Record<string, unknown> | undefined;
const errorOf = async (res: Response) => String((await res.json<{ error?: string }>()).error);

// ---- plain generated image bytes ----
const ascii = (text: string) => Uint8Array.from([...text].map((c) => c.charCodeAt(0)));
const concat = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((part) => [...part]));
const u32be = (n: number) => Uint8Array.from([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const chunk = (type: string, data = new Uint8Array(0)) => concat(u32be(data.length), ascii(type), data, new Uint8Array(4));
const png = () => concat(
  Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", concat(u32be(8), u32be(8), Uint8Array.from([8, 6, 0, 0, 0]))), chunk("IDAT", Uint8Array.from([0])), chunk("IEND"),
);
const hex = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const takeDown = (env: TestEnv, hash: string) => {
  const id = Number(env.__sqlite.prepare(
    "INSERT INTO ncii_requests (locations, details, acting_for, good_faith, signature, contact, created_at, due_at) VALUES ('x', '', 'self', 1, 's', 'c', ?, ?)",
  ).run(now(), now()).lastInsertRowid);
  env.__sqlite.prepare("INSERT INTO ncii_hashes (hash, request_id, created_at) VALUES (?, ?, ?)").run(hash, id, now());
};
const upload = (env: TestEnv, who: Person, path: string, field: string, bytes: Uint8Array, extra: Record<string, string> = {}) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(extra)) form.append(key, value);
  form.append(field, new File([bytes], "x.png", { type: "image/png" }));
  const headers = { Origin: ORIGIN, Cookie: who.session.cookie, "X-CSRF-Token": who.session.csrf };
  return worker.fetch(new Request(ORIGIN + path, { method: "POST", headers, body: form }), env, { waitUntil() {} } as unknown as ExecutionContext);
};

// ---- the checks ----

test("a file removed under a take-it-down request is refused at every upload door", async () => {
  const { env, member, admin, other } = await setup();
  const bytes = png();
  takeDown(env, hex(bytes));
  for (const who of [member, admin]) {
    const doors: [string, Response][] = [
      ["gif", await upload(env, who, "/api/gifs", "gif", bytes)],
      ["avatar", await upload(env, who, "/api/me/avatar", "avatar", bytes)],
      ["emoji", await upload(env, who, "/api/emoji", "image", bytes, { name: "sg_" + who.id })],
      ["post", await upload(env, who, "/api/posts", "images", bytes, { body: "hi" })],
    ];
    const thread = await send(env, who, "POST", "/api/dm/threads", { userId: other.id });
    const threadId = Number((await thread.json<{ thread?: { id: number }; id?: number }>()).thread?.id ?? get(env, "SELECT MAX(id) AS id FROM dm_threads")?.id);
    doors.push(["dm", await upload(env, who, `/api/dm/threads/${threadId}/images`, "image", bytes)]);
    for (const [door, res] of doors) {
      assert.equal(res.status, 400, door);
      assert.match(await errorOf(res), /can't be (posted|sent)/, door);
    }
  }
  assert.equal(get(env, "SELECT COUNT(*) AS n FROM gifs")?.n, 0);
  assert.equal(get(env, "SELECT COUNT(*) AS n FROM community_emoji")?.n, 0);
});

test("waiting GIFs, emoji and profile pictures of a removed file can't be approved, and an approved GIF can't be posted", async () => {
  const { env, db, member, admin } = await setup();
  const bytes = png();
  const gifId = String((await (await upload(env, member, "/api/gifs", "gif", bytes)).json<{ id: string }>()).id);
  assert.equal((await upload(env, member, "/api/me/avatar", "avatar", bytes)).status, 200);
  const emoji = await (await upload(env, member, "/api/emoji", "image", bytes, { name: "sgwait" })).json<{ id: number }>();
  takeDown(env, hex(bytes));
  db.prepare("INSERT INTO revoked_attachment_hashes (hash, revoked_at) VALUES (?, ?)").run(hex(bytes), now());
  assert.equal((await send(env, admin, "POST", `/api/admin/gifs/${gifId}/approve`)).status, 409);
  assert.equal(get(env, "SELECT status FROM gifs WHERE id = ?", gifId)?.status, "pending");
  assert.equal(get(env, "SELECT COUNT(*) AS n FROM revoked_attachment_hashes")?.n, 1, "the revocation stays");
  assert.equal((await send(env, admin, "POST", `/api/admin/avatars/${member.id}/approve`)).status, 409);
  assert.equal(get(env, "SELECT avatar_status AS s FROM users WHERE id = ?", member.id)?.s, "pending");
  assert.equal((await send(env, admin, "POST", `/api/admin/emoji/${emoji.id}/approve`)).status, 409);
  assert.equal(get(env, "SELECT status FROM community_emoji WHERE id = ?", emoji.id)?.status, "pending");
  // An approval from before this check: the library row can't reach a post.
  db.prepare("DELETE FROM revoked_attachment_hashes").run();
  db.prepare("UPDATE gifs SET status = 'approved' WHERE id = ?").run(gifId);
  assert.equal((await send(env, member, "POST", "/api/posts", { body: "hi", gifIds: [gifId] })).status, 400);
  // Rejecting still works.
  assert.equal((await send(env, admin, "POST", `/api/admin/avatars/${member.id}/reject`)).status, 200);
});
