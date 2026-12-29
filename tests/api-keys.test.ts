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
import { makeEnv } from "./helpers/d1.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser, seedPost } from "./helpers/seed.ts";
import type { ForgedSession, RequestOptions } from "./helpers/seed.ts";
import { FakeNode, makeFakeDocument } from "./helpers/fake-dom.ts";
import { API_KEYS_MODULE, API_KEYS_PATH, KEY_SCOPES, MAX_KEYS_PER_USER, MAX_KEY_NAME_CHARS, parseKeyName, parseKeyScopes } from "../api/api-keys.ts";
import { createApiKeysPanel, readKeys } from "#client/api-keys.js";

interface Seeded { env: TestEnv; ownerId: number; memberId: number; otherId: number; member: ForgedSession; other: ForgedSession }
interface Made { id: number; token: string; prefix: string; scopes: string[] }

async function setup(on: boolean): Promise<Seeded> {
  const env = makeEnv({ CAPTCHA: "off" });
  const ownerId = await seedUser(env.__sqlite, { username: "akowner", role: "admin" });
  const memberId = await seedUser(env.__sqlite, { username: "akmember" });
  const otherId = await seedUser(env.__sqlite, { username: "akother" });
  if (on) {
    const res = await call(env, "/api/admin/settings", { method: "PUT", session: forgeSession(env.__sqlite, ownerId), body: { key: API_KEYS_MODULE, value: true } });
    assert.equal(res.status, 200);
  }
  return { env, ownerId, memberId, otherId, member: forgeSession(env.__sqlite, memberId), other: forgeSession(env.__sqlite, otherId) };
}
const send = (s: Seeded, path: string, method: string, body?: unknown, session: ForgedSession | null = s.member): Promise<Response> => {
  const options: RequestOptions = { method, session };
  if (body !== undefined) options.body = body;
  return call(s.env, path, options);
};
const make = async (s: Seeded, name = "my script", scopes: string[] = ["whoami", "unread"], session: ForgedSession = s.member): Promise<Made> => {
  const res = await send(s, API_KEYS_PATH, "POST", { name, scopes }, session);
  assert.equal(res.status, 201);
  return await res.json<Made>();
};
const bearer = (s: Seeded, path: string, token: string | null, method = "GET"): Promise<Response> =>
  call(s.env, path, { method, headers: token === null ? {} : { Authorization: "Bearer " + token } });

test("module off: management and key routes both 404", async () => {
  const s = await setup(false);
  assert.equal((await send(s, API_KEYS_PATH, "GET")).status, 404);
  assert.equal((await bearer(s, "/api/key/whoami", "wk_" + "a".repeat(43))).status, 404);
});

test("signed out gets 401 on the management routes", async () => {
  const s = await setup(true);
  assert.equal((await send(s, API_KEYS_PATH, "GET", undefined, null)).status, 401);
  // No session means no Origin/CSRF headers either, so the write is refused (403) before the sign-in check.
  assert.ok([401, 403].includes((await send(s, API_KEYS_PATH, "POST", { name: "x", scopes: ["whoami"] }, null)).status));
});

test("a key is shown once and only its digest is stored", async () => {
  const s = await setup(true);
  const made = await make(s, "  laptop  ", ["unread", "whoami"]);
  assert.match(made.token, /^wk_[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(made.scopes, ["whoami", "unread"]);
  const row = s.env.__sqlite.prepare("SELECT name, token_hash, token_prefix FROM api_keys WHERE id = ?").get(made.id) as { name: string; token_hash: string; token_prefix: string };
  assert.equal(row.name, "laptop");
  assert.match(row.token_hash, /^[0-9a-f]{64}$/);
  assert.equal(made.token.includes(row.token_hash), false);
  assert.equal(made.token, "wk_" + made.prefix + made.token.slice(3 + made.prefix.length));
  const dump = JSON.stringify(s.env.__sqlite.prepare("SELECT * FROM api_keys").all());
  assert.equal(dump.includes(made.token), false);
  const list = await (await send(s, API_KEYS_PATH, "GET")).json<{ keys: { id: number; name: string; prefix: string; scopes: string[]; lastUsedAt: string | null }[]; max: number; scopes: string[] }>();
  assert.equal(list.max, MAX_KEYS_PER_USER);
  assert.deepEqual(list.scopes, [...KEY_SCOPES]);
  assert.deepEqual(list.keys.map((k) => [k.id, k.name, k.prefix, k.lastUsedAt]), [[made.id, "laptop", made.prefix, null]]);
  assert.equal(JSON.stringify(list).includes(made.token), false);
});

test("bad names and scopes are 400, and the sixth key is a 409", async () => {
  const s = await setup(true);
  for (const body of [{ name: "  ", scopes: ["whoami"] }, { name: "x".repeat(MAX_KEY_NAME_CHARS + 1), scopes: ["whoami"] }, { name: "ok", scopes: [] }, { name: "ok", scopes: ["write"] }, { name: "ok" }]) {
    assert.equal((await send(s, API_KEYS_PATH, "POST", body)).status, 400);
  }
  for (let i = 0; i < MAX_KEYS_PER_USER; i++) await make(s, "k" + i);
  assert.equal((await send(s, API_KEYS_PATH, "POST", { name: "one too many", scopes: ["whoami"] })).status, 409);
  await make(s, "other member is separate", ["whoami"], s.other);
});

test("a key answers whoami and unread, and remembers when it was used", async () => {
  const s = await setup(true);
  const made = await make(s);
  const who = await bearer(s, "/api/key/whoami", made.token);
  assert.equal(who.status, 200);
  assert.deepEqual(await who.json(), { id: s.memberId, username: "akmember", role: "member", scopes: ["whoami", "unread"] });
  const unread = await bearer(s, "/api/key/unread", made.token);
  assert.equal(unread.status, 200);
  assert.equal(typeof (await unread.json<{ unread: number }>()).unread, "number");
  const used = s.env.__sqlite.prepare("SELECT last_used_at FROM api_keys WHERE id = ?").get(made.id) as { last_used_at: number | null };
  assert.ok((used.last_used_at ?? 0) > 0);
});

test("an admin's key counts the same unread rows their bell does", async () => {
  const s = await setup(true);
  const made = await make(s);
  s.env.__sqlite.prepare("UPDATE users SET role = 'moderator' WHERE id = ?").run(s.memberId); // the stored admin tier
  const post = seedPost(s.env.__sqlite, { authorId: s.memberId, body: "hidden one" });
  s.env.__sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(post);
  s.env.__sqlite.prepare("INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) VALUES (?, ?, ?, 1, 'x')").run(s.memberId, post, post);
  assert.deepEqual(await (await bearer(s, "/api/key/unread", made.token)).json(), { unread: 1 });
  assert.equal((await (await bearer(s, "/api/key/whoami", made.token)).json<{ role: string }>()).role, "admin");
});

test("a key only does what its scopes say", async () => {
  const s = await setup(true);
  const made = await make(s, "narrow", ["whoami"]);
  assert.equal((await bearer(s, "/api/key/whoami", made.token)).status, 200);
  assert.equal((await bearer(s, "/api/key/unread", made.token)).status, 403);
  assert.equal((await bearer(s, "/api/key/posts", made.token)).status, 404);
});

test("anything that isn't a good key is the same 401, and keys never write", async () => {
  const s = await setup(true);
  const made = await make(s);
  for (const token of [null, "", "nope", "wk_short", "wk_" + "a".repeat(43), made.token.slice(0, -1) + (made.token.endsWith("A") ? "B" : "A")]) {
    assert.equal((await bearer(s, "/api/key/whoami", token)).status, 401);
  }
  assert.equal((await bearer(s, "/api/key/whoami", made.token, "POST")).status, 405);
  // A key is not a session: the normal routes don't accept it.
  assert.equal((await bearer(s, "/api/api-keys", made.token)).status, 401);
});

test("revoking a key kills it, and nobody else can revoke yours", async () => {
  const s = await setup(true);
  const made = await make(s);
  assert.equal((await send(s, `${API_KEYS_PATH}/${made.id}`, "DELETE", undefined, s.other)).status, 404);
  assert.equal((await bearer(s, "/api/key/whoami", made.token)).status, 200);
  assert.equal((await send(s, `${API_KEYS_PATH}/${made.id}`, "DELETE")).status, 200);
  assert.equal((await bearer(s, "/api/key/whoami", made.token)).status, 401);
  assert.equal((await send(s, `${API_KEYS_PATH}/${made.id}`, "DELETE")).status, 404);
});

test("parse helpers trim, cap and keep only known scopes", () => {
  assert.equal(parseKeyName("  hi  "), "hi");
  assert.equal(parseKeyName(""), null);
  assert.equal(parseKeyName(4), null);
  assert.deepEqual(parseKeyScopes(["unread", "whoami", "unread"]), ["whoami", "unread"]);
  assert.equal(parseKeyScopes([]), null);
  assert.equal(parseKeyScopes(["whoami", "posts"]), null);
  assert.equal(parseKeyScopes("whoami"), null);
});

test("client readKeys drops junk rows and defaults max", () => {
  const view = readKeys({ keys: [{ id: 1, name: "a", prefix: "abc", scopes: ["whoami", 3], lastUsedAt: "2026-12-17T00:00:00.000Z" }, { id: 0, name: "bad", prefix: "x" }, { id: 2, name: 5, prefix: "x" }], scopes: ["whoami"] });
  assert.deepEqual(view, { keys: [{ id: 1, name: "a", prefix: "abc", scopes: ["whoami"], lastUsedAt: "2026-12-17T00:00:00.000Z" }], max: 5, scopes: ["whoami"] });
  assert.deepEqual(readKeys(null), { keys: [], max: 5, scopes: [] });
});

const flush = async (): Promise<void> => { for (let i = 0; i < 6; i++) await new Promise<void>((resolve) => setImmediate(resolve)); };
const collect = (root: FakeNode, tag: string, out: FakeNode[] = []): FakeNode[] => {
  for (const child of root.children) { if (child.tagName === tag) out.push(child); collect(child, tag, out); }
  return out;
};

test("client panel: make a key shows the token once, delete revokes", async () => {
  const document = makeFakeDocument() as unknown as Parameters<typeof createApiKeysPanel>[1];
  const token = "wk_" + "q".repeat(43);
  const calls: [string, string | undefined][] = [];
  let keys: unknown[] = [];
  const request = (async (path: string, options?: { method?: string }): Promise<unknown> => {
    calls.push([path, options?.method]);
    if (options?.method === "POST") { keys = [{ id: 9, name: "script", prefix: "qqqqqqqq", scopes: ["whoami"], lastUsedAt: null }]; return { id: 9, token, prefix: "qqqqqqqq", scopes: ["whoami"] }; }
    if (options?.method === "DELETE") { keys = []; return { ok: true }; }
    return { keys, max: 5, scopes: ["whoami", "unread"] };
  }) as Parameters<typeof createApiKeysPanel>[2];
  const panel = createApiKeysPanel({ keys: [], max: 5, scopes: ["whoami", "unread"] }, document, request) as unknown as FakeNode;
  const inputs = collect(panel, "INPUT");
  const nameInput = inputs.find((n) => n.className === "api-keys-name") as unknown as { value: string };
  nameInput.value = "script";
  collect(panel, "FORM")[0]?.dispatch("submit");
  await flush();
  assert.deepEqual(calls.slice(0, 2), [[API_KEYS_PATH, "POST"], [API_KEYS_PATH, undefined]]);
  const shown = collect(panel, "INPUT").find((n) => n.className === "api-keys-token") as unknown as { value: string } | undefined;
  assert.equal(shown?.value, token);
  const remove = collect(panel, "BUTTON").find((b) => b.className === "button button-quiet");
  remove?.dispatch("click");
  await flush();
  assert.ok(calls.some(([p, m]) => p === `${API_KEYS_PATH}/9` && m === "DELETE"));
  assert.equal(collect(panel, "LI").length, 0);
});
