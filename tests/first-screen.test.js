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
import { forgetOwnerConfig } from "../api/core/owner-config.js";
import { acceptedLanguages } from "../api/first-screen.js";
import worker from "../worker.js";
import { TestD1 } from "./helpers/d1.js";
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
  const searchDb = new TestD1();
  await searchDb.exec(readFileSync(new URL("../migrations-search/0001_search_index.sql", import.meta.url), "utf8"));
  Object.assign(site.env, { ASSETS: assets, CAPTCHA: "off", SEARCH_DB: searchDb });
  const open = async (path, userId = null, headers = {}, cf = undefined) => {
    const cookie = userId ? (await createSession(new Request("https://forum.test"), site.env, userId)).setCookie.split(";")[0] : "";
    const request = new Request("https://forum.test" + path, { headers: { "User-Agent": BROWSER, ...(cookie && { Cookie: cookie }), ...headers } });
    const reply = await worker.fetch(Object.assign(request, { cf }), site.env, { waitUntil() {} });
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
  assert.match(guest, /class="button button-primary" href="\/register".*href="\/signin".*class="feed-tabs"/, "making an account comes first, then the boards");
  assert.match(guest, /<p class="post-body">hello number 12<\/p>/);
  assert.equal(guest.split("<article").length - 1, 10, "two screens full; the app brings the rest");
  assert.doesNotMatch(guest, /hello number 2</);
  assert.match(guest, /<a href="\/users\/Ann"[^>]*>Ann<\/a>|<a class="author-name" href="\/users\/Ann">Ann<\/a>/);
  const member = await open("/", BOB);
  assert.match(member, /class="feed-tabs"/);
  assert.match(member, /^<div [^>]*><section class="panel"><h2 data-icon="hand-heart">[^<]*Bob/, "somebody who hasn't written yet is welcomed");
  assert.doesNotMatch(await open("/", ANN), /hand-heart/);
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
  assert.match(await open("/mine"), /class="button button-primary" href="\/register"/);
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
  assert.match(saved, /<h2>[^<]+<\/h2><p class="muted">[^<]+<\/p><div class="saved-filters">.*<div class="post-list"><article/);
  assert.match(saved, /worth keeping/);
  assert.doesNotMatch(await open("/bookmarks", BLOCKED), /worth keeping/);
  assert.match(await open("/bookmarks"), /class="button button-secondary" href="\/signin"/);
  assert.equal(await open("/bookmarks?folder=1", ANN), "", "a folder that isn't there");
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

test("a hidden profile keeps its page head generic and never shows its bio", async () => {
  const { open, post, run, env } = await pages();
  post(1, ANN);
  run("UPDATE users SET bio = ? WHERE id = ?", "secret ducks", ANN);
  run(
    "INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.allow_users_to_hide_profile', 'true', ?), (?, '1', ?)",
    NOW, `hide_profile.${ANN}`, NOW,
  );
  const titleOf = async (path) => {
    const reply = await worker.fetch(new Request("https://forum.test" + path, { headers: { "User-Agent": BROWSER } }), env, { waitUntil() {} });
    return /<title>([^<]*)<\/title>/.exec(await reply.text())?.[1] ?? "";
  };
  // The first-screen tells a human visitor the profile is private; it never paints the bio.
  assert.doesNotMatch(await open("/users/Ann"), /secret ducks/, "a hidden profile never shows its bio");
  // The <head> (crawlers, link previews) is the same one a name that doesn't exist gets: no "Ann".
  const hidden = await titleOf("/users/Ann");
  assert.equal(hidden, await titleOf("/users/Nobody_here"), "hidden and missing names share one head");
  assert.doesNotMatch(hidden, /Ann/, "the head never names a hidden member");
});

test("an invite: a guest gets the way in, a member goes home", async () => {
  const { open } = await pages();
  assert.match(await open("/join?ref=Ann"), /^<div class="first-screen"[^>]*><section class="panel join-panel"><h1 data-icon="person">[^<]+<\/h1><p>[^<]+<\/p><a class="button button-primary" href="\/register" data-icon="user-plus">/);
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

test("and on the sign-up page, with the rules next to the boxes", async () => {
  const { open } = await pages();
  const screen = await open("/register");
  assert.match(screen, /<input id="signup-username" name="username"[^>]*aria-describedby="signup-username-description"/);
  assert.match(screen, /<input id="signup-password" name="password" type="password"[^>]*minlength="12"/);
  assert.doesNotMatch(screen, /<form|<button/, "nothing to send yet");
  assert.equal(await open("/register", ANN), "", "a member goes home");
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

test("nobody waits while all the texts get copied, unless the owner changed some", async () => {
  const { env, open, setting, switchOn } = await pages();
  switchOn("site-texts");
  let copies = 0;
  const counted = (texts) => new Proxy(texts, { ownKeys: (target) => { copies += 1; return Reflect.ownKeys(target); } });
  const { fetch: shipped } = env.ASSETS;
  // A language no other test here reads: the texts are kept after the first page.
  env.ASSETS = { fetch: async (request) => {
    const reply = await shipped(request);
    return new URL(request.url).pathname === "/locales/nl.json" ? { json: async () => counted(await reply.json()) } : reply;
  } };
  const reader = { "Accept-Language": "nl" };
  assert.match(await open("/", null, reader), /lang="nl"/);
  assert.equal(copies, 0);
  setting("site_text.nl.feed.recentActivity", "net gezegd");
  assert.match(await open("/", null, reader), /net gezegd/);
  assert.equal(copies, 1);
});

test("days and times are the ones where the reader lives", async () => {
  const site = await lived();
  // Still the 28th in Los Angeles, already the 29th in Tokyo.
  const then = Date.UTC(2025, 11, 29, 2) / 1000;
  site.run("UPDATE posts SET created_at = ? WHERE id = 1", then);
  site.run("UPDATE users SET created_at = ? WHERE id = ?", then, ANN);
  await site.index();
  const words = { "/": /Dec (\d+), 2025/, "/users": /12\/(\d+)\/2025/, "/users/Ann": /December (\d+), 2025/, "/filter": /December (\d+), 2025/, "/search?q=cat": /12\/(\d+)\/2025, \d+:/ };
  for (const [path, day] of Object.entries(words)) {
    const [west, east, unknown] = await Promise.all(["America/Los_Angeles", "Asia/Tokyo", undefined].map((timezone) => site.open(path, null, {}, { timezone })));
    assert.equal(day.exec(west)?.[1], "28", path);
    assert.equal(day.exec(east)?.[1], "29", path);
    assert.ok(day.test(unknown), path);
  }
  assert.match(await site.open("/search?q=cat", null, {}, { timezone: "Asia/Tokyo" }), /12\/29\/2025, 11:00:00/);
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

/** A forum with something on every page. */
async function lived() {
  const site = await pages();
  const { post, run, switchOn } = site;
  for (const id of ["search", "about", "user-directory", "list-filter", "top-lists", "page-publishing"]) switchOn(id);
  post(1, ANN, { board: "help", body: "a cat <b>story</b> ||the butler||" });
  post(2, BOB, { parent: 1, body: "my cat too ||did it||" });
  run("UPDATE users SET bio = 'i like <i>cats</i>' WHERE id = ?", ANN);
  run("INSERT INTO bookmarks (user_id, post_id, created_at) VALUES (?, 1, ?)", BOB, NOW);
  run("INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (1, ?, 'like', ?)", BOB, NOW);
  const index = async () => assert.equal((await site.owner("search/backfill", "POST", {})).status, 200);
  await index();
  return { ...site, index };
}

test("every other page people land on shows what it's about", async () => {
  const { open } = await lived();
  const shows = [
    ["/?q=cat", null, [/personal-intro/, /<mark class="search-hit">cat<\/mark>/, /reply-search-body/, /class="post-list"/]],
    ["/search?q=cat", null, [/full-search-form/, /value="cat"/, /full-search-results/, /<mark/]],
    ["/search", null, [/full-search-form/]],
    ["/users/Ann", BOB, [/<h1 class="page-heading profile-name">Ann<\/h1>/, /i like &lt;i&gt;cats&lt;\/i&gt;/, /profile-post-counts/]],
    ["/users/Ann", ANN, [/profile-next-badge/]],
    ["/?settings=fun", ANN, [/id="settings-filter-input"/, /id="settings-tab-fun"[^>]*aria-selected="true"/, /<h2 class="settings-group-title" id="settings-group-fun" data-icon="sparkles">/]],
    ["/?settings", null, [/class="settings-sign-in"/, /href="\/signin"/]],
    ["/notifications", ANN, [/notifications-panel/]],
    ["/notifications", null, [/href="\/signin"/]],
    ["/bookmarks", BOB, [/saved-folders/, /a cat &lt;b&gt;/]],
    ["/bookmarks", null, [/href="\/signin"/]],
    ["/users", null, [/<input id="user-directory-name"/, /user-directory-table/, /href="\/users\/Bob"/]],
    ["/leaderboard", null, [/leaderboard-table/, />Ann</]],
    ["/filter?q=board:help", null, [/<input id="list-filter-words"/, /list-filter-syntax/, /href="\/posts\/1"/]],
    ["/top", null, [/top-lists/, /href="\/posts\/1"/]],
    ["/tags", null, [/tag-index/]],
    ["/rules", null, [/<h2[ >]/]],
    ["/about", null, [/about-stats/, /href="\/users\/Olu"/]],
    ["/terms", null, [/legal-draft/, /post-body/]],
    ["/privacy", null, [/legal-draft/, /post-body/]],
    ["/copyright", null, [/legal-draft/, /post-body/]],
    ["/take-it-down", null, [/legal-draft/, /post-body/]],
    ["/join?ref=Ann", null, [/join-panel/, /href="\/register"/]],
    ["/.well-known/mcp-setup", null, [/https:\/\/forum\.test\/mcp/]],
  ];
  for (const [path, userId, patterns] of shows) {
    const screen = await open(path, userId);
    for (const pattern of patterns) assert.match(screen, pattern, `${path} for ${userId ?? "a guest"}`);
    assert.doesNotMatch(screen, /the butler|did it|<b>story|<i>cats/, path);
    assert.doesNotMatch(screen, /<button(?![^>]* disabled)/, `${path}: nothing can be pressed yet`);
  }
});

test("the notifications page counts replies before it's cut short, and leaves the days to the app", async () => {
  const { open, post, run } = await pages();
  const tell = (postId, minutesAgo, readAt = NOW) => run("INSERT INTO notifications (user_id, target_post_id, created_at, read_at) VALUES (?, ?, ?, ?)",
    ANN, postId, NOW - minutesAgo * 60, readAt);
  for (let id = 1; id <= 22; id += 1) post(id, ANN);
  tell(1, 1);
  for (let id = 2; id <= 22; id += 1) tell(id, id);
  tell(1, 30, null);
  const screen = await open("/notifications", ANN);
  const rows = screen.match(/<button[^>]*notification-item[^>]*>/g);
  assert.equal(rows.length, 20);
  assert.match(rows[0], /notification-group notification-unread/);
  assert.doesNotMatch(screen, /notification-day/);
});

test("a small page shows a reader only what the API would", async () => {
  const { index, open, post, run } = await lived();
  post(3, ANN, { body: "a hidden cat" });
  await index();
  assert.match(await open("/search?q=cat", BOB), /a hidden/);
  run("UPDATE posts SET visibility = 'hidden' WHERE id = 3");
  for (const path of ["/?q=cat", "/search?q=cat", "/top", "/filter"]) assert.doesNotMatch(await open(path, BOB), /a hidden/, path);
  assert.doesNotMatch(await open("/users/Ann", BLOCKED), /i like/, "Ann and Blo blocked each other");
  assert.equal(await open("/users/Ban"), "", "the line about a ban needs the app");
  assert.equal(await open("/users/nobody"), "");
  assert.equal(await open("/tag/nothing"), "");
  assert.equal(await open("/pub/not-there"), "");
  assert.equal(await open("/join", ANN), "", "a member goes home");
  for (const path of ["/users/Ann", "/notifications", "/?settings", "/bookmarks"]) assert.equal(await open(path, OWNER), "", path);
  run("DELETE FROM instance_modules WHERE id = 'user-directory'");
  forgetOwnerConfig();
  assert.equal(await open("/users"), "", "switched off");
});

test("a page with everything in it stays within the database's limit", async () => {
  const { env, open, post, switchOn } = await pages();
  for (const { id } of MODULES) switchOn(id);
  for (let id = 1; id <= 25; id += 1) post(id, id % 2 ? ANN : BOB, { board: "help" });
  for (let id = 26; id <= 40; id += 1) post(id, BOB, { parent: 1 });
  let queries = 0;
  const counted = (statement) => new Proxy(statement, {
    get(real, name) {
      const value = real[name];
      if (name === "bind") return (...values) => counted(real.bind(...values));
      if (["first", "all", "run", "raw"].includes(name)) queries += 1;
      return typeof value === "function" ? value.bind(real) : value;
    },
  });
  for (const db of [env.FORUM_DB, env.SEARCH_DB]) {
    const [prepare, batch] = [db.prepare.bind(db), db.batch.bind(db)];
    db.prepare = (sql) => counted(prepare(sql));
    // A batch counts as one: https://developers.cloudflare.com/d1/platform/limits/ (read 2026-12-27).
    db.batch = (statements) => {
      queries += 1;
      return batch(statements);
    };
  }
  const small = ["/?q=post", "/search?q=post", "/users/Bob", "/?settings", "/notifications", "/bookmarks", "/users", "/leaderboard", "/filter?q=board:help", "/top", "/tags",
    "/rules", "/about", "/terms", "/take-it-down", "/join", "/.well-known/mcp-setup"];
  for (const path of ["/", "/c/help", "/mine", "/posts/1", "/signin", ...small]) {
    for (const userId of [null, ANN, ADMIN]) {
      queries = 0;
      await open(path, userId);
      assert.ok(queries > 0 && queries <= MOST_QUERIES, `${path} took ${queries} queries`);
    }
  }
});
