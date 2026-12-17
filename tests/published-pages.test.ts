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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-tests.json (docs/typescript.md)
// Published pages (Discourse-parity A27, module page-publishing):
// api/published-pages.ts and the /pub/<slug> page in public/js/published-pages.js.

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import { decodePage, parseSlug } from "../api/published-pages.ts";

let counter = 0;
async function person(env, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "pp" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const ROUTE = "/api/published-pages";
const publish = (env, who, post, slug) => call(env, `${ROUTE}?post=${post}`, { method: "PUT", session: who.session, body: { slug } });
const unpublish = (env, who, post) => call(env, `${ROUTE}?post=${post}`, { method: "DELETE", session: who.session });
const page = (env, slug, who = null) => call(env, `${ROUTE}/${slug}`, { session: who?.session });
const info = async (env, post, who = null) => (await call(env, `${ROUTE}?post=${post}`, { session: who?.session })).json();
const setting = (env, admin, key, value) =>
  call(env, "/api/admin/settings", { method: "PUT", session: admin.session, body: { key, value } });

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const admin = await person(env, "admin");
  const ann = await person(env);
  const bob = await person(env);
  const post = seedPost(env.__sqlite, { authorId: bob.id, body: "our house rules\n\nbe kind, have fun." });
  const reply = seedPost(env.__sqlite, { authorId: ann.id, body: "love these", parentId: post });
  if (on) assert.equal((await setting(env, admin, "page-publishing", true)).status, 200);
  return { env, admin, ann, bob, post, reply };
}

test("off by default: every route 404s", async () => {
  const { env, admin, post } = await setup({ on: false });
  assert.equal((await publish(env, admin, post, "house-rules")).status, 404);
  assert.equal((await page(env, "house-rules")).status, 404);
});

test("staff publish, guests read the live post at its address", async () => {
  const { env, admin, ann, bob, post } = await setup();
  assert.deepEqual(await info(env, post, admin), { slug: null, canPublish: true });
  assert.deepEqual(await info(env, post, ann), { slug: null, canPublish: false });
  const response = await publish(env, admin, post, "house-rules");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { ok: true, slug: "house-rules" });
  const read = await page(env, "house-rules");
  assert.equal(read.status, 200);
  const data = (await read.json()).page;
  assert.equal(data.postId, post);
  assert.equal(data.slug, "house-rules");
  assert.equal(data.body, "our house rules\n\nbe kind, have fun.");
  assert.equal(data.title, "our house rules");
  assert.equal(data.author.username, env.__sqlite.prepare("SELECT username FROM users WHERE id = ?").get(bob.id).username);
  assert.ok(!("by" in data), "who published it isn't sent");
  assert.deepEqual(await info(env, post), { slug: "house-rules", canPublish: false });
  env.__sqlite.prepare("UPDATE posts SET body = ? WHERE id = ?").run("rules v2", post);
  assert.equal((await (await page(env, "house-rules")).json()).page.body, "rules v2", "always the live post");
});

test("members can't publish; replies and hidden posts can't get a page", async () => {
  const { env, admin, ann, post, reply } = await setup();
  assert.equal((await publish(env, ann, post, "mine-now")).status, 403);
  assert.equal((await publish(env, admin, reply, "a-reply")).status, 409);
  env.__sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(post);
  assert.equal((await publish(env, admin, post, "hidden-one")).status, 409);
});

test("every read re-checks: hidden, banned author or a block pair means not found", async () => {
  const { env, admin, ann, bob, post } = await setup();
  await publish(env, admin, post, "house-rules");
  env.__sqlite.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(post);
  assert.equal((await page(env, "house-rules")).status, 404, "hidden after publishing (CVE-2026-144512 lesson)");
  assert.equal((await page(env, "house-rules", admin)).status, 404, "not even staff: it's a public page");
  assert.deepEqual(await info(env, post, admin), { slug: null, canPublish: false });
  env.__sqlite.prepare("UPDATE posts SET visibility = 'public' WHERE id = ?").run(post);
  assert.equal((await page(env, "house-rules")).status, 200, "back when the post is");
  env.__sqlite.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 1)").run(ann.id, bob.id);
  assert.equal((await page(env, "house-rules", ann)).status, 404, "blocked pair");
  seedBan(env.__sqlite, bob.id);
  assert.equal((await page(env, "house-rules")).status, 404, "banned author");
});

test("addresses: the shape is checked, taken ones refused, moving frees the old one", async () => {
  const { env, admin, bob, post } = await setup();
  const other = seedPost(env.__sqlite, { authorId: bob.id, body: "faq" });
  for (const bad of ["ab", "Has-Caps", "two--dashes", "-edge", "spa ce", "x".repeat(101), 42]) {
    assert.equal((await publish(env, admin, post, bad)).status, 400, String(bad));
  }
  assert.equal((await publish(env, admin, post, "house-rules")).status, 200);
  assert.equal((await publish(env, admin, other, "house-rules")).status, 409, "taken");
  assert.equal((await publish(env, admin, post, "rules")).status, 200, "move to a new address");
  assert.equal((await page(env, "house-rules")).status, 404, "the old address is gone");
  assert.equal((await page(env, "rules")).status, 200);
  assert.equal((await publish(env, admin, other, "house-rules")).status, 200, "and free to reuse");
  assert.equal((await (await page(env, "house-rules")).json()).page.postId, other);
  assert.equal((await page(env, "%E0%A4%A")).status, 404, "broken encoding");
});

test("unpublish takes the page down; helpers reject junk", async () => {
  const { env, admin, ann, post } = await setup();
  await publish(env, admin, post, "house-rules");
  assert.equal((await unpublish(env, ann, post)).status, 403);
  assert.equal((await unpublish(env, admin, post)).status, 200);
  assert.equal((await page(env, "house-rules")).status, 404);
  assert.equal(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM site_settings WHERE key LIKE 'published_%'").get().n, 0);
  assert.equal(parseSlug(" ok-slug "), "ok-slug");
  assert.equal(parseSlug(null), null);
  assert.equal(decodePage("{not json"), null);
  assert.equal(decodePage(JSON.stringify({ slug: "fine", by: 1, at: 0 })), null);
});

// ---- client: public/js/published-pages.js ----
import { makeFakeDocument } from "./helpers/fake-dom.ts";
import {
  attachPagePublishing, createPublishedPage, isSlug, paintPublishControls, publishedPageApiPath, readPublishedPage, suggestSlug,
} from "../public/js/published-pages.js";

const pageDoc = (on) => makeFakeDocument({
  querySelector: (selector) => (selector === 'meta[name="site-modules-on"]' && on ? { getAttribute: () => "page-publishing" } : null),
});
function rootCard(doc, id) {
  const node = doc.createElement("article");
  node.dataset.postId = String(id);
  const actions = doc.createElement("div");
  actions.className = "post-actions";
  node.append(actions);
  return node;
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

test("client: readPublishedPage, suggestSlug and the path helpers", () => {
  const page = readPublishedPage({ page: { slug: "house-rules", postId: 7, title: "rules", body: "hi", author: { username: "ann" }, createdAt: "x" } });
  assert.deepEqual(page, { slug: "house-rules", postId: 7, title: "rules", body: "hi", author: "ann", createdAt: "x" });
  assert.equal(readPublishedPage({ page: { slug: "Bad Slug", postId: 7, body: "" } }), null);
  assert.equal(readPublishedPage({ page: { slug: "fine", postId: -1, body: "" } }), null);
  assert.equal(readPublishedPage(null), null);
  assert.equal(readPublishedPage({ page: { slug: "fine", postId: 2, body: "b", author: null } }).author, null);
  assert.equal(suggestSlug("  Héllo, World! Rules 2027 "), "hello-world-rules-2027");
  assert.equal(suggestSlug("!!"), "");
  assert.equal(suggestSlug("a".repeat(80)).length, 60);
  assert.equal(isSlug("ab"), false);
  assert.equal(isSlug("a--b"), false);
  assert.equal(publishedPageApiPath("x-y"), "/api/published-pages/x-y");
});

test("client: the reading page has a byline, the rendered body and a discussion link", () => {
  const doc = pageDoc(true);
  const seen = [];
  const article = createPublishedPage(doc, { slug: "s-1", postId: 4, title: "t", body: "**hi**", author: "ann", createdAt: "" },
    (post, _doc, target) => { seen.push(post.body); target.textContent = "rendered"; });
  assert.deepEqual(seen, ["**hi**"]);
  assert.equal(article.querySelector(".published-page-body").textContent, "rendered");
  assert.equal(article.querySelector(".published-page-byline").textContent, "publishedPage.byline");
  assert.equal(article.querySelector(".published-page-discussion").getAttribute("href"), "/posts/4");
  const anon = createPublishedPage(doc, { slug: "s-1", postId: 4, title: "", body: "", author: null, createdAt: "" }, () => {});
  assert.equal(anon.querySelector(".published-page-byline"), null);
});

test("client: staff publish, update and unpublish; bad slugs and failures say so", async () => {
  const doc = pageDoc(true);
  const card = rootCard(doc, 12);
  const calls = [];
  let fail = false;
  const request = async (path, init) => {
    calls.push([path, init?.method ?? "GET", init?.body]);
    if (fail) throw new Error("409");
    if (!init) return { slug: null, canPublish: true };
    return init.method === "PUT" ? { slug: init.body.slug } : { ok: true };
  };
  const box = await attachPagePublishing(card, doc, { request, title: "House Rules" });
  assert.ok(box);
  assert.deepEqual(calls[0], ["/api/published-pages?post=12", "GET", undefined]);
  assert.equal(box.querySelector(".published-page-link"), null, "no page yet: no link");
  assert.equal(box.querySelector(".published-page-slug").value, "house-rules");
  assert.equal(box.querySelector(".published-page-save").textContent, "publishedPage.publish");
  box.querySelector(".published-page-slug").value = "No Good";
  box.querySelector(".published-page-save").listeners.click[0]();
  assert.equal(box.querySelector(".published-page-status").textContent, "publishedPage.badSlug");
  assert.equal(calls.length, 1, "a bad slug never reaches the server");
  box.querySelector(".published-page-slug").value = "rules";
  box.querySelector(".published-page-save").listeners.click[0]();
  await tick();
  assert.deepEqual(calls.at(-1), ["/api/published-pages?post=12", "PUT", { slug: "rules" }]);
  const after = card.querySelector(".published-page-controls");
  assert.notEqual(after, box, "repainted");
  assert.equal(card.querySelectorAll(".published-page-controls").length, 1);
  assert.equal(after.querySelector(".published-page-link").getAttribute("href"), "/pub/rules");
  assert.equal(after.querySelector(".published-page-save").textContent, "publishedPage.update");
  assert.equal(after.querySelector(".published-page-status").textContent, "publishedPage.saved");
  fail = true;
  after.querySelector(".published-page-remove").listeners.click[0]();
  await tick();
  assert.equal(after.querySelector(".published-page-status").textContent, "publishedPage.failed");
  assert.equal(after.querySelector(".published-page-remove").disabled, false);
  fail = false;
  after.querySelector(".published-page-remove").listeners.click[0]();
  await tick();
  assert.deepEqual(calls.at(-1), ["/api/published-pages?post=12", "DELETE", undefined]);
  const gone = card.querySelector(".published-page-controls");
  assert.equal(gone.querySelector(".published-page-link"), null);
  assert.equal(gone.querySelector(".published-page-status").textContent, "publishedPage.removed");
});

test("client: members see only the link; nothing to show means nothing painted; off means no read", async () => {
  const doc = pageDoc(true);
  const member = rootCard(doc, 3);
  const box = await attachPagePublishing(member, doc, { request: async () => ({ slug: "faq", canPublish: false }) });
  assert.equal(box.querySelector(".published-page-link").getAttribute("href"), "/pub/faq");
  assert.equal(box.querySelectorAll("button").length, 0);
  assert.equal(box.querySelector("input"), null);
  assert.equal(await attachPagePublishing(rootCard(doc, 3), doc, { request: async () => ({ slug: "BAD", canPublish: false }) }), null);
  assert.equal(paintPublishControls(rootCard(doc, 3), doc, { slug: null, canPublish: false }), null);
  let reads = 0;
  const off = pageDoc(false);
  assert.equal(await attachPagePublishing(rootCard(off, 3), off, { request: async () => { reads += 1; return {}; } }), null);
  assert.equal(reads, 0);
});
