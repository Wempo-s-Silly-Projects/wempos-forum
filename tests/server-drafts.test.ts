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

// Server-side drafts (Discourse-parity A23, module server-drafts): off by
// default; owner-only rows keyed by a short fixed-shape key, body capped at
// the composer limit, count cap + age prune on every save; the client mirror
// restores a newer server copy and pushes a newer local one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedBan, seedUser } from "./helpers/seed.ts";
import { SERVER_DRAFTS_MODULE } from "../api/server-drafts.ts";
import { type DraftRequest, attachServerDrafts, clearServerDraft, discardServerDraft, serverDraftKey, serverDraftPath } from "../src/client/server-drafts.ts";

const DAY = 86400;
type Person = Awaited<ReturnType<typeof person>>;
let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "sd" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const put = (env: TestEnv, owner: Person, key: string, value: unknown) => call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key, value } });
const path = (key: string) => "/api/drafts/" + encodeURIComponent(key);
const save = (env: TestEnv, who: Person, key: string, body: unknown) => call(env, path(key), { method: "PUT", session: who.session, body: { body } });
const load = async (env: TestEnv, who: Person, key: string) =>
  (await call(env, path(key), { session: who.session })).json() as Promise<{ draft: { body: string; savedAt: number } | null }>;
const keys = (env: TestEnv, userId: number) => env.__sqlite.prepare("SELECT draft_key FROM user_drafts WHERE user_id = ? ORDER BY draft_key").all(userId).map((r) => (r as { draft_key: string }).draft_key);

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const member = await person(env);
  if (on) assert.equal((await put(env, owner, SERVER_DRAFTS_MODULE, true)).status, 200);
  return { env, owner, member };
}

test("off by default: the drafts route is a 404", async () => {
  const { env, member } = await setup({ on: false });
  assert.equal((await call(env, path("reply:1"), { session: member.session })).status, 404);
  assert.equal((await save(env, member, "reply:1", "hi")).status, 404);
});

test("save then load round-trips, and only the owner sees it", async () => {
  const { env, member } = await setup();
  const before = Date.now();
  const res = await save(env, member, "reply:42", "half a thought");
  assert.equal(res.status, 200);
  const { savedAt } = (await res.json()) as { savedAt: number };
  assert.ok(savedAt >= before - 1000 && savedAt % 1000 === 0);
  const got = await load(env, member, "reply:42");
  assert.deepEqual(got, { draft: { body: "half a thought", savedAt } });
  const other = await person(env);
  assert.deepEqual(await load(env, other, "reply:42"), { draft: null });
  assert.equal((await save(env, other, "reply:42", "mine")).status, 200);
  assert.equal((await load(env, member, "reply:42")).draft?.body, "half a thought");
});

test("guests can't read or write drafts", async () => {
  const { env } = await setup();
  assert.ok([401, 403].includes((await call(env, path("reply:1"))).status));
  assert.ok([401, 403].includes((await call(env, path("reply:1"), { method: "PUT", body: { body: "x" } })).status));
});

test("bad keys and oversized bodies are refused", async () => {
  const { env, member } = await setup();
  for (const key of ["reply", "Reply:1", "reply:0", "reply:1:" + "b".repeat(49), "reply:1:a b", "x".repeat(25) + ":1", "reply:1/../2"]) {
    assert.equal((await save(env, member, key, "x")).status, 400, key);
  }
  assert.equal((await save(env, member, "post:new:general", "ok")).status, 200);
  assert.equal((await save(env, member, "reply:1", "y".repeat(4751))).status, 400);
  assert.equal((await save(env, member, "reply:1", 5)).status, 400);
  assert.deepEqual(keys(env, member.id), ["post:new:general"]);
});

test("a blank body and DELETE both remove the draft", async () => {
  const { env, member } = await setup();
  await save(env, member, "reply:1", "a");
  await save(env, member, "reply:2", "b");
  const blank = await save(env, member, "reply:1", "   ");
  assert.deepEqual(await blank.json(), { savedAt: null });
  const del = await call(env, path("reply:2"), { method: "DELETE", session: member.session });
  assert.equal(del.status, 200);
  assert.deepEqual(keys(env, member.id), []);
});

test("max_drafts_per_user evicts the oldest drafts on save", async () => {
  const { env, owner, member } = await setup();
  assert.equal((await put(env, owner, "max_drafts_per_user", 2)).status, 200);
  await save(env, member, "reply:1", "one");
  await save(env, member, "reply:2", "two");
  env.__sqlite.prepare("UPDATE user_drafts SET updated_at = updated_at - 100 WHERE draft_key = 'reply:1'").run();
  env.__sqlite.prepare("UPDATE user_drafts SET updated_at = updated_at - 50 WHERE draft_key = 'reply:2'").run();
  await save(env, member, "reply:3", "three");
  assert.deepEqual(keys(env, member.id), ["reply:2", "reply:3"]);
});

test("drafts older than delete_drafts_older_than_n_days are hidden and pruned", async () => {
  const { env, owner, member } = await setup();
  assert.equal((await put(env, owner, "delete_drafts_older_than_n_days", 7)).status, 200);
  await save(env, member, "reply:1", "old");
  env.__sqlite.prepare("UPDATE user_drafts SET updated_at = updated_at - ?").run(8 * DAY);
  assert.deepEqual(await load(env, member, "reply:1"), { draft: null });
  await save(env, member, "reply:2", "new");
  assert.deepEqual(keys(env, member.id), ["reply:2"]);
});

test("a banned member can't save drafts", async () => {
  const { env, member } = await setup();
  seedBan(env.__sqlite, member.id);
  assert.equal((await save(env, member, "reply:1", "x")).status, 403);
});

test("export carries the member's own drafts and survives a missing table", async () => {
  const { env, member } = await setup();
  await save(env, member, "reply:9", "unsent words");
  const other = await person(env);
  await save(env, other, "reply:9", "not yours");
  const data = (await (await call(env, "/api/me/export", { session: member.session })).json()) as { drafts: { key: string; body: string; savedAt: string }[] };
  assert.equal(data.drafts.length, 1);
  assert.equal(data.drafts[0]?.key, "reply:9");
  assert.equal(data.drafts[0]?.body, "unsent words");
  assert.match(data.drafts[0]?.savedAt ?? "", /^\d{4}-\d\d-\d\dT/);
  env.__sqlite.exec("DROP TABLE user_drafts");
  const res = await call(env, "/api/me/export", { session: member.session });
  assert.equal(res.status, 200);
  assert.deepEqual(((await res.json()) as { drafts: unknown[] }).drafts, []);
});

// ---- client mirror (src/client/server-drafts.ts)

function composer(value = "") {
  const textarea = new EventTarget() as EventTarget & { value: string };
  textarea.value = value;
  return { form: { dataset: {} as Record<string, string> }, textarea };
}
function stub(answer: unknown) {
  const calls: { path: string; method: string; body: unknown }[] = [];
  const request: DraftRequest = async (p, init) => {
    calls.push({ path: p, method: init?.method ?? "GET", body: init?.body });
    return init ? {} : answer;
  };
  return { calls, request };
}
const tick = () => new Promise((r) => setTimeout(r, 5));

test("key and path helpers match the server's key shape", () => {
  assert.equal(serverDraftKey("reply", 42), "reply:42");
  assert.equal(serverDraftKey("post", null, "general"), "post:new:general");
  assert.equal(serverDraftPath("post:new:general"), "/api/drafts/post%3Anew%3Ageneral");
});

test("a newer server draft fills an untouched box and calls onRestore", async () => {
  const { form, textarea } = composer("");
  const { calls, request } = stub({ draft: { body: "from my phone", savedAt: 2000 } });
  let restored = null;
  await attachServerDrafts({ form, textarea, key: "reply:1", local: { savedAt: 1000 }, request, delay: 0, onRestore: (at) => { restored = at; } });
  assert.equal(textarea.value, "from my phone");
  assert.equal(restored, 2000);
  await tick();
  assert.deepEqual(calls.map((c) => c.method), ["GET"]);
});

test("an older server draft is ignored and the local copy is pushed up", async () => {
  const { form, textarea } = composer("local words");
  const { calls, request } = stub({ draft: { body: "stale", savedAt: 500 } });
  await attachServerDrafts({ form, textarea, key: "reply:1", local: { savedAt: 1000 }, request, delay: 0, onRestore: () => assert.fail("no restore") });
  await tick();
  assert.equal(textarea.value, "local words");
  assert.deepEqual(calls.slice(1), [{ path: "/api/drafts/reply%3A1", method: "PUT", body: { body: "local words" } }]);
});

test("typing saves after the delay; an untouched template deletes instead", async () => {
  const { form, textarea } = composer("");
  form.dataset.untouchedText = "template";
  const { calls, request } = stub({ draft: null });
  await attachServerDrafts({ form, textarea, key: "post:new", local: null, request, delay: 0 });
  textarea.value = "typed";
  textarea.dispatchEvent(new Event("input"));
  await tick();
  textarea.value = "template";
  textarea.dispatchEvent(new Event("input"));
  await tick();
  assert.deepEqual(calls.slice(1).map((c) => c.method), ["PUT", "DELETE"]);
});

test("discard deletes but keeps syncing; clear deletes and stops", async () => {
  const { form, textarea } = composer("");
  const { calls, request } = stub({ draft: null });
  await attachServerDrafts({ form, textarea, key: "reply:1", local: null, request, delay: 0 });
  discardServerDraft(form);
  textarea.value = "again";
  textarea.dispatchEvent(new Event("input"));
  await tick();
  clearServerDraft(form);
  textarea.value = "after send";
  textarea.dispatchEvent(new Event("input"));
  await tick();
  assert.deepEqual(calls.slice(1).map((c) => c.method), ["DELETE", "PUT", "DELETE"]);
});

test("a failed request never touches the composer", async () => {
  const { form, textarea } = composer("mine");
  const request = async () => { throw new Error("offline"); };
  await attachServerDrafts({ form, textarea, key: "reply:1", local: { savedAt: 1 }, request, delay: 0 });
  assert.equal(textarea.value, "mine");
});
