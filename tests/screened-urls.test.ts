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

// Screened links (Discourse-parity F7): off-by-default module, staff-only
// list, matches counted and logged per entry, "flag" files one AutoMod
// report, "watch" never does, staff authors are never flagged, and a post
// is never blocked or hidden.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { cleanEntry, entryMatches, linksIn, screenPost } from "../api/screened-urls.ts";
import { asFake, makeFakeDocument } from "./helpers/fake-dom.ts";
import { createScreenedUrlsPanel } from "#client/desk/screened-urls.js";

let counter = 0;
type Who = { session: ForgedSession };
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "su" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const PATH = "/api/admin/screened-urls";
const add = (env: TestEnv, who: Who, body: unknown) => call(env, PATH, { method: "POST", session: who.session, body });
const reports = (env: TestEnv, postId: number) => env.__sqlite
  .prepare("SELECT reason FROM automod_actions WHERE action = 'report' AND target_type = 'post' AND target_id = ?").all(postId);

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  if (on) {
    const res = await call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key: "screened-urls", value: true } });
    assert.equal(res.status, 200);
  }
  return { env, owner };
}

test("cleanEntry normalises links and domains, refuses junk", () => {
  assert.equal(cleanEntry("https://WWW.Spam.Example/Buy/"), "spam.example/Buy");
  assert.equal(cleanEntry("spam.example"), "spam.example");
  assert.equal(cleanEntry("http://spam.example:8080/x"), "spam.example:8080/x");
  for (const bad of ["", "localhost", "spam example.com", "spam.example/?a=1", "user@spam.example", "javascript:alert(1)", 5, null]) {
    assert.equal(cleanEntry(bad), null, String(bad));
  }
});

test("linksIn and entryMatches: domains cover subdomains, paths cover what's under them", () => {
  const links = linksIn("look https://www.Shop.spam.example/deal/ and (http://ok.example/a). also https://spam.example/buy/now?x=1");
  assert.deepEqual(links, ["shop.spam.example/deal", "ok.example/a", "spam.example/buy/now"]);
  assert.ok(entryMatches("spam.example", "shop.spam.example/deal"));
  assert.ok(!entryMatches("spam.example", "notspam.example/x"));
  assert.ok(entryMatches("spam.example/buy", "spam.example/buy/now"));
  assert.ok(!entryMatches("spam.example/buy", "spam.example/buyer"));
});

test("off by default: the admin API 404s and posts aren't checked", async () => {
  const { env, owner } = await setup({ on: false });
  assert.equal((await call(env, PATH, { session: owner.session })).status, 404);
  env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, 0)")
    .run("screened_url.spam.example", JSON.stringify({ action: "flag", matches: 0 }));
  const member = await person(env);
  const postId = seedPost(env.__sqlite, { authorId: member.id, body: "https://spam.example/x" });
  assert.deepEqual(await screenPost(env, { postId, body: "https://spam.example/x" }), { matched: [], flagged: false });
  assert.equal(reports(env, postId).length, 0);
});

test("only staff can list, add or delete", async () => {
  const { env } = await setup();
  const member = await person(env);
  assert.equal((await call(env, PATH, { session: member.session })).status, 403);
  assert.equal((await add(env, member, { url: "spam.example" })).status, 403);
  assert.equal((await call(env, PATH + "?url=spam.example", { method: "DELETE", session: member.session })).status, 403);
});

test("add, list, refuse duplicates and bad actions, delete", async () => {
  const { env, owner } = await setup();
  assert.equal((await add(env, owner, { url: "https://spam.example/", action: "flag" })).status, 201);
  assert.equal((await add(env, owner, { url: "SPAM.example" })).status, 409);
  assert.equal((await add(env, owner, { url: "other.example", action: "block" })).status, 400);
  assert.equal((await add(env, owner, { url: "not a link" })).status, 400);
  const listed = (await (await call(env, PATH, { session: owner.session })).json()) as { entries: { url: string; action: string; matches: number }[] };
  assert.deepEqual(listed.entries.map((entry) => [entry.url, entry.action, entry.matches]), [["spam.example", "flag", 0]]);
  assert.equal((await call(env, PATH + "?url=spam.example", { method: "DELETE", session: owner.session })).status, 200);
  assert.equal(((await (await call(env, PATH, { session: owner.session })).json()) as { entries: unknown[] }).entries.length, 0);
});

test("watch only counts and logs; it never files a report", async () => {
  const { env, owner } = await setup();
  await add(env, owner, { url: "spam.example", action: "watch" });
  const member = await person(env);
  const body = "buy at https://spam.example/now";
  const postId = seedPost(env.__sqlite, { authorId: member.id, body });
  assert.deepEqual(await screenPost(env, { postId, body }), { matched: ["spam.example"], flagged: false });
  assert.equal(reports(env, postId).length, 0);
  const [entry] = ((await (await call(env, PATH, { session: owner.session })).json()) as { entries: { matches: number; recent: Record<string, unknown>[] }[] }).entries;
  assert.ok(entry);
  assert.equal(entry.matches, 1);
  assert.equal(entry.recent.length, 1);
  assert.deepEqual({ ...entry.recent[0], at: undefined }, { link: "spam.example/now", postId, authorId: member.id, at: undefined, reported: false });
});

test("flag files one AutoMod report per post; the post stays up", async () => {
  const { env, owner } = await setup();
  await add(env, owner, { url: "spam.example", action: "flag" });
  const member = await person(env);
  const body = "https://spam.example/a";
  const postId = seedPost(env.__sqlite, { authorId: member.id, body });
  assert.equal((await screenPost(env, { postId, body })).flagged, true);
  assert.equal((await screenPost(env, { postId, body })).flagged, false);
  assert.deepEqual(reports(env, postId).map((row) => row.reason), ["Screened link: spam.example"]);
  const post = env.__sqlite.prepare("SELECT visibility FROM posts WHERE id = ?").get(postId);
  assert.equal(post?.visibility, "public");
  const [entry] = ((await (await call(env, PATH, { session: owner.session })).json()) as { entries: { matches: number; recent: Record<string, unknown>[] }[] }).entries;
  assert.ok(entry);
  assert.equal(entry.matches, 2);
  assert.deepEqual(entry.recent.map((match) => match.reported), [false, true]);
});

test("staff authors are counted but never flagged", async () => {
  const { env, owner } = await setup();
  await add(env, owner, { url: "spam.example", action: "flag" });
  const body = "https://spam.example/a";
  const postId = seedPost(env.__sqlite, { authorId: owner.id, body });
  assert.deepEqual(await screenPost(env, { postId, body }), { matched: ["spam.example"], flagged: false });
  assert.equal(reports(env, postId).length, 0);
});

test("a real post with a screened link is still created", async () => {
  const { env, owner } = await setup();
  await add(env, owner, { url: "spam.example", action: "flag" });
  const member = await person(env);
  const res = await call(env, "/api/posts", { method: "POST", session: member.session, body: { body: "hi https://spam.example/x", board: "general" } });
  assert.equal(res.status, 201);
});

test("desk panel lists entries with their action and recent matches (textContent only)", async () => {
  const document = makeFakeDocument();
  const calls: [string, string][] = [];
  const request = async (path: string, options?: { method?: string }) => {
    calls.push([path, options?.method ?? "GET"]);
    return { entries: [{ url: "spam.example", action: "flag", matches: 1, recent: [{ link: "spam.example/<b>", postId: 7, at: null, reported: true }] }] };
  };
  const panel = createScreenedUrlsPanel(document, request);
  await panel.ready;
  const list = asFake(panel).querySelector(".permalinks-list");
  assert.ok(list);
  assert.ok(list.textContent.includes("spam.example"));
  assert.ok(list.textContent.includes("spam.example/<b>"));
  assert.equal(list.querySelector("a")?.href, "/posts/7");
  assert.deepEqual(calls[0], ["/api/admin/screened-urls", "GET"]);
});
