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

// The start-up answers a page brings along, so it doesn't have to ask.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ANCHOR, withBootAnswers } from "../api/boot-island.js";
import { createSession } from "../api/core/auth.js";
import worker from "../worker.js";
import { ADMIN, ANN, BOB, forum } from "./helpers/forum.js";

const SHELL = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const BROWSER = "Mozilla/5.0 (X11; Linux) Firefox/140";

async function pages() {
  const site = await forum();
  Object.assign(site.env, { ASSETS: { fetch: async () => new Response(SHELL, { headers: { "Content-Type": "text/html" } }) }, CAPTCHA: "off" });
  const open = async (path, userId = null, { method = "GET", ...headers } = {}) => {
    const cookie = userId ? (await createSession(new Request("https://forum.test"), site.env, userId)).setCookie.split(";")[0] : "";
    const reply = await worker.fetch(new Request("https://forum.test" + path, { method, headers: { "User-Agent": BROWSER, ...(cookie && { Cookie: cookie }), ...headers } }), site.env, { waitUntil() {} });
    const html = await reply.text();
    const block = /<script type="application\/json" id="boot-data">(.*?)<\/script>/s.exec(html);
    return { reply, html, answers: block && JSON.parse(block[1]) };
  };
  return { ...site, open };
}

const EVERY_PAGE = ["/api/emoji", "/api/session", "/api/setup/status", "/api/version"];
const asked = ({ answers }) => Object.keys(answers).sort();

test("the page still has the tag the answers go in front of", () => {
  assert.equal(SHELL.split(ANCHOR).length, 2);
});

test("guests get the roster, members their notices", async () => {
  const { open } = await pages();
  const guest = await open("/");
  assert.deepEqual(asked(guest), [...EVERY_PAGE, "/api/posts", "/api/presence"].sort());
  assert.ok(guest.html.indexOf('id="boot-data"') < guest.html.indexOf(ANCHOR));
  const member = await open("/", ANN);
  assert.deepEqual(asked(member), [...EVERY_PAGE, "/api/posts", "/api/me/cases"].sort());
  const { s, t, b } = member.answers["/api/session"];
  assert.equal(s, 200);
  assert.match(t, /^application\/json/);
  assert.equal(JSON.parse(b).user.id, ANN);
  assert.equal(member.reply.headers.get("Cache-Control"), "no-store");
});

test("a guest's new session cookie comes with the page", async () => {
  const { open } = await pages();
  const { reply, answers } = await open("/");
  const [cookie] = reply.headers.getSetCookie();
  assert.match(cookie, /^__Host-wempo_session=/);
  assert.equal(JSON.parse(answers["/api/session"].b).user, null);
});

test("a post page brings its post, and tags for whoever may change them", async () => {
  const { open, post } = await pages();
  post(1, ANN);
  post(2, BOB, { parent: 1 });
  post(3, ANN, { visibility: "hidden" });
  const has = async (path, userId, name) => asked(await open(path, userId)).includes(name);
  assert.equal(await has("/posts/1", BOB, "/api/posts/1/tags"), true);
  assert.equal(await has("/posts/1", BOB, "/api/tags"), false);
  assert.equal(await has("/posts/1", ANN, "/api/tags"), true);
  assert.equal(await has("/posts/1", ADMIN, "/api/tags"), true);
  assert.equal(await has("/posts/2", BOB, "/api/posts/2/tags"), false, "a reply has no tags");
  const hidden = await open("/posts/3", BOB);
  assert.equal(hidden.answers["/api/posts/3"].s, 404);
  assert.doesNotMatch(hidden.html, /post 3/);
});

test("a feed comes with its page, at the address the page asks", async () => {
  const { open, setting, switchOn } = await pages();
  const feeds = async (path, userId = null) => asked(await open(path, userId)).filter((address) => address.startsWith("/api/posts"));
  assert.deepEqual(await feeds("/?view=new"), ["/api/posts?sort=new"]);
  assert.deepEqual(await feeds("/c/help"), ["/api/posts?board=help"]);
  assert.deepEqual(await feeds("/c/help?view=new"), ["/api/posts?board=help&sort=new"]);
  assert.deepEqual(await feeds("/mine", ANN), ["/api/posts?mine=1"]);
  assert.deepEqual(await feeds("/mine"), [], "a guest has none");
  // The owner's own menu can make another list the home page.
  switchOn("top-menu");
  setting("setting.top_menu", "new|latest");
  assert.deepEqual(await feeds("/"), ["/api/posts?sort=new"]);
});

test("robots and lost pages", async () => {
  const { open } = await pages();
  assert.equal((await open("/", null, { "User-Agent": "Googlebot/2.1" })).answers, null);
  assert.equal((await open("/", null, { "User-Agent": "" })).answers, null);
  assert.equal((await open("/", null, { method: "HEAD" })).answers, null);
  assert.equal((await open("/nope")).answers, null);
});

test("nothing a member wrote can end the block early", async () => {
  const { open, post } = await pages();
  const nasty = "</script><script>alert(1)</script><!-- & \u2028\u2029 $& $1";
  post(1, ANN, { body: nasty });
  const { html, answers } = await open("/posts/1", BOB);
  assert.equal(html.includes("alert(1)</script>"), false);
  assert.equal(JSON.parse(answers["/api/posts/1"].b).body, nasty);
});

test("an answer that isn't JSON, or fails, is left for the page to ask", async () => {
  const request = new Request("https://forum.test/", { headers: { "User-Agent": BROWSER, "If-None-Match": "x", "Sec-Fetch-Dest": "document" } });
  const seen = [];
  const { html, cookies } = await withBootAnswers(ANCHOR, request, { name: "home" }, async (read) => {
    seen.push([read.headers.get("If-None-Match"), read.headers.get("Sec-Fetch-Dest"), read.headers.get("Accept")]);
    if (read.url.endsWith("/api/emoji")) throw new Error("no");
    if (read.url.endsWith("/api/version")) return new Response("busy", { status: 503 });
    return Response.json({}, { headers: { "Set-Cookie": "a=1" } });
  });
  assert.match(html, /setup\/status/);
  assert.doesNotMatch(html, /api\/emoji|api\/version/);
  assert.equal(cookies.length, 3);
  assert.deepEqual(new Set(seen.map(String)), new Set([",empty,application/json"]));
});

test("an answer that broke isn't kept, so the app asks for it itself", async () => {
  const answer = async ({ url }) => Response.json({ user: null }, { status: url.endsWith("/api/version") ? 500 : 200 });
  const request = new Request("https://forum.test/", { headers: { "User-Agent": BROWSER } });
  const { html } = await withBootAnswers(SHELL, request, { name: "home" }, answer);
  const kept = JSON.parse(/id="boot-data">(.*?)<\/script>/s.exec(html)[1]);
  assert.ok(kept["/api/session"]);
  assert.equal(kept["/api/version"], undefined);
});

test("the page and its answers look up who's signed in once, and the next page looks again", async () => {
  const { env, open, run } = await pages();
  const { prepare } = env.FORUM_DB;
  let lookups = 0;
  env.FORUM_DB.prepare = function counted(sql) {
    if (sql.includes("FROM sessions s ")) lookups += 1;
    return prepare.call(this, sql);
  };
  const userIn = ({ answers }) => JSON.parse(answers["/api/session"].b).user;
  assert.equal(userIn(await open("/", ANN)).id, ANN);
  assert.equal(lookups, 1);
  assert.equal(userIn(await open("/", BOB)).id, BOB, "never another visitor's");
  run("UPDATE users SET username = 'Annie' WHERE id = ?", ANN);
  assert.equal(userIn(await open("/", ANN)).username, "Annie");
  assert.equal(lookups, 3);
});
