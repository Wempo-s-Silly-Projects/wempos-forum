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

// The posts the server paints into the page, before the app is up.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createSession } from "../api/core/auth.js";
import { MODULES } from "../api/core/modules.js";
import { acceptedLanguages } from "../api/first-screen.js";
import worker from "../worker.js";
import { ADMIN, ANN, BLOCKED, BOB, NOW, OWNER, forum } from "./helpers/forum.js";

const file = (path) => readFileSync(new URL(`../public${path}`, import.meta.url));
const BROWSER = "Mozilla/5.0 (X11; Linux) Firefox/140";
const MOST_QUERIES = 50;

/** The forum with its real page and texts. open() answers what's painted: "" for nothing. */
async function pages() {
  const site = await forum();
  const assets = { fetch: async ({ url }) => {
    const { pathname } = new URL(url);
    return pathname.startsWith("/locales/") ? new Response(file(pathname)) : new Response(file("/index.html"), { headers: { "Content-Type": "text/html" } });
  } };
  Object.assign(site.env, { ASSETS: assets, CAPTCHA: "off" });
  const open = async (path, userId = null, headers = {}) => {
    const cookie = userId ? (await createSession(new Request("https://forum.test"), site.env, userId)).setCookie.split(";")[0] : "";
    const reply = await worker.fetch(new Request("https://forum.test" + path, { headers: { "User-Agent": BROWSER, ...(cookie && { Cookie: cookie }), ...headers } }), site.env, { waitUntil() {} });
    const html = await reply.text();
    return /<div class="first-screen".*(?=<\/main>)/s.exec(html)?.[0] ?? "";
  };
  return { ...site, open };
}

test("home shows a guest the newest posts and the way in, a member the boards", async () => {
  const { open, post } = await pages();
  for (let id = 1; id <= 12; id += 1) post(id, ANN, { body: `hello number ${id}` });
  const guest = await open("/");
  assert.match(guest, /^<div class="first-screen" lang="en" dir="ltr"><section class="personal-intro"><h1 class="page-heading">/);
  assert.match(guest, /href="\/signin"/);
  assert.match(guest, /<p class="post-body">hello number 12<\/p>/);
  assert.equal(guest.split("<article").length - 1, 10, "two screens full; the app brings the rest");
  assert.doesNotMatch(guest, /hello number 2</);
  assert.match(guest, /<a href="\/users\/Ann"[^>]*>Ann<\/a>|<a class="author-name" href="\/users\/Ann">Ann<\/a>/);
  const member = await open("/", BOB);
  assert.match(member, /class="feed-tabs"/);
  assert.doesNotMatch(member, /passkey-sign-in/);
});

test("a board, your own posts, and a post with its replies", async () => {
  const { open, post } = await pages();
  post(1, ANN, { board: "help", body: "# how\n\nplease help" });
  post(2, BOB, { parent: 1, body: "like this" });
  const board = await open("/c/help");
  assert.match(board, /<h3 class="post-heading">how<\/h3><p class="post-body">\s*please help<\/p>/);
  assert.match(await open("/c/showcase"), /class="empty-state"/);
  assert.match(await open("/mine", ANN), /please help/);
  assert.match(await open("/mine"), /class="button button-secondary" href="\/signin"/);
  const opened = await open("/posts/1", BOB);
  assert.ok(opened.indexOf("please help") < opened.indexOf("replies-list") && opened.indexOf("replies-list") < opened.indexOf("like this"));
  assert.match(opened, /role-badge-you/);
});

test("saved posts, for the member they belong to", async () => {
  const { open, post, run } = await pages();
  post(1, BOB, { body: "worth keeping" });
  assert.match(await open("/bookmarks", ANN), /class="empty-state"/);
  run("INSERT INTO bookmarks (user_id, post_id, created_at) VALUES (?, 1, ?)", ANN, NOW);
  const saved = await open("/bookmarks", ANN);
  assert.match(saved, /<h2>[^<]+<\/h2><p class="muted">[^<]+<\/p><div class="post-list"><article/);
  assert.match(saved, /worth keeping/);
  assert.doesNotMatch(await open("/bookmarks", BLOCKED), /worth keeping/);
  assert.match(await open("/bookmarks"), /class="button button-secondary" href="\/signin"/);
  assert.equal(await open("/bookmarks?folder=1", ANN), "", "a folder is the app's");
  run("UPDATE posts SET visibility = 'hidden' WHERE id = 1");
  assert.doesNotMatch(await open("/bookmarks", ANN), /worth keeping/);
});

test("the leaderboard, with points when the forum has them", async () => {
  const { open, post, switchOn } = await pages();
  assert.match(await open("/leaderboard"), /class="empty-state"/);
  post(1, ANN);
  const plain = await open("/leaderboard");
  assert.match(plain, /<table class="leaderboard-table" aria-label="[^"]+">/);
  assert.match(plain, /<td class="leaderboard-rank">#1<\/td><td><a class="leaderboard-name" href="\/users\/Ann">Ann<\/a><\/td>/);
  assert.doesNotMatch(plain, /leaderboard-points/);
  switchOn("discourse-gamification");
  assert.match(await open("/leaderboard", BOB), /leaderboard-points.*leaderboard-score/s);
});

test("a profile: the name, the picture's place and the bio", async () => {
  const { open, post, run } = await pages();
  post(1, ANN);
  run("UPDATE users SET bio = ? WHERE id = ?", "i <3 </main> ducks", ANN);
  const profile = await open("/users/Ann");
  assert.match(profile, /<h1 class="page-heading profile-name">Ann<\/h1>/);
  assert.match(profile, /<p class="profile-bio">i &lt;3 &lt;\/main&gt; ducks<\/p>/);
  assert.equal(await open("/users/Nobody_here"), "");
  assert.doesNotMatch(await open("/users/Ann", BLOCKED), /ducks/, "Ann and Blo blocked each other");
  run("INSERT INTO bans (user_id, reason, created_at) VALUES (?, 'x', ?)", ANN, NOW);
  assert.equal(await open("/users/Ann"), "", "the ban's countdown is the app's");
});

test("an invite: a guest gets the way in, a member goes home", async () => {
  const { open } = await pages();
  assert.match(await open("/join?ref=Ann"), /^<div class="first-screen"[^>]*><section class="panel join-panel"><h1>[^<]+<\/h1><p>[^<]+<\/p><a class="button" href="\/signin">/);
  assert.equal(await open("/join?ref=Ann", BOB), "");
});

test("only what this visitor may read", async () => {
  const { open, post } = await pages();
  post(1, ANN, { body: "ann wrote this" });
  post(2, BOB, { body: "a hidden one", visibility: "hidden" });
  assert.doesNotMatch(await open("/", BLOCKED), /ann wrote this/, "Ann and Blo blocked each other");
  assert.match(await open("/", BOB), /ann wrote this/);
  assert.equal(await open("/posts/2", ANN), "");
  assert.equal(await open("/posts/99"), "");
  // Staff see more than members do, so nothing of theirs is copied into a page.
  assert.equal(await open("/", ADMIN), "");
  assert.equal(await open("/", OWNER), "");
  assert.equal(await open("/", null, { "User-Agent": "Googlebot/2.1" }), "");
});

test("what somebody typed stays text, spoilers stay covered, and a new account's links aren't links", async () => {
  const { open, post, run } = await pages();
  post(1, ANN, { body: "<img src=x onerror=alert(1)> \"' </main> $& ||the butler|| [here](https://spam.example/x)" });
  const fresh = await open("/posts/1");
  assert.doesNotMatch(fresh, /<img src=x|the butler|href="https:/);
  assert.match(fresh, /&lt;img src=x onerror=alert\(1\)&gt; &quot;' &lt;\/main&gt; \$&amp;/);
  assert.match(fresh, /<span class="plain-link">here \(https:\/\/spam\.example\/x\)<\/span>/);
  run("UPDATE users SET created_at = ? WHERE id = ?", NOW - 30 * 86_400, ANN);
  const settled = await open("/posts/1");
  assert.match(settled, /<a href="https:\/\/spam\.example\/x" target="_blank" rel="noopener noreferrer">here<\/a>/);
});

test("a guest can start typing on the sign-in page, but nothing can be sent yet", async () => {
  const { open } = await pages();
  const screen = await open("/signin");
  assert.match(screen, /<form method="post">/);
  assert.match(screen, /<input id="signin-password" name="password" type="password"[^>]* required>/);
  assert.equal((screen.match(/<button/g) ?? []).length, 2);
  assert.equal((screen.match(/<button[^>]* disabled>/g) ?? []).length, 2);
  assert.equal(await open("/signin", ANN), "", "a member goes home");
});

test("the reader's language, or the owner's", async () => {
  const { open, setting } = await pages();
  const [german, arabic] = [JSON.parse(file("/locales/de.json")), JSON.parse(file("/locales/ar.json"))];
  const screen = await open("/", null, { "Accept-Language": "xx, en;q=0.5, de-AT" });
  assert.ok(screen.startsWith('<div class="first-screen" lang="de" dir="ltr">'));
  assert.ok(screen.includes(german["feed.recentActivity"]));
  setting("setting.default_locale", "ar");
  const owners = await open("/", null, { "Accept-Language": "de" });
  assert.ok(owners.startsWith('<div class="first-screen" lang="ar" dir="rtl">'));
  assert.ok(owners.includes(arabic["feed.recentActivity"]));
  assert.deepEqual(acceptedLanguages("fr;q=0.4, *, sv;q=0, nl"), ["nl", "fr"]);
  assert.deepEqual(acceptedLanguages(null), []);
});

test("two readers at once don't get each other's page", async () => {
  const { open, post } = await pages();
  post(1, ANN);
  const [french, dutch, member] = await Promise.all([open("/", null, { "Accept-Language": "fr" }), open("/", null, { "Accept-Language": "nl" }), open("/", BOB)]);
  assert.match(french, /lang="fr"/);
  assert.match(dutch, /lang="nl"/);
  assert.match(member, /lang="en"/);
  assert.equal(globalThis.document, undefined);
  assert.equal(globalThis.Node, undefined);
});

test("a page with everything in it stays within the database's limit", async () => {
  const { env, open, post, switchOn } = await pages();
  for (const { id } of MODULES) switchOn(id);
  for (let id = 1; id <= 25; id += 1) post(id, id % 2 ? ANN : BOB, { board: "help" });
  for (let id = 26; id <= 40; id += 1) post(id, BOB, { parent: 1 });
  let queries = 0;
  const { FORUM_DB: db } = env;
  const [prepare, batch] = [db.prepare.bind(db), db.batch.bind(db)];
  const counted = (statement) => new Proxy(statement, {
    get(real, name) {
      const value = real[name];
      if (name === "bind") return (...values) => counted(real.bind(...values));
      if (["first", "all", "run", "raw"].includes(name)) queries += 1;
      return typeof value === "function" ? value.bind(real) : value;
    },
  });
  db.prepare = (sql) => counted(prepare(sql));
  // A batch counts as one: https://developers.cloudflare.com/d1/platform/limits/ (read 2026-12-27).
  db.batch = (statements) => {
    queries += 1;
    return batch(statements);
  };
  for (const path of ["/", "/c/help", "/mine", "/bookmarks", "/leaderboard", "/users/Ann", "/join", "/posts/1", "/signin"]) {
    for (const userId of [null, ANN, ADMIN]) {
      queries = 0;
      await open(path, userId);
      assert.ok(queries > 0 && queries <= MOST_QUERIES, `${path} took ${queries} queries`);
    }
  }
});
