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

// One-use links that let old members into their imported accounts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";
import { writeMembers } from "../api/import/writer.ts";
import { parseClaimToken } from "../api/import/claim.ts";

const PASSWORD = "correct horse battery staple 42";
type Session = ReturnType<typeof forgeSession>;

async function world() {
  const env = makeEnv();
  const owner = forgeSession(env.__sqlite, await seedUser(env.__sqlite, { username: "owner", role: "admin" }));
  env.__sqlite.prepare("INSERT INTO import_jobs (id, source, status, community_name, settings_json, runner_json, created_at, updated_at) VALUES (1, 'phpbb', 'done', 'Old Place', '{}', '{}', 1, 1)").run();
  await writeMembers(env, 1, [
    { sourceId: "7", displayName: "Alice", sourceUsername: "alice" },
    { sourceId: "é/8", displayName: "Alicia", sourceUsername: "alicia" },
    { sourceId: "9", displayName: "AliBot", sourceUsername: "alibot", isBot: true },
    { sourceId: "10", displayName: "Gone", sourceUsername: "gone", anonymise: true },
  ]);
  return { env, owner };
}

const link = async (env: TestEnv, session: Session, sourceId: string) =>
  call(env, "/api/admin/import/claim-link", { method: "POST", session, body: { jobId: 1, sourceId } });
const tokenOf = async (res: Response): Promise<string> => (await res.json<{ link: string }>()).link.split("#claim=")[1] ?? "";
const claim = async (env: TestEnv, token: unknown, password: unknown = PASSWORD) =>
  call(env, "/api/auth/claim", { method: "POST", session: forgeSession(env.__sqlite, null), body: { token, password } });
const login = async (env: TestEnv, username: string) =>
  call(env, "/api/auth/login", { method: "POST", session: forgeSession(env.__sqlite, null), body: { username, password: PASSWORD } });

test("the owner finds unclaimed people only: no bots, no shared former member", async () => {
  const { env, owner } = await world();
  const names = async (q: string) => (await (await call(env, "/api/admin/import/members?q=" + q, { session: owner })).json<{ members: { username: string }[] }>()).members.map((m) => m.username);
  assert.deepEqual(await names("ali"), ["Alice", "Alicia"]);
  assert.deepEqual(await names("former"), []);
  assert.deepEqual(await names(""), []);
  assert.deepEqual(await names("%25"), [], "no wildcards");
});

test("a link signs one old member in, once, and only its hash is stored", async () => {
  const { env, owner } = await world();
  const made = await link(env, owner, "é/8");
  assert.equal(made.status, 201);
  const token = await tokenOf(made);
  assert.equal(parseClaimToken(token)?.sourceId, "é/8");
  const stored = JSON.stringify(env.__sqlite.prepare("SELECT * FROM import_members").all());
  assert.ok(!stored.includes(token) && !stored.includes(token.split(".")[3] ?? "?"));
  assert.equal((await login(env, "alicia")).status, 401, "not before the claim");
  assert.equal((await claim(env, token, "short")).status, 400, "a weak password is refused");
  const done = await claim(env, token);
  assert.deepEqual([done.status, await done.json()], [200, { username: "Alicia" }], "and didn't use the link up");
  assert.equal((await login(env, "alicia")).status, 200);
  assert.equal((await login(env, "alice")).status, 401, "nobody else's account opened");
  assert.equal((await claim(env, token, PASSWORD + "x")).status, 400, "one use");
  assert.equal((await link(env, owner, "é/8")).status, 404, "a claimed account gets no new link");
});

test("a newer link replaces the old one, and changed or expired tokens fail", async (t) => {
  const { env, owner } = await world();
  const first = await tokenOf(await link(env, owner, "7"));
  const second = await tokenOf(await link(env, owner, "7"));
  assert.equal((await claim(env, first)).status, 400);
  const parts = second.split(".");
  const swapped = [parts[0], Buffer.from("é/8").toString("base64url"), parts[2], parts[3]].join(".");
  const longer = [parts[0], parts[1], String(Number(parts[2]) + 9_999), parts[3]].join(".");
  for (const bad of [swapped, longer, "", null, "1.a.b.c", second + "x", "1.____." + parts[2] + "." + parts[3]]) {
    assert.equal((await claim(env, bad)).status, 400, String(bad));
  }
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 15 * 86_400_000 });
  assert.equal((await claim(env, second)).status, 400, "expired");
});

test("bots and the former member get no link; only the owner can make one", async () => {
  const { env, owner } = await world();
  for (const id of ["9", "10", "~former-member", "nope"]) assert.equal((await link(env, owner, id)).status, 404, id);
  const token = await tokenOf(await link(env, owner, "7"));
  env.__sqlite.prepare("UPDATE users SET role = 'moderator' WHERE username_key = 'alice'").run();
  assert.equal((await claim(env, token)).status, 400, "an account made staff since can't be claimed");
  assert.equal((await link(env, owner, "7")).status, 404);
  for (const role of ["member", "moderator"] as const) {
    const other = forgeSession(env.__sqlite, await seedUser(env.__sqlite, { username: "x_" + role, role }));
    assert.equal((await link(env, other, "7")).status, 403, role);
    assert.equal((await call(env, "/api/admin/import/members?q=ali", { session: other })).status, 403, role);
  }
});

test("a wrong password on an unclaimed account costs the same work as on a real one", async (t) => {
  const { env } = await world();
  const derive = t.mock.method(crypto.subtle, "deriveBits");
  for (const name of ["Alice", "nobody_here"]) {
    const before = derive.mock.callCount();
    assert.equal((await login(env, name)).status, 401);
    assert.equal(derive.mock.callCount() - before, 1, name);
  }
});
