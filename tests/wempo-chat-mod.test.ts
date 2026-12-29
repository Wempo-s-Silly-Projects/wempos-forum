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

// Wempo Chat moderation from the admin panel (2026-12-19): staff-only
// pass-through to chat's /api/forum-mod/* door over the CHAT binding, with
// its own moderation key (CHAT_MOD_KEY, not the linking key) and the acting forum role; a fixed path allowlist; 503
// when chat isn't wired up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, TEST_CHAT_MOD_KEY, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, type ForgedSession, seedUser } from "./helpers/seed.ts";

const TOKEN = TEST_CHAT_MOD_KEY;

interface Seen { url: string; method: string; token: string | null; role: string | null; body: string }

function chatEnv(answer: unknown = { ok: true }, status = 200): { env: TestEnv; seen: Seen[] } {
  const seen: Seen[] = [];
  const CHAT = {
    async fetch(request: Request) {
      seen.push({
        url: request.url,
        method: request.method,
        token: request.headers.get("x-chat-mod-key"),
        role: request.headers.get("x-forum-role"),
        body: request.method === "GET" ? "" : await request.text(),
      });
      return Response.json(answer, { status });
    },
  };
  return { env: makeEnv({ CHAT, CHAT_ORIGIN: "https://chat.wempos-forum.com" }), seen };
}

let counter = 0;
async function person(env: TestEnv, role: string): Promise<ForgedSession> {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "wc" + role.slice(0, 3) + counter, role });
  return forgeSession(env.__sqlite, id);
}

test("wempo chat mod: members and guests are refused, nothing reaches chat", async () => {
  const { env, seen } = chatEnv();
  const member = await person(env, "member");
  assert.equal((await call(env, "/api/admin/wempo-chat/reports")).status, 401);
  assert.equal((await call(env, "/api/admin/wempo-chat/reports", { session: member })).status, 403);
  assert.equal(seen.length, 0);
});

test("wempo chat mod: an admin's read goes to chat with the moderation key and their role", async () => {
  const { env, seen } = chatEnv({ reports: [{ id: 1 }] });
  const admin = await person(env, "moderator");
  const response = await call(env, "/api/admin/wempo-chat/reports", { session: admin });
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { reports: [{ id: 1 }] });
  assert.equal(seen[0]?.url, "https://chat.wempos-forum.com/api/forum-mod/reports");
  assert.equal(seen[0]?.token, TOKEN);
  assert.equal(seen[0]?.role, "admin");
});

test("wempo chat mod: the owner's switch-off is forwarded with its body and only known params", async () => {
  const { env, seen } = chatEnv({ account: { username: "x", disabled: true } });
  const owner = await person(env, "admin");
  const write = await call(env, "/api/admin/wempo-chat/accounts", { method: "POST", session: owner, body: { username: "x", disabled: true } });
  assert.equal(write.status, 200);
  assert.equal(seen[0]?.role, "owner");
  assert.deepEqual(JSON.parse(seen[0]?.body ?? ""), { username: "x", disabled: true });
  await call(env, "/api/admin/wempo-chat/accounts?q=ali&evil=1", { session: owner });
  assert.equal(seen[1]?.url, "https://chat.wempos-forum.com/api/forum-mod/accounts?q=ali");
});

test("wempo chat mod: unknown paths and verbs don't reach chat", async () => {
  const { env, seen } = chatEnv();
  const admin = await person(env, "moderator");
  assert.equal((await call(env, "/api/admin/wempo-chat/../admin/reports", { session: admin })).status, 404);
  assert.equal((await call(env, "/api/admin/wempo-chat/lobby", { method: "DELETE", session: admin })).status, 404);
  assert.equal((await call(env, "/api/admin/wempo-chat/accounts", { method: "DELETE", session: admin })).status, 404);
  assert.equal(seen.length, 0);
});

test("wempo chat mod: chat's errors pass through, its outages read as 502, no binding is 503", async () => {
  const refused = chatEnv({ error: "forbidden" }, 403);
  const admin = await person(refused.env, "moderator");
  assert.equal((await call(refused.env, "/api/admin/wempo-chat/accounts", { method: "POST", session: admin, body: { username: "a", disabled: true } })).status, 403);
  const down = chatEnv({ error: "boom" }, 500);
  const admin2 = await person(down.env, "moderator");
  assert.equal((await call(down.env, "/api/admin/wempo-chat/lobby", { session: admin2 })).status, 502);
  const bare = makeEnv();
  const admin3 = await person(bare, "moderator");
  assert.equal((await call(bare, "/api/admin/wempo-chat/lobby", { session: admin3 })).status, 503);
  // A binding but no CHAT_MOD_KEY is also off; the linking key never stands in.
  const keyless = chatEnv();
  const env = { ...keyless.env, CHAT_MOD_KEY: undefined, CHAT_LINK_KEYS_CHAT: TEST_CHAT_MOD_KEY } as TestEnv;
  const admin4 = await person(env, "moderator");
  assert.equal((await call(env, "/api/admin/wempo-chat/lobby", { session: admin4 })).status, 503);
  assert.equal(keyless.seen.length, 0);
});
