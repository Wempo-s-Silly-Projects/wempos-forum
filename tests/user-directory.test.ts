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

// Member directory (Discourse-parity D4, module user-directory): the list is
// the public face, banned members never show, hidden profiles and block
// pairs drop out for non-staff, and the browser page paints links and paging.
import { test } from "node:test";
import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import { asFake, makeFakeDocument } from "./helpers/fake-dom.ts";
import { PAGE_SIZE, parseDirectoryQuery } from "../api/user-directory.ts";
import { MODULES } from "../api/core/modules.ts";
import { MODULE_ROUTES, OPT_IN_PAGE_MODULES, routeForPath, routeModuleId } from "#client/router.js";
import { createAllMembersLink, createUserDirectory, directoryApiPath, directoryPagePath } from "#client/user-directory.js";

let counter = 0;
async function person(env: TestEnv, role = "member", prefix = "ud") {
  counter += 1;
  const username = prefix + role.slice(0, 3) + counter;
  const id = await seedUser(env.__sqlite, { username, role });
  return { id, username, session: forgeSession(env.__sqlite, id) };
}
type Person = Awaited<ReturnType<typeof person>>;
interface Member { id: number; username: string; joinedAt: string; [key: string]: unknown }
interface DirectoryPage { members: Member[]; more: boolean; page: number }
const PATH = "/api/user-directory";
const read = (env: TestEnv, who: Person | null, search = "") => call(env, PATH + search, who ? { session: who.session } : {});
const directory = async (env: TestEnv, who: Person | null, search = "") => {
  const res = await read(env, who, search);
  assert.equal(res.status, 200);
  return await res.json<DirectoryPage>();
};
const names = (data: DirectoryPage) => data.members.map((member) => member.username);
const setting = (env: TestEnv, admin: Person, key: string, value: unknown) => call(env, "/api/admin/settings", { method: "PUT", session: admin.session, body: { key, value } });
const like = (db: DatabaseSync, userId: number, postId: number, at = now()) =>
  db.prepare("INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, 'like', ?)").run(postId, userId, at);

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const admin = await person(env, "admin");
  const ann = await person(env);
  const bob = await person(env);
  const cat = await person(env);
  if (on) assert.equal((await setting(env, admin, "user-directory", true)).status, 200);
  return { env, admin, ann, bob, cat };
}

test("off by default: the API 404s and /users is the module's page", async () => {
  const { env, ann } = await setup({ on: false });
  assert.equal((await read(env, ann)).status, 404);
  assert.equal(routeModuleId("users"), "user-directory");
  assert.deepEqual(routeForPath("/users", "?order=posts&period=week&page=2&name=Bo"),
    { name: "users", order: "posts", period: "week", page: 2, query: "bo" });
  assert.deepEqual(routeForPath("/users", "?order=nope&page=-1&name=a%20b"),
    { name: "users", order: "likes_received", period: "all", page: 0, query: "" });
});

test("counts are the public face, sorted by the chosen column", async () => {
  const { env, admin, ann, bob, cat } = await setup();
  const db = env.__sqlite;
  const a = seedPost(db, { authorId: ann.id, body: "ann one" });
  const b = seedPost(db, { authorId: ann.id, body: "ann two" });
  const hidden = seedPost(db, { authorId: ann.id, body: "hidden", visibility: "hidden" });
  const bobPost = seedPost(db, { authorId: bob.id, body: "bob's" });
  seedPost(db, { authorId: bob.id, body: "reply", parentId: a });
  seedPost(db, { authorId: bob.id, body: "reply 2", parentId: b });
  seedPost(db, { authorId: bob.id, body: "reply 3", parentId: bobPost });
  like(db, bob.id, a); like(db, cat.id, a); like(db, cat.id, b);
  like(db, ann.id, a); // self-likes never count
  like(db, bob.id, hidden); // likes on hidden posts never count
  like(db, ann.id, bobPost);
  const data = await directory(env, null);
  const annRow = data.members.find((member) => member.id === ann.id);
  assert.deepEqual({ ...annRow, joinedAt: typeof annRow?.joinedAt },
    { id: ann.id, username: ann.username, posts: 2, replies: 0, likesReceived: 3, likesGiven: 1, joinedAt: "string" });
  assert.equal(names(data)[0], ann.username, "most likes received first");
  assert.equal(names(await directory(env, null, "?order=replies"))[0], bob.username);
  assert.equal(names(await directory(env, null, "?order=likes_given"))[0], cat.username);
  assert.deepEqual(new Set(names(data)), new Set([admin.username, ann.username, bob.username, cat.username]));
  assert.equal(JSON.stringify(data).includes("hidden"), false);
  assert.equal(data.more, false);
});

test("banned members never show; hidden profiles and blocks drop out for non-staff", async () => {
  const { env, admin, ann, bob, cat } = await setup();
  seedBan(env.__sqlite, cat.id);
  for (const viewer of [null, ann, admin]) assert.equal(names(await directory(env, viewer)).includes(cat.username), false);
  env.__sqlite.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 1)").run(ann.id, bob.id);
  assert.equal(names(await directory(env, bob)).includes(ann.username), false);
  assert.equal(names(await directory(env, ann)).includes(bob.username), false);
  assert.equal(names(await directory(env, admin)).includes(ann.username), true, "staff aren't filtered by blocks");
  assert.equal((await setting(env, admin, "allow_users_to_hide_profile", true)).status, 200);
  env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, '1', 1)").run("hide_profile." + ann.id);
  assert.equal(names(await directory(env, null)).includes(ann.username), false);
  assert.equal(names(await directory(env, ann)).includes(ann.username), true, "you always see yourself");
  assert.equal(names(await directory(env, admin)).includes(ann.username), true, "staff always see it");
});

test("period, name prefix and paging", async () => {
  const { env, ann, bob } = await setup();
  const db = env.__sqlite;
  const old = seedPost(db, { authorId: bob.id, body: "old post" });
  db.prepare("UPDATE posts SET created_at = ? WHERE id = ?").run(now() - 400 * 86400, old);
  like(db, ann.id, old, now() - 400 * 86400);
  seedPost(db, { authorId: ann.id, body: "fresh" });
  assert.deepEqual(names(await directory(env, null, "?period=week")), [ann.username], "quiet members drop out of a range");
  assert.deepEqual(names(await directory(env, null, "?name=" + ann.username.slice(0, 5).toUpperCase() + "&order=joined")).sort(),
    names(await directory(env, null)).filter((name) => name.startsWith(ann.username.slice(0, 5))).sort());
  for (let i = 0; i < PAGE_SIZE; i += 1) await person(env, "member", "pg");
  const first = await directory(env, null, "?order=joined");
  assert.equal(first.members.length, PAGE_SIZE);
  assert.equal(first.more, true);
  const second = await directory(env, null, "?order=joined&page=1");
  assert.equal(second.more, false);
  assert.equal(second.page, 1);
  assert.equal(first.members.length + second.members.length, PAGE_SIZE + 4);
  assert.equal((await call(env, PATH, { method: "POST", session: ann.session })).status, 405);
});

test("bad query values fall back to the defaults", () => {
  assert.deepEqual(parseDirectoryQuery(new URL("https://x.test/api/user-directory?order=drop&period=decade&page=9999&name=%27%3B--")),
    { order: "likes_received", period: "all", page: 0, name: "" });
  assert.deepEqual(parseDirectoryQuery(new URL("https://x.test/api/user-directory?order=joined&period=month&page=3&name=Ann")),
    { order: "joined", period: "month", page: 3, name: "ann" });
});

test("client: paths carry only non-default values", () => {
  assert.equal(directoryPagePath({}), "/users");
  assert.equal(directoryPagePath({ order: "likes_received", period: "all", page: 0, name: "" }), "/users");
  assert.equal(directoryPagePath({ order: "posts", period: "week", page: 2, name: " Bo " }), "/users?order=posts&period=week&page=2&name=bo");
  assert.equal(directoryApiPath({ order: "evil", page: -3 }), "/api/user-directory");
});

test("client: the page paints rows, sort links, ranges and paging with text only", () => {
  const doc = makeFakeDocument();
  const data = {
    order: "posts", period: "all", page: 1, name: "", more: true,
    members: [{ id: 1, username: "ann b", posts: 1200, replies: 3, likesReceived: 9, likesGiven: 4, joinedAt: "2026-12-01T00:00:00.000Z" }],
  };
  const section = createUserDirectory(doc, data, "en");
  assert.deepEqual(Array.from(asFake(section).querySelectorAll(".user-directory-name"), (link) => link.getAttribute("href")), ["/users/ann%20b"]);
  assert.deepEqual(Array.from(asFake(section).querySelectorAll(".user-directory-count"), (cell) => cell.textContent), ["9", "4", "1,200", "3"]);
  const sorted = Array.from(asFake(section).querySelectorAll("th")).filter((cell) => cell.getAttribute("aria-sort") === "descending");
  assert.equal(sorted.length, 1);
  assert.equal(Array.from(section.querySelectorAll(".user-directory-period")).length, 4);
  assert.equal(section.querySelector(".user-directory-prev").getAttribute("href"), "/users?order=posts");
  assert.equal(section.querySelector(".user-directory-next").getAttribute("href"), "/users?order=posts&page=2");
  assert.equal(section.querySelector("form").dataset.form, "user-directory-search");
  const empty = createUserDirectory(doc, { members: [] }, "en");
  assert.equal(empty.querySelectorAll(".empty-state").length, 1);
  assert.equal(empty.querySelector(".user-directory-pager"), null);
  assert.equal(createAllMembersLink(doc).querySelector(".user-directory-all-link").getAttribute("href"), "/users");
});

test("the pages that are off until the owner opts in match the server's list", () => {
  const optIn = new Set(MODULES.filter((module) => module.optIn).map((module) => module.id));
  const pages = Object.values(MODULE_ROUTES).filter((id) => optIn.has(id));
  assert.deepEqual([...OPT_IN_PAGE_MODULES].sort(), pages.sort());
});
