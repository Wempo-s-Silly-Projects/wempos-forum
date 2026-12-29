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

// invite_only (Discourse-parity E2): off by default; while on, sign-up needs
// a staff-made code. Pins GHSA-6wj5-4ph2-c7qg (a code can't be spent more
// times than it allows, even in parallel), GHSA-x8w7-rwmr-w278 (a code never
// reaches an existing account), GHSA-cvp5-h7p8-mjj6 (bounded fields) and the
// staff-only code desk.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedBan, seedUser } from "./helpers/seed.ts";
import { INVITE_CODE_PREFIX } from "../api/invite-codes.ts";
import { settingsForVisitor } from "../api/core/login-required.ts";

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "io" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}

type Person = Awaited<ReturnType<typeof person>>;
type Codes = { codes: { id: string; left: number; by: string }[] };
const PASSWORD = "correct-horse-battery";
const listCodes = (env: TestEnv, who: Person) => call(env, "/api/admin/invite-codes", { session: who.session });
const setSetting = (env: TestEnv, owner: Person, key: string, value: unknown) =>
  call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key, value } });

async function setup({ on = true }: { on?: boolean } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const staff = await person(env, "moderator");
  const member = await person(env);
  if (on) assert.equal((await setSetting(env, owner, "invite_only", true)).status, 200);
  return { env, owner, staff, member };
}

const register = (env: TestEnv, username: string, inviteCode?: unknown) => call(env, "/api/auth/register", {
  method: "POST", session: forgeSession(env.__sqlite, null),
  body: { username, password: PASSWORD, consent: { agree: true, country: "CA" }, age: { birthYear: 1990, birthMonth: 1 }, ...(inviteCode === undefined ? {} : { inviteCode }) },
});
const makeCode = async (env: TestEnv, who: Person | null, body: Record<string, unknown> = {}) => call(env, "/api/admin/invite-codes", { method: "POST", session: who?.session ?? null, body });
const left = (env: TestEnv) => (env.__sqlite.prepare("SELECT value FROM site_settings WHERE key LIKE 'invite_code.%'").all() as { value: string }[])
  .map((row) => (JSON.parse(row.value) as { left: number }).left);

test("off by default: anyone can sign up without a code", async () => {
  const { env } = await setup({ on: false });
  assert.equal((await register(env, "freebird")).status, 201);
});

test("on: no code, a junk code or an unknown code can't sign up", async () => {
  const { env } = await setup();
  for (const code of [undefined, "", "nope", "A".repeat(500), 42, "x".repeat(22)]) {
    const response = await register(env, "nocode" + counter++, code);
    assert.equal(response.status, 403, String(code));
  }
  assert.equal((env.__sqlite.prepare("SELECT COUNT(*) AS n FROM users WHERE username_key LIKE 'nocode%'").get() as { n: number }).n, 0);
});

test("only staff make, list and revoke codes; the code itself is never stored", async () => {
  const { env, staff, member } = await setup();
  assert.equal((await makeCode(env, member)).status, 403);
  assert.ok([401, 403].includes((await makeCode(env, null)).status));
  assert.equal((await listCodes(env, member)).status, 403);
  const banned = await person(env, "moderator");
  seedBan(env.__sqlite, banned.id);
  assert.notEqual((await makeCode(env, banned)).status, 201);
  const made = await makeCode(env, staff, { uses: 2, days: 3 });
  assert.equal(made.status, 201);
  const { code } = await made.json<{ code: string }>();
  assert.match(code, /^[A-Za-z0-9_-]{16,64}$/);
  const raw = env.__sqlite.prepare("SELECT key, value FROM site_settings WHERE key LIKE 'invite_code.%'").all();
  assert.equal(raw.length, 1);
  assert.ok(!JSON.stringify(raw).includes(code), "only the hash is stored");
  const list = await (await listCodes(env, staff)).json<Codes>();
  assert.equal(list.codes.length, 1);
  assert.equal(list.codes[0]?.left, 2);
  assert.ok(!JSON.stringify(list).includes(code));
  const gone = await call(env, "/api/admin/invite-codes/" + (list.codes[0] ?? assert.fail("a code")).id, { method: "DELETE", session: staff.session });
  assert.equal(gone.status, 200);
  assert.equal((await register(env, "afterrevoke", code)).status, 403);
});

test("bounded fields (GHSA-cvp5): uses 1-50, days 1-30, whole numbers only", async () => {
  const { env, staff } = await setup();
  for (const body of [{ uses: 0 }, { uses: 51 }, { days: 31 }, { uses: 1.5 }, { uses: "9" }, { days: 1e12 }]) {
    assert.equal((await makeCode(env, staff, body)).status, 400, JSON.stringify(body));
  }
});

test("a code signs up exactly as many people as it allows, then stops", async () => {
  const { env, staff } = await setup();
  const { code } = await (await makeCode(env, staff, { uses: 2 })).json<{ code: string }>();
  assert.equal((await register(env, "first1", code)).status, 201);
  assert.equal((await register(env, "second2", code)).status, 201);
  assert.equal((await register(env, "third3", code)).status, 403);
  assert.deepEqual(left(env), [0]);
  const row = env.__sqlite.prepare("SELECT role FROM users WHERE username_key = 'first1'").get() as { role: string };
  assert.equal(row.role, "member", "a code grants nothing beyond a member account");
});

test("parallel sign-ups can't overspend the last use (GHSA-6wj5)", async () => {
  const { env, staff } = await setup();
  const { code } = await (await makeCode(env, staff, { uses: 1 })).json<{ code: string }>();
  const results = await Promise.all(["race1", "race2", "race3", "race4"].map((name) => register(env, name, code)));
  assert.equal(results.filter((response) => response.status === 201).length, 1);
  assert.deepEqual(left(env), [0]);
});

test("a taken username gives the use back; a code can't reach an existing account (GHSA-x8w7)", async () => {
  const { env, staff, member } = await setup();
  const { code } = await (await makeCode(env, staff, { uses: 1 })).json<{ code: string }>();
  const taken = (env.__sqlite.prepare("SELECT username FROM users WHERE id = ?").get(member.id) as { username: string }).username;
  const clash = await register(env, taken, code);
  assert.equal(clash.status, 409);
  assert.ok(!clash.headers.get("Set-Cookie")?.includes("wempo_session="), "no session for the existing account");
  assert.deepEqual(left(env), [1], "the use came back");
  assert.equal((await register(env, "freshname", code)).status, 201);
});

test("an expired code doesn't work", async () => {
  const { env, staff } = await setup();
  const { code } = await (await makeCode(env, staff, { uses: 5, days: 1 })).json<{ code: string }>();
  env.__sqlite.prepare("UPDATE site_settings SET value = json_set(value, '$.expires', 1) WHERE key LIKE ?").run(INVITE_CODE_PREFIX + "%");
  assert.equal((await register(env, "toolate", code)).status, 403);
  const list = await (await listCodes(env, staff)).json<Codes>();
  assert.equal(list.codes.length, 0, "expired codes drop off the list");
});

test("guests on a login_required site still learn invite_only, and nothing else", async () => {
  const { env, owner } = await setup();
  await setSetting(env, owner, "login_required", true);
  await setSetting(env, owner, "global_notice", "secret notice");
  const request = new Request("https://forum.test/signin");
  const shown = await settingsForVisitor(request, env, { login_required: true, invite_only: true, global_notice: "secret notice" });
  assert.deepEqual(shown, { login_required: true, invite_only: true });
});

test("desk panel: lists codes, shows a new code once as text, revokes", async () => {
  const { asFake, makeFakeDocument, toDom } = await import("./helpers/fake-dom.ts");
  const { createInviteCodesPanel } = await import("#client/desk/invite-codes.js");
  const document = makeFakeDocument();
  const calls: [string, string, unknown][] = [];
  let codes = [{ id: "a".repeat(64), left: 3, expiresAt: "2027-01-01T00:00:00.000Z" }];
  const request = async (path: string, options: { method?: string; body?: unknown } = {}) => {
    calls.push([options.method || "GET", path, options.body]);
    if (options.method === "POST") return { code: "<b>Code_123456789012</b>" };
    if (options.method === "DELETE") { codes = []; return { ok: true }; }
    return { codes };
  };
  const panel = createInviteCodesPanel(toDom(document), request, "https://forum.test");
  await panel.ready;
  const fakePanel = asFake(panel);
  const list = fakePanel.querySelector(".invite-codes-list") ?? assert.fail("codes list");
  assert.equal(list.children.length, 1);
  const make = (fakePanel.querySelector(".invite-codes-form") ?? assert.fail("codes form")).querySelector("button") ?? assert.fail("make button");
  make.dispatch("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  const fresh = fakePanel.querySelector(".invite-codes-fresh") ?? assert.fail("fresh code line");
  // No locale table loads here, so t() answers with the key; what matters is
  // that the line is one text node, never parsed markup.
  assert.ok(fresh.textContent.length > 0, "the new code is shown");
  assert.equal(fresh.children.length, 0, "painted as plain text");
  assert.deepEqual(calls.find((entry) => entry[0] === "POST")?.[2], { uses: 1, days: 1 });
  (list.querySelector("button") ?? assert.fail("revoke button")).dispatch("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.ok(calls.some((entry) => entry[0] === "DELETE" && entry[1].endsWith("a".repeat(64))));
});

test("a refused invite code says why, and the button works again", async () => {
  const { asFake, makeFakeDocument, toDom } = await import("./helpers/fake-dom.ts");
  const { createInviteCodesPanel } = await import("#client/desk/invite-codes.js");
  const request = async (_path: string, options: { method?: string } = {}) => {
    if (options.method === "POST") throw new Error("pick uses from 1 to 50.");
    return { codes: [] };
  };
  const panel = createInviteCodesPanel(toDom(makeFakeDocument()), request, "https://forum.test");
  await panel.ready;
  const make = asFake(panel).querySelector(".invite-codes-form")?.querySelector("button") ?? assert.fail("make button");
  make.dispatch("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(asFake(panel).querySelector(".invite-codes-fresh")?.textContent, "pick uses from 1 to 50.");
  assert.equal(make.disabled, false);
});

// Security audit #19: a code stops working once its issuer is no longer an
// admin, or is banned; the desk shows who made each code.
test("codes die with their issuer's admin role or a ban", async () => {
  const { env, owner, staff } = await setup();
  const demoted = await makeCode(env, staff, { uses: 5 });
  assert.equal(demoted.status, 201);
  const banned = await person(env, "moderator");
  const bannedCode = await makeCode(env, banned, { uses: 5 });
  assert.equal(bannedCode.status, 201);
  const kept = await makeCode(env, owner, { uses: 5 });

  const before = await (await listCodes(env, owner)).json<Codes>();
  assert.equal(before.codes.length, 3);
  assert.ok(before.codes.every((code) => typeof code.by === "string" && code.by.length > 0));

  env.__sqlite.prepare("UPDATE users SET role = 'member' WHERE id = ?").run(staff.id);
  seedBan(env.__sqlite, banned.id);

  assert.notEqual((await register(env, "iodemoted1", (await demoted.json<{ code: string }>()).code)).status, 201);
  assert.notEqual((await register(env, "iobanned1", (await bannedCode.json<{ code: string }>()).code)).status, 201);
  assert.equal((await register(env, "iokept1", (await kept.json<{ code: string }>()).code)).status, 201);
  const after = await (await listCodes(env, owner)).json<Codes>();
  assert.equal(after.codes.length, 1, "only the owner's code is still live");
});
