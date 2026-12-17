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

// Permalinks (Discourse-parity G6): off-by-default module, staff-only
// mappings, 301 only from paths that are a 404 here, query kept, no loops.
// Pins Discourse's GHSA-v5jw-rxc6-4cvv (a permalink leaking where a
// restricted post lives) and GHSA-378j-ccw4-4fwh (open redirect).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeAssets, makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedBan, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { cleanLink, cleanPath, withQuery } from "../api/permalinks.ts";
import { FakeNode, asFake, makeFakeDocument } from "./helpers/fake-dom.ts";
import { bodyFor, createPermalinksPanel, targetText } from "#client/desk/permalinks.js";

const SHELL = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const assets = () => makeAssets((request) => {
  if (new URL(request.url).pathname.endsWith(".css")) return new Response("a{}", { status: 200, headers: { "Content-Type": "text/css" } });
  return new Response(SHELL, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
});

let counter = 0;
interface Person { session: ForgedSession }
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "pl" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const setSetting = (env: TestEnv, owner: Person, key: string, value: unknown) =>
  call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key, value } });
const add = (env: TestEnv, who: Person, body: unknown) => call(env, "/api/admin/permalinks", { method: "POST", session: who.session, body });

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off", ASSETS: assets() });
  const owner = await person(env, "admin");
  if (on) assert.equal((await setSetting(env, owner, "permalinks", true)).status, 200);
  return { env, owner };
}

test("off by default: the admin API 404s and old paths stay 404", async () => {
  const { env, owner } = await setup({ on: false });
  assert.equal((await call(env, "/api/admin/permalinks", { session: owner.session })).status, 404);
  env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, 0)")
    .run("permalink./t/old/1", JSON.stringify({ kind: "path", value: "/about" }));
  assert.equal((await call(env, "/t/old/1")).status, 404);
});

test("only staff can list, add or delete", async () => {
  const { env } = await setup();
  const member = await person(env);
  assert.equal((await call(env, "/api/admin/permalinks", { session: member.session })).status, 403);
  assert.equal((await add(env, member, { from: "/t/x/1", url: "https://example.com/" })).status, 403);
  assert.equal((await call(env, "/api/admin/permalinks?from=/t/x/1", { method: "DELETE", session: member.session })).status, 403);
  assert.ok([401, 403].includes((await call(env, "/api/admin/permalinks")).status));
});

test("a path target redirects with 301 and keeps the visitor's query", async () => {
  const { env, owner } = await setup();
  const made = await add(env, owner, { from: "t/old-topic/12/", path: "/boards/general" });
  assert.equal(made.status, 201, await made.clone().text());
  assert.deepEqual(((await made.json()) as { permalink: unknown }).permalink, { from: "/t/old-topic/12", to: { kind: "path", value: "/boards/general" } });
  const res = await call(env, "/t/old-topic/12?page=2&sort=old");
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("Location"), "/boards/general?page=2&sort=old");
  assert.equal(res.headers.get("Cache-Control"), "no-store");
  assert.equal((await add(env, owner, { from: "/t/q/1", path: "/about?x=1" })).status, 400);
  const list = (await (await call(env, "/api/admin/permalinks", { session: owner.session })).json()) as { permalinks: unknown[] };
  assert.equal(list.permalinks.length, 1);
});

test("a real page or file is never shadowed and costs no lookup", async () => {
  const { env, owner } = await setup();
  assert.equal((await add(env, owner, { from: "/about", url: "https://example.com/" })).status, 400);
  assert.equal((await add(env, owner, { from: "/api/posts", url: "https://example.com/" })).status, 400);
  assert.equal((await add(env, owner, { from: "/", url: "https://example.com/" })).status, 400);
  const res = await call(env, "/styles.css");
  assert.equal(res.status, 200);
});

test("loops are refused: self, chains and a source someone points at", async () => {
  const { env, owner } = await setup();
  assert.equal((await add(env, owner, { from: "/old/a", path: "/old/a" })).status, 400);
  assert.equal((await add(env, owner, { from: "/old/a", path: "/old/b" })).status, 201);
  // /old/b is a target now, so it can't become a source...
  assert.equal((await add(env, owner, { from: "/old/b", path: "/about" })).status, 400);
  // ...and a new path can't point at /old/a, which is a source.
  assert.equal((await add(env, owner, { from: "/old/c", path: "/old/a" })).status, 400);
  assert.equal((await add(env, owner, { from: "/old/a", path: "/about" })).status, 409);
});

test("exactly one target, https-only links without credentials", async () => {
  const { env, owner } = await setup();
  assert.equal((await add(env, owner, { from: "/o/1" })).status, 400);
  assert.equal((await add(env, owner, { from: "/o/1", path: "/about", url: "https://example.com/" })).status, 400);
  for (const url of ["http://example.com/", "javascript:alert(1)", "https://user:pw@example.com/", "//evil.example/", "data:text/html,hi"]) {
    assert.equal((await add(env, owner, { from: "/o/1", url })).status, 400, url);
  }
  assert.equal((await add(env, owner, { from: "/o/1", path: "//evil.example/x" })).status, 400);
  assert.equal((await add(env, owner, { from: "/o/1", url: "https://example.com/a" })).status, 201);
  const res = await call(env, "/o/1?x=1");
  assert.equal(res.status, 301);
  assert.equal(res.headers.get("Location"), "https://example.com/a?x=1");
});

test("post targets: root posts only, and only for visitors who can see them", async () => {
  const { env, owner } = await setup();
  const author = await person(env);
  const postId = seedPost(env.__sqlite, { authorId: author.id, body: "moved here" });
  const replyId = seedPost(env.__sqlite, { authorId: author.id, body: "a reply", parentId: postId });
  assert.equal((await add(env, owner, { from: "/t/r/1", postId: replyId })).status, 400);
  assert.equal((await add(env, owner, { from: "/t/n/1", postId: 999999 })).status, 404);
  assert.equal((await add(env, owner, { from: "/t/p/1", postId })).status, 201);
  const ok = await call(env, "/t/p/1");
  assert.equal(ok.status, 301);
  assert.equal(ok.headers.get("Location"), "/posts/" + postId);
  // Banned author: the post is hidden from members and guests, so the
  // permalink must not reveal where it lives (GHSA-v5jw-rxc6-4cvv).
  seedBan(env.__sqlite, author.id);
  const guest = await call(env, "/t/p/1");
  assert.equal(guest.status, 404);
  assert.equal(guest.headers.get("Location"), null);
  assert.equal((await call(env, "/t/p/1", { session: owner.session })).status, 301);
});

test("guests on a login-required forum are never redirected", async () => {
  const { env, owner } = await setup();
  assert.equal((await add(env, owner, { from: "/o/2", path: "/about" })).status, 201);
  assert.equal((await setSetting(env, owner, "login_required", true)).status, 200);
  const res = await call(env, "/o/2");
  assert.notEqual(res.status, 301);
  assert.equal(res.headers.get("Location"), null);
  assert.equal((await call(env, "/o/2", { session: owner.session })).status, 301);
});

test("delete removes the mapping", async () => {
  const { env, owner } = await setup();
  assert.equal((await add(env, owner, { from: "/o/3", path: "/about" })).status, 201);
  assert.equal((await call(env, "/api/admin/permalinks?from=" + encodeURIComponent("/o/3"), { method: "DELETE", session: owner.session })).status, 200);
  assert.equal((await call(env, "/o/3")).status, 404);
});

test("helpers: path cleaning, link cleaning, query merge", () => {
  assert.equal(cleanPath(" /a/b/ "), "/a/b");
  assert.equal(cleanPath("a"), "/a");
  assert.equal(cleanPath("/a?b"), null);
  assert.equal(cleanPath("/a b"), null);
  assert.equal(cleanPath("//x"), null);
  assert.equal(cleanPath("/a\\b"), null);
  assert.equal(cleanLink("https://example.com"), "https://example.com/");
  assert.equal(cleanLink("ftp://example.com"), null);
  const origin = "https://wempos-forum.com";
  assert.equal(withQuery("/x?a=1", "?a=2&b=3", origin), "/x?a=1&b=3");
  assert.equal(withQuery("https://example.com/y", "", origin), "https://example.com/y");
});

test("desk panel: builds bodies, lists rows as text, posts and refreshes", async () => {
  assert.deepEqual(bodyFor("/o", "post", " 12 "), { from: "/o", postId: 12 });
  assert.deepEqual(bodyFor("/o", "path", "/about"), { from: "/o", path: "/about" });
  assert.deepEqual(bodyFor("/o", "url", "https://e.x/"), { from: "/o", url: "https://e.x/" });
  assert.equal(targetText({ kind: "url", value: "<b>x</b>" }), "<b>x</b>");
  const calls: [string, string, unknown][] = [];
  let rows: { from: string; to: { kind: string; value: string } }[] = [{ from: "/old", to: { kind: "url", value: "<img src=x>" } }];
  const request = async (path: string, options: { method?: string; body?: unknown } = {}) => {
    calls.push([path, options.method || "GET", options.body]);
    if ((options.method || "GET") === "GET") return { permalinks: rows };
    const sent = options.body as { from: string; path: string };
    if (options.method === "POST") rows = [...rows, { from: sent.from, to: { kind: "path", value: sent.path } }];
    return { ok: true };
  };
  const document = makeFakeDocument();
  const panel = createPermalinksPanel(document, request);
  await panel.ready;
  const q = (selector: string) => asFake(panel).querySelector(selector) ?? assert.fail(selector);
  const list = q(".permalinks-list");
  assert.equal(list.children.length, 1);
  assert.match(list.textContent, /<img src=x>/);
  assert.equal(list.querySelector("img"), null);
  const [from, target] = [...asFake(panel).querySelectorAll("input")] as [FakeNode, FakeNode];
  from.value = "/new";
  target.value = "/about";
  q("select").value = "path";
  await (q(".permalinks-form").querySelector("button") ?? assert.fail("button")).fire("click");
  await new Promise((resolve) => setTimeout(resolve, 0));
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(calls.find((entry) => entry[1] === "POST")?.[2], { from: "/new", path: "/about" });
  assert.equal(q(".permalinks-list").children.length, 2);
});
