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

// Policy posts (Discourse-parity C7, module discourse-policy): off by
// default; only admins make, bump or stop a policy (CVE-2026-29072); every
// route checks the viewer can see the post (CVE-2026-26207); only staff see
// who accepted (GHSA-jc5r-rm2j-mh4x); a bump asks everyone again;
// acceptances ride the member's export and go away with the account.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import type { ForgedSession } from "./helpers/seed.ts";
import { FakeNode, makeFakeDocument } from "./helpers/fake-dom.ts";
import { POLICY_MODULE, positivePostId } from "../api/policy.ts";
import type { PolicyState } from "../api/policy.ts";
import { buildExport } from "../api/export.ts";
import { memberNames, paintPolicy } from "#client/policy.js";

interface Person { id: number; name: string; session: ForgedSession }
let counter = 0;
async function person(env: TestEnv, role = "member"): Promise<Person> {
  counter += 1;
  const name = "pol" + role.slice(0, 3) + counter;
  const id = await seedUser(env.__sqlite, { username: name, role });
  return { id, name, session: forgeSession(env.__sqlite, id) };
}
const put = (env: TestEnv, who: Person, key: string, value: unknown) => call(env, "/api/admin/settings", { method: "PUT", session: who.session, body: { key, value } });
const read = async (env: TestEnv, post: number, who?: Person): Promise<PolicyState> => {
  const res = await call(env, "/api/policy?post=" + post, who ? { session: who.session } : {});
  assert.equal(res.status, 200);
  return (await res.json()) as PolicyState;
};
const make = (env: TestEnv, who: Person, post: number) => call(env, "/api/policy", { method: "PUT", session: who.session, body: { post } });
const accept = (env: TestEnv, who: Person, post: number) => call(env, "/api/policy/accept", { method: "POST", session: who.session, body: { post } });
const bump = (env: TestEnv, who: Person, post: number) => call(env, "/api/policy/bump", { method: "POST", session: who.session, body: { post } });
const stop = (env: TestEnv, who: Person, post: number) => call(env, "/api/policy?post=" + post, { method: "DELETE", session: who.session });

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const admin = await person(env, "moderator");
  const ann = await person(env);
  const bob = await person(env);
  const post = seedPost(env.__sqlite, { authorId: owner.id, body: "be nice pls" });
  if (on) assert.equal((await put(env, owner, POLICY_MODULE, true)).status, 200);
  return { env, owner, admin, ann, bob, post };
}

test("positivePostId takes plain positive ids only", () => {
  assert.equal(positivePostId("12"), 12);
  for (const bad of ["0", "-1", "1.5", "abc", "", null, "01"]) assert.throws(() => positivePostId(bad));
});

test("the module is off by default: every route 404s", async () => {
  const { env, owner, post } = await setup({ on: false });
  assert.equal((await call(env, "/api/policy?post=" + post)).status, 404);
  assert.equal((await make(env, owner, post)).status, 404);
  assert.equal((await accept(env, owner, post)).status, 404);
});

test("only admins make, bump and stop a policy (CVE-2026-29072)", async () => {
  const { env, owner, admin, ann, post } = await setup();
  assert.equal((await make(env, ann, post)).status, 403);
  assert.equal((await read(env, post, ann)).policy, null);
  assert.equal((await make(env, admin, post)).status, 200);
  assert.equal((await bump(env, ann, post)).status, 403);
  assert.equal((await stop(env, ann, post)).status, 403);
  assert.equal((await read(env, post, ann)).policy?.version, 1);
  assert.equal((await stop(env, owner, post)).status, 200);
  assert.equal((await read(env, post, ann)).policy, null);
  assert.equal((await bump(env, owner, post)).status, 404);
  assert.equal((await accept(env, ann, post)).status, 404);
});

test("members accept, see only the count; a bump asks everyone again", async () => {
  const { env, owner, ann, bob, post } = await setup();
  assert.equal((await make(env, owner, post)).status, 200);
  const res = await accept(env, ann, post);
  assert.equal(res.status, 200);
  const mine = (await res.json()) as PolicyState;
  assert.equal(mine.policy?.accepted, true);
  assert.equal(mine.policy?.acceptedCount, 1);
  assert.equal(mine.policy?.members, undefined); // GHSA-jc5r: no list for members
  assert.equal(mine.canManage, false);
  const bobView = await read(env, post, bob);
  assert.equal(bobView.policy?.accepted, false);
  assert.equal(bobView.canAccept, true);
  assert.equal(bobView.policy?.members, undefined);
  const anon = await read(env, post);
  assert.equal(anon.canAccept, false);
  assert.equal(anon.policy?.members, undefined);
  const staff = await read(env, post, owner);
  assert.deepEqual(staff.policy?.members?.map((m) => m.username), [ann.name]);
  assert.equal((await bump(env, owner, post)).status, 200);
  const after = await read(env, post, ann);
  assert.equal(after.policy?.version, 2);
  assert.equal(after.policy?.accepted, false);
  assert.equal(after.policy?.acceptedCount, 0);
  assert.equal((await accept(env, ann, post)).status, 200);
  assert.equal((await read(env, post, ann)).policy?.accepted, true);
});

test("a post the viewer can't see is out of reach (CVE-2026-26207)", async () => {
  const { env, owner, ann, post } = await setup();
  assert.equal((await make(env, owner, post)).status, 200);
  env.__sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(post);
  const view = await read(env, post, ann);
  assert.equal(view.policy, null);
  assert.equal(view.canManage, false);
  assert.equal((await accept(env, ann, post)).status, 404);
  assert.equal((await read(env, 999999, ann)).policy, null);
});

test("replies can't be policies; banned members can't accept", async () => {
  const { env, owner, ann, post } = await setup();
  const reply = seedPost(env.__sqlite, { authorId: ann.id, body: "ok", parentId: post });
  assert.equal((await make(env, owner, reply)).status, 404);
  assert.equal((await make(env, owner, post)).status, 200);
  seedBan(env.__sqlite, ann.id);
  assert.equal((await accept(env, ann, post)).status, 403);
  assert.equal((await call(env, "/api/policy/accept", { method: "GET", session: ann.session })).status, 405);
});

test("acceptances ride the export and go away with the account", async () => {
  const { env, admin, ann, post } = await setup();
  assert.equal((await make(env, admin, post)).status, 200);
  assert.equal((await accept(env, ann, post)).status, 200);
  const data = (await buildExport(env, ann.id)) as unknown as { policies: { postId: number; version: number }[] };
  assert.deepEqual(data.policies.map((row) => [row.postId, row.version]), [[post, 1]]);
  env.__sqlite.prepare("DELETE FROM users WHERE id = ?").run(ann.id);
  assert.equal(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM policy_acceptances").get()?.n, 0);
  env.__sqlite.prepare("DELETE FROM users WHERE id = ?").run(admin.id);
  assert.equal(env.__sqlite.prepare("SELECT created_by FROM post_policies WHERE post_id = ?").get(post)?.created_by, null);
});

function texts(node: FakeNode, out: string[] = []): string[] {
  if (!node.children.length && node.textContent) out.push(node.textContent);
  for (const child of node.children) texts(child, out);
  return out;
}

test("client: member names are text only, and the box matches the state", () => {
  assert.deepEqual(memberNames([{ username: "a" }, { username: 3 }, null, { username: "" }]), ["a"]);
  assert.deepEqual(memberNames("nope"), []);
  const doc = makeFakeDocument();
  const card = doc.createElement("article");
  card.dataset = { postId: "7" };
  const paint = (state: PolicyState) => paintPolicy(card as unknown as Parameters<typeof paintPolicy>[0], doc as unknown as Parameters<typeof paintPolicy>[1], state);
  assert.equal(paint({ policy: null, canManage: false, canAccept: true }), null);
  const evil = "<img src=x onerror=alert(1)>";
  paint({ policy: { version: 2, acceptedCount: 1, accepted: false, members: [{ username: evil, acceptedAt: 1 }] }, canManage: true, canAccept: true });
  const last = (): FakeNode => card.children[card.children.length - 1] as FakeNode;
  const box = last();
  const all = texts(box);
  assert.ok(all.includes(evil));
  assert.equal(box.querySelectorAll("img").length, 0);
  assert.equal(box.querySelectorAll("button").length, 3); // accept, bump, stop
  paint({ policy: { version: 1, acceptedCount: 0, accepted: true }, canManage: false, canAccept: true });
  assert.equal(Array.from(card.children).filter((child) => child.className === "policy-box").length, 1);
  assert.equal(last().querySelectorAll("button").length, 0);
});
