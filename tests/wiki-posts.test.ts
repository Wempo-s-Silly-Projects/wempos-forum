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

// Wiki posts (Discourse-parity A6, module wiki-posts): api/wiki-posts.ts, the
// wiki branch of PATCH /api/posts/:id (api/posts-write.ts) and the post-page
// controls in public/js/wiki-posts.js.

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser } from "./helpers/seed.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { makeFakeDocument } from "./helpers/fake-dom.ts";
import { MAX_WIKI_LIST, wikiKey } from "../api/wiki-posts.ts";
import { attachWikiControls } from "#client/wiki-posts.js";

type Person = Awaited<ReturnType<typeof person>>;
let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "wk" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const ROUTE = "/api/wiki-posts";
const makeWiki = (env: TestEnv, who: Person, post: number) => call(env, `${ROUTE}?post=${post}`, { method: "PUT", session: who.session });
const unWiki = (env: TestEnv, who: Person, post: number) => call(env, `${ROUTE}?post=${post}`, { method: "DELETE", session: who.session });
const list = async (env: TestEnv, who: Person | null, ids: number[]) =>
  (await call(env, `${ROUTE}?posts=${ids.join(",")}`, who ? { session: who.session } : {})).json<{ wiki: number[]; canEdit: number[]; canToggle: number[] }>();
const edit = (env: TestEnv, who: Person, post: number, body: unknown) => call(env, `/api/posts/${post}`, { method: "PATCH", session: who.session, body: { body } });
const setting = (env: TestEnv, admin: Person, key: string, value: unknown) => call(env, "/api/admin/settings", { method: "PUT", session: admin.session, body: { key, value } });
const bodyOf = (env: TestEnv, post: number) => ({ ...env.__sqlite.prepare("SELECT body, author_id FROM posts WHERE id = ?").get(post) });
const history = (env: TestEnv, post: number) => env.__sqlite.prepare("SELECT editor_id FROM post_edits WHERE post_id = ?").all(post).map((row) => (row as { editor_id: number }).editor_id);

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const admin = await person(env, "admin");
  const ann = await person(env);
  const bob = await person(env);
  const post = seedPost(env.__sqlite, { authorId: ann.id, body: "how to set up the thing" });
  const reply = seedPost(env.__sqlite, { authorId: ann.id, body: "step one", parentId: post });
  if (on) assert.equal((await setting(env, admin, "wiki-posts", true)).status, 200);
  return { env, admin, ann, bob, post, reply };
}

test("off by default: routes 404 and a stored flag gives nobody edit power", async () => {
  const { env, admin, ann, bob, post } = await setup({ on: false });
  assert.equal((await makeWiki(env, admin, post)).status, 404);
  assert.equal((await call(env, `${ROUTE}?posts=${post}`)).status, 404);
  env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, 1)")
    .run(wikiKey(post), JSON.stringify({ author: ann.id, by: admin.id, at: 1 }));
  assert.equal((await edit(env, bob, post, "hijack")).status, 403);
  assert.equal(bodyOf(env, post).body, "how to set up the thing");
});

test("staff make a wiki; another member edits it and leaves a history row", async () => {
  const { env, admin, ann, bob, post } = await setup();
  assert.equal((await edit(env, bob, post, "not yet")).status, 403, "not a wiki yet");
  assert.equal((await makeWiki(env, admin, post)).status, 200);
  assert.deepEqual(await list(env, null, [post]), { wiki: [post], canEdit: [], canToggle: [] }, "guests see the chip only");
  assert.deepEqual(await list(env, bob, [post]), { wiki: [post], canEdit: [post], canToggle: [] });
  assert.deepEqual((await list(env, ann, [post])).canEdit, [], "the author keeps their own edit button");
  const response = await edit(env, bob, post, "how to set up the thing, with pictures");
  assert.equal(response.status, 200);
  assert.deepEqual(bodyOf(env, post), { body: "how to set up the thing, with pictures", author_id: ann.id }, "author unchanged");
  assert.deepEqual(history(env, post), [bob.id]);
  assert.equal((await unWiki(env, admin, post)).status, 200);
  assert.equal((await edit(env, bob, post, "again")).status, 403);
  assert.deepEqual((await list(env, bob, [post])).wiki, []);
});

test("edit_wiki_post_allowed_groups = staff keeps members out", async () => {
  const { env, admin, bob, post } = await setup();
  await makeWiki(env, admin, post);
  assert.equal((await setting(env, admin, "edit_wiki_post_allowed_groups", "staff")).status, 200);
  assert.equal((await edit(env, bob, post, "member edit")).status, 403);
  assert.deepEqual((await list(env, bob, [post])).canEdit, []);
  assert.equal((await edit(env, admin, post, "staff edit")).status, 200);
});

test("self wiki: staff only by default, members when allowed, own post and edit window only", async () => {
  const { env, admin, ann, bob, post } = await setup();
  assert.equal((await makeWiki(env, ann, post)).status, 403, "default: staff only");
  assert.deepEqual((await list(env, ann, [post])).canToggle, []);
  await setting(env, admin, "self_wiki_allowed_groups", "members");
  assert.deepEqual((await list(env, ann, [post])).canToggle, [post]);
  assert.equal((await makeWiki(env, bob, post)).status, 403, "never someone else's post");
  assert.equal((await makeWiki(env, ann, post)).status, 200);
  assert.equal((await unWiki(env, ann, post)).status, 200);
  await setting(env, admin, "post_edit_time_limit", 1);
  env.__sqlite.prepare("UPDATE posts SET created_at = created_at - 600 WHERE id = ?").run(post);
  assert.equal((await makeWiki(env, ann, post)).status, 403, "too old to wiki now");
  assert.equal((await makeWiki(env, admin, post)).status, 200, "staff still can");
  assert.equal((await edit(env, bob, post, "wiki edits skip the window")).status, 200);
});

test("stale flags, hidden posts and blocks never grant an edit", async () => {
  const { env, admin, ann, bob, post, reply } = await setup();
  env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, 1)")
    .run(wikiKey(reply), JSON.stringify({ author: bob.id, by: admin.id, at: 1 }));
  assert.deepEqual((await list(env, bob, [reply])).wiki, [], "a flag naming the wrong author is dead");
  assert.equal((await edit(env, bob, reply, "nope")).status, 403);
  await makeWiki(env, admin, post);
  env.__sqlite.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 1)").run(ann.id, bob.id);
  assert.deepEqual((await list(env, bob, [post])).wiki, [], "blocked: not even listed");
  assert.equal((await edit(env, bob, post, "blocked edit")).status, 404, "unviewable answers like missing");
  env.__sqlite.prepare("DELETE FROM blocks").run();
  env.__sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(post);
  assert.equal((await edit(env, bob, post, "hidden edit")).status, 404, "unviewable answers like missing");
  assert.equal((await makeWiki(env, admin, post)).status, 404, "only public posts can be wikis");
  assert.equal((await edit(env, ann, post, "the author still can")).status, 200);
});

test("list limits and bad input", async () => {
  const { env, bob } = await setup();
  const many = Array.from({ length: MAX_WIKI_LIST + 1 }, (_, i) => i + 1);
  assert.equal((await call(env, `${ROUTE}?posts=${many.join(",")}`, { session: bob.session })).status, 400);
  assert.equal((await call(env, `${ROUTE}?posts=1,abc`)).status, 400);
  assert.equal((await call(env, `${ROUTE}?post=0`, { method: "PUT", session: bob.session })).status, 400);
  assert.equal((await call(env, ROUTE, { method: "POST", session: bob.session })).status, 405);
  assert.ok([401, 403].includes((await call(env, `${ROUTE}?post=1`, { method: "PUT" })).status), "guests can't toggle");
});

const docWith = (on: boolean) => makeFakeDocument({
  querySelector: (selector: string) => (selector === 'meta[name="site-modules-on"]' && on ? { getAttribute: () => "other, wiki-posts" } : null),
});
function card(doc: ReturnType<typeof makeFakeDocument>, id: number) {
  const node = doc.createElement("article");
  node.dataset.postId = String(id);
  const header = doc.createElement("div");
  header.className = "post-header";
  const actions = doc.createElement("div");
  actions.className = "post-actions";
  node.append(header, actions);
  return node;
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test("client: chip, edit button and toggle; the toggle saves then re-reads", async () => {
  const doc = docWith(true);
  const [a, b, c] = [card(doc, 1), card(doc, 2), card(doc, 3)];
  const calls: [string, string][] = [];
  let wiki = [1];
  const request = async (path: string, options: { method?: string } = {}) => {
    calls.push([path, options.method ?? "GET"]);
    if (options.method === "PUT") wiki = [...wiki, 2];
    return { wiki, canEdit: wiki, canToggle: [2] };
  };
  await attachWikiControls([a, b, c], doc, { request });
  assert.deepEqual(calls, [["/api/wiki-posts?posts=1,2,3", "GET"]]);
  assert.ok(a.querySelector(".wiki-badge"));
  const editButton = a.querySelector(".wiki-edit");
  assert.equal(editButton?.dataset.action, "edit-post");
  assert.equal(editButton?.dataset.postId, "1");
  assert.equal(b.querySelector(".wiki-badge"), null);
  assert.equal(c.querySelector(".wiki-toggle"), null);
  const toggle = b.querySelector(".wiki-toggle") ?? assert.fail("toggle");
  (toggle.listeners.click?.[0] ?? assert.fail("click handler"))({ preventDefault() {} });
  await tick();
  await tick();
  assert.deepEqual(calls.slice(1), [["/api/wiki-posts?post=2", "PUT"], ["/api/wiki-posts?posts=2", "GET"]]);
  assert.equal(b.querySelectorAll(".wiki-badge").length, 1);
  assert.equal(b.querySelectorAll(".wiki-toggle").length, 1, "repaint replaces, never duplicates");
  assert.ok((b.wikiStatus as { textContent: string }).textContent.length > 0);
});

test("client: off or no cards means no read", async () => {
  let reads = 0;
  const request = async () => { reads += 1; return {}; };
  assert.equal(await attachWikiControls([card(docWith(false), 1)], docWith(false), { request }), null);
  assert.equal(await attachWikiControls([], docWith(true), { request }), null);
  assert.equal(reads, 0);
});
