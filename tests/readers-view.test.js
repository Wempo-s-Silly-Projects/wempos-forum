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

// What a reader gets has to follow who they are in every corner: old versions,
// lists by name, counts, pins, search pages, pictures and deep replies.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isPatternTooSlow } from "../api/core/filter-patterns.js";
import { hashPassword } from "../api/core/passwords.js";
import { postById } from "../api/core/shapers.js";
import { canViewPost, canViewPosts, publicChainSql, viewablePostSql } from "../api/core/visibility.js";
import { READERS } from "../api/mcp/read-tools.js";
import { TestD1 } from "./helpers/d1.js";
import { ADMIN, ANN, BANNED, BLOCKED, BOB, NOW, OWNER, forum } from "./helpers/forum.js";

const ids = (list) => list.map(({ id }) => id);
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const PRIVATE = "private, no-store";

test("edit history leaves out versions by banned and blocked writers, and staff see all", async () => {
  const { run, post, ann, bob, guest, admin } = await forum();
  post(1, BOB, { body: "now" });
  const version = (body, editor, at) => run("INSERT INTO post_edits (post_id, editor_id, body, edited_at) VALUES (1, ?, ?, ?)", editor, body, at);
  // Each row holds the replaced words and who replaced them.
  version("by bob", BLOCKED, NOW - 90);
  version("by blo", BANNED, NOW - 80);
  version("by ban", BOB, NOW - 70);
  const seenBy = async (ask) => (await ask("posts/1/edits")).body.edits.map(({ body }) => body);
  assert.deepEqual(await seenBy(admin), ["by ban", "by blo", "by bob"]);
  assert.deepEqual(await seenBy(guest), ["by blo", "by bob"]);
  assert.deepEqual(await seenBy(bob), ["by blo", "by bob"]);
  assert.deepEqual(await seenBy(ann), ["by bob"]);
});

test("edit history leaves out words nobody could read at the time", async () => {
  const { run, post, guest, admin } = await forum();
  post(1, BOB, { body: "now" });
  run("INSERT INTO post_edits (post_id, editor_id, body, edited_at) VALUES (1, ?, 'before staff said yes', ?)", BOB, NOW - 90);
  run("INSERT INTO post_edits (post_id, editor_id, body, edited_at) VALUES (1, ?, 'after', ?)", BOB, NOW - 50);
  run("UPDATE posts SET edited_at = ? WHERE id = 1", NOW - 50);
  run("INSERT INTO post_approvals (post_id, status, created_at, decided_by, decided_at) VALUES (1, 'approved', ?, ?, ?)", NOW - 100, ADMIN, NOW - 50);
  assert.deepEqual((await guest("posts/1/edits")).body.edits.map(({ body }) => body), []);
  run("UPDATE post_approvals SET decided_at = ?", NOW - 70);
  assert.equal((await guest("posts/1/edits")).body.edits.length, 2, "a version still up when it was approved was read");
  run("UPDATE post_approvals SET decided_at = ?", NOW - 50);
  assert.equal((await admin("posts/1/edits")).body.edits.length, 2);
});

test("a reply nested deeper than the forum makes them isn't readable, and every check agrees", async () => {
  const { env, run, post } = await forum();
  post(1, BOB, { visibility: "hidden" });
  for (const id of [2, 3, 4]) post(id, BOB, { parent: id - 1 });
  const row = await postById(env, 4);
  assert.equal(await canViewPost(env, row, null), false);
  assert.deepEqual(await canViewPosts(env, [row], { id: ANN, role: "member" }), [false]);
  assert.deepEqual(run(`SELECT p.id FROM posts p WHERE ${publicChainSql("p")}`), []);
  assert.deepEqual(run(`SELECT p.id FROM posts p WHERE ${viewablePostSql("p.id")}`, ANN, ANN, ANN, ANN, ANN, ANN), []);
  assert.equal(await canViewPost(env, row, { id: ADMIN, role: "admin" }), true);
});

test("a hidden profile can't be listed by name, except by its member and staff", async () => {
  const { run, post, setting, switchOn, guest, ann, bob, admin } = await forum();
  switchOn("list-filter");
  setting("setting.allow_users_to_hide_profile", "true");
  run("INSERT INTO site_settings (key, value, updated_at) VALUES (?, '1', 1)", `hide_profile.${BOB}`);
  post(1, BOB);
  const listed = async (ask, name = "bob") => ids((await ask(`list-filter?q=by:${name}`)).body.rows);
  assert.deepEqual([await listed(guest), await listed(ann), await listed(bob), await listed(admin)], [[], [], [1], [1]]);
});

test("a banned member's yes to a policy counts for staff only", async () => {
  const { run, post, switchOn, guest, admin } = await forum();
  switchOn("discourse-policy");
  post(1, OWNER);
  await admin("policy", "PUT", { post: 1 });
  for (const id of [BOB, BANNED]) run("INSERT INTO policy_acceptances (post_id, user_id, version, accepted_at) VALUES (1, ?, 1, 1)", id);
  const count = async (ask) => (await ask("policy?post=1")).body.policy.acceptedCount;
  assert.deepEqual([await count(guest), await count(admin)], [1, 2]);
});

test("a wall note its owner can't see can't be pinned either", async () => {
  const { run, ann } = await forum();
  for (const [id, author] of [[1, BOB], [2, BANNED], [3, BLOCKED]]) {
    run("INSERT INTO wall_posts (id, owner_id, author_id, body, created_at) VALUES (?, ?, ?, 'hi', 1)", id, ANN, author);
  }
  assert.equal((await ann("wall/1/pin", "POST")).status, 200);
  const missing = await ann("wall/99/pin", "POST");
  for (const id of [2, 3]) {
    const answer = await ann(`wall/${id}/pin`, "POST");
    assert.deepEqual([answer.status, answer.body], [missing.status, missing.body]);
  }
  assert.equal(run("SELECT COUNT(*) AS n FROM wall_posts WHERE pinned_at IS NOT NULL")[0].n, 1);
});

test("a profile's top replies all open for whoever reads the list", async () => {
  const { run, post, switchOn, ann, guest } = await forum();
  switchOn("user-summary");
  post(1, BLOCKED);
  post(2, BOB, { parent: 1 });
  run("INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (2, ?, 'like', 1)", OWNER);
  const top = async (ask) => ids((await ask("user-summary/bob")).body.topReplies);
  assert.deepEqual([await top(guest), await top(ann)], [[2], []]);
});

test("replies you can't read don't take places in reply search", async () => {
  const { post, ann, guest } = await forum();
  post(1, BLOCKED);
  post(2, BOB);
  post(3, BOB, { parent: 2, body: "cat" });
  for (let id = 4; id < 64; id += 1) post(id, BOB, { parent: 1, body: "cat" });
  assert.ok((await guest("search?q=cat&in=replies")).body.replies.length > 1);
  assert.deepEqual(ids((await ann("search?q=cat&in=replies")).body.replies), [3]);
});

async function wordSearch() {
  const site = await forum();
  site.env.SEARCH_DB = new TestD1();
  await site.env.SEARCH_DB.exec(readFileSync(new URL("../migrations-search/0001_search_index.sql", import.meta.url), "utf8"));
  site.switchOn("search");
  return { ...site, indexed: () => site.env.SEARCH_DB.prepare("SELECT rowid AS id FROM post_search ORDER BY rowid").bind().runSync().results.map(({ id }) => id) };
}

test("word search gives no sign of matches you can't read", async () => {
  const { post, owner, ann } = await wordSearch();
  for (let id = 1; id <= 3; id += 1) post(id, BOB, { body: "cat" });
  for (let id = 4; id <= 90; id += 1) post(id, BLOCKED, { body: "cat" });
  await owner("search/backfill", "POST", {});
  const { body } = await ann("search/full?q=cat&sort=new");
  assert.deepEqual([ids(body.posts), body.nextCursor], [[3, 2, 1], null]);
});

test("a deleted post leaves the word search together with its replies", async () => {
  const { post, owner, bob, indexed } = await wordSearch();
  post(1, BOB);
  post(2, ANN, { parent: 1 });
  post(3, ANN, { parent: 2 });
  post(4, ANN);
  await owner("search/backfill", "POST", {});
  assert.deepEqual(indexed(), [1, 2, 3, 4]);
  assert.equal((await bob("posts/1", "DELETE")).status, 200);
  assert.deepEqual(indexed(), [4]);
});

test("a kid account's picture and theme are for the kid and staff, and it answers no profile questions", async () => {
  const { run, switchOn, guest, ann, bob, admin } = await forum();
  switchOn("user-fields");
  run("INSERT INTO kid_accounts (user_id, parent_email, status, dms_allowed, created_at, updated_at) VALUES (?, 'sealed', 'live', 0, 1, 1)", BOB);
  run("UPDATE users SET avatar_mime = 'image/png', avatar_data = ?, avatar_version = 'v1', avatar_updated_at = 1, avatar_status = 'approved', approved_css = '.profile { color: red; }' WHERE id = ?", PNG, BOB);
  for (const path of [`avatars/${BOB}?v=v1`, `users/${BOB}/profile.css`]) {
    assert.deepEqual([(await guest(path)).status, (await ann(path)).status], [404, 404], path);
    for (const ask of [bob, admin]) {
      const answer = await ask(path);
      assert.deepEqual([answer.status, answer.headers.get("Cache-Control")], [200, PRIVATE], path);
    }
  }
  assert.equal((await bob("me/user-fields", "PUT", { values: {} })).status, 403);
});

test("an emoji whose picture was taken down is gone from the list and by address", async () => {
  const { run, guest, switchOn } = await forum();
  switchOn("community-emoji");
  run("INSERT INTO community_emoji (id, name, uploader_id, mime, data, hash, status, version, created_at) VALUES (1, 'wave', ?, 'image/png', ?, ?, 'approved', 'v1', 1)", BOB, PNG, "d".repeat(64));
  assert.equal((await guest("emoji/i/1")).status, 200);
  run("INSERT INTO revoked_attachment_hashes (hash, revoked_at, revoked_by) VALUES (?, 1, ?)", "d".repeat(64), OWNER);
  assert.equal((await guest("emoji/i/1")).status, 404);
  assert.deepEqual((await guest("emoji")).body.emoji, []);
});

test("the word filter's guard reads an escaped line break in a class as one character", () => {
  assert.equal(isPatternTooSlow("[^\\\n]+x[^\\\n]+y[^\\\n]+z"), true);
});

test("whatever changes what guests see drops their cached pages at once, and private rows don't", async () => {
  const { run, post } = await forum();
  post(1, BOB);
  const moves = (sql, ...binds) => {
    const before = run("SELECT gen FROM guest_cache_gen")[0].gen;
    run(sql, ...binds);
    return run("SELECT gen FROM guest_cache_gen")[0].gen > before;
  };
  const setting = "INSERT INTO site_settings (key, value, updated_at) VALUES (?, '1', 1)";
  assert.ok(moves(setting, `hide_profile.${BOB}`));
  assert.ok(moves("DELETE FROM site_settings WHERE key = ?", `hide_profile.${BOB}`));
  assert.ok(moves("UPDATE users SET username = 'Rob', username_key = 'rob' WHERE id = ?", BOB));
  assert.ok(moves("UPDATE posts SET board = 'help' WHERE id = 1"));
  assert.ok(moves("INSERT INTO revoked_attachment_hashes (hash, revoked_at, revoked_by) VALUES ('x', 1, 1)"));
  assert.ok(moves("INSERT INTO instance_modules (id, enabled, updated_at) VALUES ('polls', 1, 1)"));
  assert.ok(!moves(setting, `translate_usage.${BOB}`));
  assert.ok(!moves("UPDATE users SET bio = 'hi' WHERE id = ?", BOB));
});

test("a staff member's agent reads what a guest reads, and a member's keeps their blocks", async () => {
  const { env, post } = await forum();
  post(1, BOB, { body: "open" });
  post(2, BOB, { parent: 1, body: "taken down", visibility: "hidden" });
  post(3, BOB, { body: "gone", visibility: "hidden" });
  post(4, BANNED, { body: "by somebody banned" });
  post(5, BLOCKED, { body: "by somebody blocked" });
  const read = (id, viewer) => READERS.get_post(env, { id }, { viewer, origin: "https://forum.test" })
    .then(({ body, replies }) => [body, ...replies.map((reply) => reply.body)], ({ status }) => status);
  for (const viewer of [{ id: ADMIN, role: "moderator" }, { id: OWNER, role: "admin" }, null]) {
    assert.deepEqual(await Promise.all([1, 2, 3, 4, 5].map((id) => read(id, viewer))), [["open"], 404, 404, 404, ["by somebody blocked"]]);
  }
  assert.equal(await read(5, { id: ANN, role: "member" }), 404);
});

test("wiki and solved marks are only told for posts the reader can open", async () => {
  const f = await forum();
  for (const module of ["post-wiki", "wiki-posts", "discourse-solved"]) f.switchOn(module);
  f.post(1, BLOCKED);
  f.post(2, BOB, { parent: 1 });
  f.post(3, BLOCKED, { board: "help" });
  f.post(4, BOB, { parent: 3, board: "help" });
  await f.admin("wiki-posts?post=2", "PUT", {});
  assert.equal((await f.admin("solved?post=3", "PUT", { replyId: 4 })).status, 200);
  assert.equal((await f.ann("posts/2")).status, 404);
  assert.deepEqual((await f.ann("wiki-posts?posts=2,99")).body, { wiki: [], canEdit: [], canToggle: [] });
  assert.deepEqual((await f.ann("solved?posts=3")).body.solved, []);
  assert.deepEqual((await f.guest("wiki-posts?posts=2")).body.wiki, [2]);
  assert.deepEqual((await f.guest("solved?posts=3")).body.solved, [3]);
});

test("editing or deleting a post you can't read answers, and works, like one that isn't there", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const f = await forum();
  f.post(1, BLOCKED);
  f.post(2, BOB, { parent: 1 });
  f.post(3, BOB, { visibility: "hidden" });
  f.post(4, BOB);
  const database = f.env.FORUM_DB;
  const prepare = database.prepare.bind(database);
  let asked = 0;
  database.prepare = (sql) => { asked += 1; return prepare(sql); };
  for (const method of ["PATCH", "DELETE"]) {
    const ask = async (id) => {
      asked = 0;
      const { status, body } = await f.ann(`posts/${id}`, method, method === "PATCH" ? { body: "mine now" } : undefined);
      return { status, body, asked };
    };
    await ask(99); // fills the short caches
    const missing = await ask(99);
    assert.equal(missing.status, 404);
    for (const id of [1, 2, 3]) assert.deepEqual(await ask(id), missing, `${method} ${id}`);
    assert.equal((await ask(4)).status, 403, "one they can read says why");
  }
});

test("a published page nobody may see right now takes no more work than one that never was", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const f = await forum();
  f.switchOn("page-publishing");
  f.post(1, BOB);
  assert.equal((await f.owner("published-pages?post=1", "PUT", { slug: "rules" })).status, 200);
  const database = f.env.FORUM_DB;
  const prepare = database.prepare.bind(database);
  let asked = 0;
  database.prepare = (sql) => { asked += 1; return prepare(sql); };
  const ask = async (slug) => {
    asked = 0;
    const { status, body } = await f.guest("published-pages/" + slug);
    return { status, body, asked };
  };
  await ask("nothing"); // fills the short caches
  assert.equal((await ask("rules")).body.page.postId, 1);
  f.run("UPDATE posts SET visibility = 'hidden' WHERE id = 1");
  assert.deepEqual(await ask("rules"), await ask("nothing"));
  f.run("UPDATE posts SET visibility = 'public' WHERE id = 1");
  f.run("UPDATE site_settings SET value = '{' WHERE key = 'published_page.1'");
  assert.equal((await ask("rules")).status, 404, "a damaged row is no page");
});

test("the appeal door takes the same work for a right password, a wrong one and a name nobody has", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const f = await forum();
  const password = "correct horse battery";
  f.env.PASSWORD_PEPPER = "a pepper only this test uses, long enough";
  const { salt, hash, version } = await hashPassword(password, f.env.PASSWORD_PEPPER);
  f.run("UPDATE users SET password_salt = ?, password_hash = ?, password_version = ? WHERE id IN (?, ?)", salt, hash, version, BOB, BANNED);
  const database = f.env.FORUM_DB;
  const prepare = database.prepare.bind(database);
  let asked = 0;
  database.prepare = (sql) => { asked += 1; return prepare(sql); };
  const ask = async (username, tried) => {
    asked = 0;
    const { status, body } = await f.guest("appeals", "POST", { username, password: tried, body: "please let me back in, I read the rules" });
    return { status, body, asked };
  };
  await ask("nobody", "wrong password"); // fills the short caches
  const nobody = await ask("nobody", "wrong password");
  assert.equal(nobody.status, 401);
  assert.deepEqual(await ask("bob", "wrong password"), nobody);
  assert.deepEqual(await ask("bob", password), nobody, "right, but there is no ban to appeal");
  assert.deepEqual(await ask("ban", "wrong password"), nobody);
  assert.equal((await ask("ban", password)).status, 201);
});
