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

// User summary (Discourse-parity D6, module user-summary): counts and lists
// are the profile's public face for everyone, the gates close it for blocks,
// hidden profiles and bans, and the browser section paints and links.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import { asFake, makeFakeDocument, toDom } from "./helpers/fake-dom.ts";
import { SUMMARY_TOP_LIMIT } from "../api/user-summary.ts";
import { createUserSummary, itemPath, renderUserSummary } from "#client/user-summary.js";

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const username = "us" + role.slice(0, 3) + counter;
  const id = await seedUser(env.__sqlite, { username, role });
  return { id, username, session: forgeSession(env.__sqlite, id) };
}
type Person = Awaited<ReturnType<typeof person>>;
type Item = { id: number; rootId: number; likes: number };
type Summary = {
  available: boolean;
  stats: { posts: number; replies: number; likesReceived: number; likesGiven: number };
  topPosts: Item[];
  topReplies: Item[];
  topBoards: { board: string; count: number }[];
};
const ROUTE = "/api/user-summary/";
const read = (env: TestEnv, who: Person | null, name: string) => call(env, ROUTE + encodeURIComponent(name), who ? { session: who.session } : {});
const summary = async (env: TestEnv, who: Person | null, name: string) => {
  const res = await read(env, who, name);
  assert.equal(res.status, 200);
  return (await res.json()) as Summary;
};
const setting = (env: TestEnv, admin: Person, key: string, value: unknown) => call(env, "/api/admin/settings", { method: "PUT", session: admin.session, body: { key, value } });
const like = (db: TestEnv["__sqlite"], userId: number, postId: number) =>
  db.prepare("INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, 'like', 1)").run(postId, userId);

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const admin = await person(env, "admin");
  const ann = await person(env);
  const bob = await person(env);
  const cat = await person(env);
  if (on) assert.equal((await setting(env, admin, "user-summary", true)).status, 200);
  return { env, admin, ann, bob, cat };
}

test("off by default: the summary route 404s", async () => {
  const { env, ann } = await setup({ on: false });
  assert.equal((await read(env, ann, ann.username)).status, 404);
});

test("counts, likes and top lists are the public face, the same for everyone", async () => {
  const { env, admin, ann, bob, cat } = await setup();
  const db = env.__sqlite;
  const a = seedPost(db, { authorId: ann.id, body: "first post", board: "help" });
  const b = seedPost(db, { authorId: ann.id, body: "second post" });
  const hidden = seedPost(db, { authorId: ann.id, body: "hidden post", visibility: "hidden" });
  const r1 = seedPost(db, { authorId: ann.id, body: "a reply", parentId: seedPost(db, { authorId: bob.id, body: "bob's post" }) });
  const underHidden = seedPost(db, { authorId: ann.id, body: "reply under hidden", parentId: seedPost(db, { authorId: bob.id, body: "x", visibility: "hidden" }) });
  like(db, bob.id, a); like(db, cat.id, a); like(db, bob.id, b); like(db, bob.id, r1);
  like(db, ann.id, a); // self-likes never count
  like(db, bob.id, hidden); like(db, bob.id, underHidden);
  like(db, ann.id, seedPost(db, { authorId: bob.id, body: "ann liked this" }));
  for (const viewer of [null, bob, ann, admin]) {
    const data = await summary(env, viewer, ann.username);
    assert.equal(data.available, true);
    assert.deepEqual(data.stats, { posts: 2, replies: 1, likesReceived: 4, likesGiven: 1 });
    assert.deepEqual(data.topPosts.map((item) => [item.id, item.likes]), [[a, 2], [b, 1]]);
    assert.deepEqual(data.topReplies.map((item) => [item.id, item.rootId, item.likes]), [[r1, r1 - 1, 1]]);
    assert.deepEqual(data.topBoards, [{ board: "general", count: 2 }, { board: "help", count: 1 }]);
    assert.equal(JSON.stringify(data).includes("hidden post"), false);
  }
});

test("posts with no likes stay off the top lists, which cap at 5", async () => {
  const { env, ann, bob } = await setup();
  seedPost(env.__sqlite, { authorId: ann.id, body: "nobody liked this" });
  for (let i = 0; i < SUMMARY_TOP_LIMIT + 2; i += 1) like(env.__sqlite, bob.id, seedPost(env.__sqlite, { authorId: ann.id, body: "post " + i }));
  const data = await summary(env, bob, ann.username);
  assert.equal(data.topPosts.length, SUMMARY_TOP_LIMIT);
  assert.ok(data.topPosts.every((item) => item.likes === 1));
  assert.equal(data.stats.posts, SUMMARY_TOP_LIMIT + 3);
});

test("a block pair, a hidden profile or a ban closes the summary", async () => {
  const { env, admin, ann, bob, cat } = await setup();
  seedPost(env.__sqlite, { authorId: ann.id, body: "hello" });
  env.__sqlite.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 1)").run(ann.id, bob.id);
  const closed = await summary(env, bob, ann.username);
  assert.deepEqual(closed, { available: false, id: ann.id, username: ann.username });
  assert.equal((await summary(env, cat, ann.username)).available, true);
  assert.equal((await setting(env, admin, "allow_users_to_hide_profile", true)).status, 200);
  env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, '1', 1)").run("hide_profile." + ann.id);
  assert.equal((await summary(env, cat, ann.username)).available, false);
  assert.equal((await summary(env, ann, ann.username)).available, true, "you always see your own");
  assert.equal((await summary(env, admin, ann.username)).available, true, "staff always see it");
  seedBan(env.__sqlite, cat.id);
  assert.equal((await summary(env, null, cat.username)).available, false);
  assert.equal((await summary(env, cat, cat.username)).available, true);
  assert.equal((await read(env, null, "nobody-here")).status, 404);
  assert.equal((await call(env, ROUTE + ann.username, { method: "POST", session: ann.session })).status, 405);
});

const docWith = (on: boolean) => makeFakeDocument({
  querySelector: (selector: string) => (selector === 'meta[name="site-modules-on"]' && on ? { getAttribute: () => "other, user-summary" } : null),
});
const sample = {
  available: true, id: 1, username: "ann",
  stats: { posts: 3, replies: 2, likesReceived: 9, likesGiven: 4 },
  topPosts: [{ id: 5, rootId: 5, body: "my || secret || post", board: "help", createdAt: "2026-12-01T00:00:00.000Z", likes: 3 }],
  topReplies: [{ id: 9, rootId: 7, body: "a reply", board: "general", createdAt: "2026-12-02T00:00:00.000Z", likes: 2 }],
  topBoards: [{ board: "help", count: 4 }],
};

test("client: links go to the post, or the reply's anchor in its post", () => {
  assert.equal(itemPath({ id: 5, rootId: 5 }), "/posts/5");
  assert.equal(itemPath({ id: 9, rootId: 7 }), "/posts/7#reply-9");
});

test("client: the section paints stats, lists and boards with text only", () => {
  const doc = docWith(true);
  const section = asFake(createUserSummary(toDom(doc), sample, "en"));
  assert.deepEqual(Array.from(section.querySelectorAll(".user-summary-stat-value"), (node) => node.textContent), ["3", "2", "9", "4"]);
  const links = Array.from(section.querySelectorAll(".user-summary-link"), asFake);
  assert.deepEqual(links.map((link) => link.href), ["/posts/5", "/posts/7#reply-9", "/c/help"]);
  assert.equal(String(links[0]?.textContent).includes("secret"), false, "spoilers stay masked");
  const empty = asFake(createUserSummary(toDom(doc), { ...sample, topPosts: [], topReplies: [], topBoards: [] }, "en"));
  assert.equal(empty.querySelectorAll(".empty-state").length, 3);
});

test("client: render keeps its slot, fills it, and leaves nothing when closed, failed or off", async () => {
  const doc = docWith(true);
  const container = doc.createElement("main");
  const calls: string[] = [];
  const section = await renderUserSummary(toDom(container), { username: "ann b" }, toDom(doc), { request: async (path: string) => { calls.push(path); return sample; } });
  assert.deepEqual(calls, ["/api/user-summary/ann%20b"]);
  assert.equal(container.querySelector(".user-summary"), asFake(section));
  assert.equal(container.querySelector(".user-summary-slot"), null);
  for (const request of [async () => ({ available: false }), async () => { throw new Error("nope"); }]) {
    const box = doc.createElement("main");
    assert.equal(await renderUserSummary(toDom(box), { username: "ann" }, toDom(doc), { request }), null);
    assert.equal(box.children.length, 0);
  }
  const stale = doc.createElement("main");
  assert.equal(await renderUserSummary(toDom(stale), { username: "ann" }, toDom(doc), { request: async () => sample, isCurrent: () => false }), null);
  assert.equal(stale.children.length, 0);
  let asked = false;
  assert.equal(await renderUserSummary(toDom(doc.createElement("main")), { username: "ann" }, toDom(docWith(false)), { request: async () => { asked = true; } }), null);
  assert.equal(asked, false);
});
