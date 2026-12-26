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

// First screens beyond posts (api/first-screen-lists.ts): every other page kind
// comes painted too, in the visitor's language, from the API's own answer.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeAssets, makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedBan, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { MARKUP_DOCUMENT, newMarkupRoot } from "../api/core/markup-dom.ts";
import { renderFirstScreen } from "../api/first-screen.ts";
import { listPagePath, readsNothingHere } from "../api/first-screen-lists.ts";
import { BOOT_ISLAND_ID } from "../api/boot-island.ts";
import { createTranslator, t, withTranslator } from "../src/client/i18n.ts";
import { routeForPath } from "#client/router.js";

const file = (path: string) => readFileSync(new URL("../public/" + path, import.meta.url), "utf8");
const SHELL = file("index.html");
const table = (code: string) => JSON.parse(file(`locales/${code}.json`)) as Record<string, string>;
const EN = table("en");
const BROWSER = "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0";
const MODULES = ["user-directory", "top-lists", "list-filter", "about", "page-publishing"];

async function world() {
  const env = makeEnv({
    CAPTCHA: "off",
    ASSETS: makeAssets((request) => {
      const { pathname } = new URL(request.url);
      return pathname.startsWith("/locales/")
        ? new Response(file(pathname.slice(1)), { headers: { "Content-Type": "application/json" } })
        : new Response(SHELL, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }),
  });
  const db = env.__sqlite;
  const id = {
    alice: await seedUser(db, { username: "alice" }), zzbanned: await seedUser(db, { username: "zzbanned" }),
    viewer: await seedUser(db, { username: "viewer" }), boss: await seedUser(db, { username: "boss", role: "admin" }),
  };
  const shown = seedPost(db, { authorId: id.alice, body: "VISIBLETXT <img src=x onerror=1> fox" });
  const hidden = seedPost(db, { authorId: id.alice, body: "HIDDENTXT fox", visibility: "hidden" });
  const banned = seedPost(db, { authorId: id.zzbanned, body: "BANNEDTXT fox" });
  seedBan(db, id.zzbanned);
  const own = seedPost(db, { authorId: id.viewer, body: "OWNTXT words" });
  db.prepare("INSERT INTO forum_tags (id, slug, label, created_by, created_at) VALUES (1, 'art', '<b>Art</b>', ?, 1)").run(id.boss);
  for (const post of [shown, hidden, banned]) {
    db.prepare("INSERT INTO thread_tags (post_id, tag_id) VALUES (?, 1)").run(post);
    db.prepare("INSERT INTO bookmarks (user_id, post_id, created_at) VALUES (?, ?, ?)").run(id.viewer, post, now());
  }
  db.prepare("INSERT INTO notifications (user_id, target_post_id, reply_id, label, created_at) VALUES (?, ?, NULL, 'You were mentioned by <i>alice</i>', ?)").run(id.viewer, shown, now());
  const boss = forgeSession(db, id.boss);
  for (const key of MODULES) assert.equal((await call(env, "/api/admin/settings", { method: "PUT", session: boss, body: { key, value: true } })).status, 200, key);
  assert.equal((await call(env, `/api/published-pages?post=${shown}`, { method: "PUT", session: boss, body: { slug: "house-rules" } })).status, 200);
  return { env, db, id, boss, viewer: forgeSession(db, id.viewer), own };
}
type World = Awaited<ReturnType<typeof world>>;
async function open(w: World, path: string, session?: ForgedSession, language = "en") {
  const res = await call(w.env, path, { ...(session ? { session } : {}), headers: { "User-Agent": BROWSER, "Accept-Language": language } });
  const html = await res.text();
  return { status: res.status, html, main: html.slice(html.indexOf("<main"), html.indexOf("</main>")) };
}
const escaped = (text: string) => text.replaceAll("&", "&amp;");

// path, the locale key its heading shows, and something from its own data
const PAGES: readonly (readonly [string, string, RegExp])[] = [
  ["/rules", "pages.rulesTitle", /<p/],
  ["/terms", "pages.termsTitle", /legal-draft[\s\S]*post-body/],
  ["/privacy", "pages.privacyTitle", /post-body/],
  ["/copyright", "pages.copyrightTitle", /post-body/],
  ["/take-it-down", "takeItDown.title", /post-body/],
  ["/report-illegal", "shell.reportIllegal", /post-body/],
  ["/about", "about.staffTitle", /href="\/users\/boss"/],
  ["/pub/house-rules", "publishedPage.discussion", /published-page-body post-body[\s\S]*VISIBLETXT/],
  ["/tags", "nav.tags", /href="\/tag\/art"/],
  ["/tag/art", "tags.pageTitle", /VISIBLETXT/],
  ["/leaderboard", "pages.leaderboardTitle", /href="\/users\/alice"/],
  ["/users", "app.pageUsers", /href="\/users\/alice"/],
  ["/users?order=posts&period=week", "app.pageUsers", /aria-current="true"/],
  ["/top?period=all", "app.pageTop", /aria-current="page"/],
  ["/filter?q=by%3Aalice", "app.pageFilter", /VISIBLETXT/],
  ["/.well-known/mcp-setup", "mcpSetup.title", /\/mcp/],
  ["/join", "join.title", /href="\/signin"/],
  ["/notifications", "notificationsPage.title", /href="\/signin"/],
  ["/bookmarks", "feed.savedTitle", /href="\/signin"/],
  ["/mine", "feed.myPosts", /href="\/signin"/],
];
const RAW_KEY = />[a-z]\w*(?:\.\w+)+</;

test("every page kind comes painted for a guest, in their language, and shows nothing hidden", async () => {
  const w = await world();
  const de = table("de");
  const problems: string[] = [];
  const attempt = (check: () => void) => { try { check(); } catch (error) { problems.push(String((error as Error).message).slice(0, 300)); } };
  for (const [path, key, data] of PAGES) {
    for (const [code, words] of [["en", EN], ["de", { ...EN, ...de }]] as const) {
      const { status, main } = await open(w, path, undefined, code);
      attempt(() => {
        assert.equal(RAW_KEY.exec(main)?.[0], undefined, path);
        assert.equal(status, 200, path);
        assert.match(main, /data-first-screen/, `${path} is painted`);
        const title = escaped((words[key] ?? "?").split("{")[0] ?? "");
        assert.ok(main.includes(title), `${path} in ${code} says "${title}"`);
        assert.match(main, data, path);
        assert.doesNotMatch(main, RAW_KEY, `${path} in ${code}: no untranslated key`);
        assert.doesNotMatch(main, /HIDDENTXT|BANNEDTXT|<img src=x|<b>Art|<script/, path);
        assert.doesNotMatch(main, /<button(?![^>]* disabled)/, `${path}: nothing to press before the app is up`);
      });
    }
  }
  assert.deepEqual(problems, []);
  assert.equal(t("nav.tags"), "nav.tags", "no visitor's language stays behind");
});

test("a member's own pages hold their own things; staff get no painted copy", async () => {
  const w = await world();
  const bell = (await open(w, "/notifications", w.viewer)).main;
  assert.match(bell, /You were mentioned by &lt;i&gt;alice&lt;\/i&gt;/);
  assert.doesNotMatch(bell, /href="\/signin"/);
  const saved = (await open(w, "/bookmarks", w.viewer)).main;
  assert.match(saved, /VISIBLETXT &lt;img/);
  assert.doesNotMatch(saved, /HIDDENTXT|BANNEDTXT/);
  const mine = (await open(w, "/mine", w.viewer)).main;
  assert.match(mine, /OWNTXT/);
  assert.doesNotMatch(mine, /VISIBLETXT/);
  for (const path of ["/notifications", "/bookmarks", "/tags", "/users"]) assert.doesNotMatch((await open(w, path, w.boss)).main, /data-first-screen/, path);
});

test("a page whose module is off, a private folder and an unknown tag get no painted screen", async () => {
  const w = await world();
  assert.equal((await call(w.env, "/api/admin/settings", { method: "PUT", session: w.boss, body: { key: "user-directory", value: false } })).status, 200);
  assert.doesNotMatch((await open(w, "/users")).main, /data-first-screen/);
  assert.doesNotMatch((await open(w, "/tag/nope")).main, /data-first-screen/);
  assert.doesNotMatch((await open(w, "/bookmarks?folder=3", w.viewer)).main, /data-first-screen/);
});

test("small pages are read once: the app gets the very answer the page was painted from", async () => {
  const w = await world();
  for (const path of ["/rules", "/tags", "/tag/art", "/leaderboard", "/users?order=posts", "/top", "/filter?q=by%3Aalice", "/about", "/privacy"]) {
    const { html } = await open(w, path);
    const island = JSON.parse(new RegExp(`id="${BOOT_ISLAND_ID}">(.*?)</script>`).exec(html)?.[1] ?? "{}") as Record<string, unknown>;
    const url = new URL(path, "https://x.test");
    const read = listPagePath(routeForPath(url.pathname, url.search), []);
    assert.ok(read && read in island, `${path} -> ${read}`);
  }
  assert.equal(listPagePath(routeForPath("/search", "?q=a+b&sort=new"), []), "/api/search/full?q=a+b&sort=new");
  assert.equal(listPagePath(routeForPath("/leaderboard"), ["discourse-gamification"]), "/api/leaderboard?period=all");
  assert.equal(readsNothingHere("/search"), true);
});

// The search module needs its own index database, so its page is painted from
// an answer here instead of through the whole Worker.
test("the full search page paints its box, and its results with the words marked", () => {
  const chrome = { t: (key: string) => EN[key] ?? key, guest: true, view: "latest" as const, translator: createTranslator("en", EN, EN), origin: "https://x.test" };
  const empty = renderFirstScreen("/search", {}, chrome);
  assert.match(empty, /full-search-form/);
  assert.ok(empty.includes(escaped(EN["search.fullHint"] ?? "?")));
  const found = renderFirstScreen("/api/search/full?q=fox", {
    terms: ["fox"], posts: [{ threadId: 7, excerpt: "a <b>fox</b>", author: "alice", createdAt: "2026-12-26T00:00:00Z" }],
  }, chrome);
  assert.match(found, /value="fox"/);
  assert.match(found, /href="\/posts\/7"/);
  assert.match(found, /&lt;b&gt;<mark class="search-hit">fox<\/mark>/);
  assert.doesNotMatch(empty + found, RAW_KEY);
});

test("the string DOM lets out only safe tags, attributes and links", () => {
  const doc = MARKUP_DOCUMENT as { createElement(tag: string): ReturnType<typeof newMarkupRoot> };
  const root = newMarkupRoot();
  const link = doc.createElement("a");
  link.setAttribute("href", "javascript:alert(1)");
  link.setAttribute("onclick", "x()");
  link.setAttribute("style", "x");
  link.textContent = `"<&`;
  const script = doc.createElement("script");
  script.textContent = "<b>";
  root.append(link, script, "<i>");
  assert.equal(root.innerMarkup(), "<a>&quot;&lt;&amp;</a>&lt;b&gt;&lt;i&gt;");
});

test("a page builder's language never leaks, even when it throws", () => {
  const german = createTranslator("de", { "nav.tags": "Schlagwörter" });
  assert.equal(withTranslator(german, () => t("nav.tags")), "Schlagwörter");
  assert.throws(() => withTranslator(german, () => { throw new Error("no"); }));
  assert.equal(t("nav.tags"), "nav.tags");
});
