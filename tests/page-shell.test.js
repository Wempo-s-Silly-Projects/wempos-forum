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

// The page on its way out, and the counts Australian visitors never get.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FEEDBACK_HIDDEN_COUNTRIES, stripFeedbackCounts, withoutFeedbackCounts } from "../api/core/feedback-counts.js";
import { forgetOwnerConfig } from "../api/core/owner-config.js";
import worker from "../worker.js";
import { ANN, NOW, forum } from "./helpers/forum.js";

const SHELL = '<!doctype html><html lang="en"><head><link rel="stylesheet" href="/emoji.css"></head><body></body></html>';
const appPage = { fetch: async () => new Response(SHELL, { headers: { "Content-Type": "text/html; charset=utf-8", ETag: '"x"', "Content-Length": String(SHELL.length) } }) };

async function openPage(env, path, headers = {}) {
  const reply = await worker.fetch(new Request("https://forum.test" + path, { headers }), env, { waitUntil() {} });
  const html = await reply.text();
  const meta = (name) => new RegExp(`<meta name="${name}" content="([^"]*)">`).exec(html)?.[1];
  return { status: reply.status, headers: reply.headers, html, meta };
}

async function pages(extra = {}) {
  const site = await forum();
  Object.assign(site.env, { ASSETS: appPage, CAPTCHA: "off" }, extra);
  return site;
}

test("a page carries the build, the forum's own words and what's switched on or off", async () => {
  const { env, setting, run, switchOn } = await pages({ VERSION: "6.0", COMMIT_SHA: "abc1234", LIVE_HUB: {} });
  run("INSERT INTO site_settings (key, value, updated_at) VALUES ('site_name', ?, 1)", 'Cats "& <Dogs>');
  setting("setting.global_notice", "hi");
  setting("setting.default_text_size", "largest");
  switchOn("top-lists");
  forgetOwnerConfig();
  const page = await openPage(env, "/");
  assert.equal(page.status, 200);
  assert.equal(page.meta("app-build"), "6.0@abc1234");
  assert.equal(page.meta("site-name"), "Cats &quot;&amp; &lt;Dogs&gt;");
  assert.equal(page.meta("site-tagline"), undefined, "nothing saved, nothing sent");
  assert.equal(page.meta("live-connection"), "1");
  assert.match(page.meta("source-url"), /\/tree\/abc1234$/);
  assert.match(page.meta("site-modules-on"), /\btop-lists\b/);
  assert.deepEqual(JSON.parse(page.meta("site-settings").replaceAll("&quot;", '"')), { global_notice: "hi", default_text_size: "largest" });
  assert.match(page.html, /^<!doctype html><html data-text-size="larger" lang="en">/);
  assert.match(page.html, /href="\/fonts\/twemoji\/twemoji\.css"/);
  assert.equal(page.headers.get("Cache-Control"), "no-store");
  assert.equal(page.headers.get("ETag"), null);
});

test("EMOJI_SET=system leaves the emoji stylesheet out", async () => {
  const { env } = await pages({ EMOJI_SET: "system" });
  assert.doesNotMatch((await openPage(env, "/")).html, /stylesheet/);
});

test("a page without a description of its own gets the forum's", async () => {
  const { env } = await pages();
  assert.match((await openPage(env, "/offline.html")).html, /<meta name="description" content="A friendly forum for the Polytoria community/);
});

test("an address that is no page is a 404, and so is a switched-off feature's page", async () => {
  const { env, switchOn } = await pages();
  for (const path of ["/", "/posts/1", "/.well-known/mcp-setup", "/offline.html", "/maintenance"]) assert.equal((await openPage(env, path)).status, 200, path);
  const lost = await openPage(env, "/nope");
  assert.equal(lost.status, 404);
  assert.match(lost.html, /<html/, "still the app, which says so nicely");
  for (const path of ["/.well-known/nope", "/locales/xx.json"]) {
    const miss = await openPage(env, path);
    assert.deepEqual([miss.status, miss.html, miss.headers.get("Cache-Control")], [404, "not found\n", "public, max-age=60"], path);
  }
  const off = await openPage(env, "/about");
  assert.equal(off.status, off.meta("site-modules-off")?.split(",").includes("about") ? 404 : 200);
  switchOn("about");
  assert.equal((await openPage(env, "/about")).status, 200);
});

test("while the forum is members only, a guest is sent to sign in and nothing is indexed", async () => {
  const { env, setting } = await pages();
  setting("setting.login_required", "true");
  setting("setting.global_notice", "members only news");
  const sent = await openPage(env, "/posts/1");
  assert.deepEqual([sent.status, sent.headers.get("Location"), sent.headers.get("X-Robots-Tag")], [302, "/signin", "noindex, nofollow"]);
  const door = await openPage(env, "/signin");
  assert.equal(door.status, 200);
  assert.equal(door.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.doesNotMatch(door.html, /members only news/);
  assert.equal((await openPage(env, "/nope")).status, 404);
});

test("on a members-only forum the sign-in page isn't told about what a guest can't have", async () => {
  const { env, setting, switchOn } = await pages({ LIVE_HUB: {} });
  for (const id of ["banner", "site-texts", "top-lists"]) switchOn(id);
  setting("setting.login_required", "true");
  forgetOwnerConfig();
  const door = await openPage(env, "/signin");
  assert.equal(door.meta("live-connection"), undefined);
  assert.equal(door.meta("site-modules-on"), "top-lists");
});

test("on a members-only forum the admin panel's own host still shows its door", async () => {
  const { env, setting } = await pages({ SITE_ORIGIN: "https://forum.test", ADMIN_ORIGIN: "https://admin.forum.test" });
  setting("setting.login_required", "true");
  forgetOwnerConfig();
  const at = (address) => worker.fetch(new Request(address), env, { waitUntil() {} });
  assert.equal((await at("https://admin.forum.test/admin")).status, 200);
  assert.equal((await at("https://forum.test/signin")).status, 200);
  assert.equal((await at("https://forum.test/posts/1")).status, 302);
});

test("feedback counts go; activity, switches, polls and the original stay", () => {
  const answer = {
    posts: [{ id: 1, likeCount: 3, dislikeCount: 1, viewCount: 40, replyCount: 2, viewerReaction: "like" }],
    reactions: { 1: [{ emoji: "👍", count: 2, mine: true }] }, scores: { 1: 4, 2: -1 },
    poll: { options: [{ label: "yes", count: 5 }] }, prefs: { likes: true }, stats: { posts: 9, likesReceived: 7 }, none: null,
  };
  const before = structuredClone(answer);
  assert.deepEqual(stripFeedbackCounts(answer), {
    posts: [{ id: 1, replyCount: 2, viewerReaction: "like" }],
    reactions: { 1: [{ emoji: "👍", mine: true }] },
    poll: { options: [{ label: "yes", count: 5 }] }, prefs: { likes: true }, stats: { posts: 9 }, none: null,
  });
  assert.deepEqual(answer, before);
});

test("only JSON for these countries is touched, and it loses its validators", async () => {
  const from = (country) => ({ cf: { country } });
  const reply = (body = '{"likeCount":2}', type = "application/json") => new Response(body, { status: 201, headers: { "Content-Type": type, ETag: '"x"' } });
  for (const country of FEEDBACK_HIDDEN_COUNTRIES) {
    const stripped = await withoutFeedbackCounts(from(country), reply());
    assert.deepEqual([stripped.status, stripped.headers.get("ETag"), await stripped.text()], [201, null, "{}"], country);
  }
  for (const country of ["US", "NZ", undefined]) assert.equal(await (await withoutFeedbackCounts(from(country), reply())).text(), '{"likeCount":2}');
  assert.equal(await (await withoutFeedbackCounts(from("AU"), reply("{nope"))).text(), "{nope");
  assert.equal(await (await withoutFeedbackCounts(from("AU"), reply('{"score":1}', "text/html"))).text(), '{"score":1}');
});

test("the feed and a post: no counts for Australia, even from the shared guest cache", async (t) => {
  const { env, run } = await forum();
  run("INSERT INTO posts (id, author_id, body, visibility, created_at, last_activity_at, board) VALUES (1, ?, 'liked', 'public', ?, ?, 'general')", ANN, NOW, NOW);
  const kept = new Map();
  globalThis.caches = { default: {
    match: async ({ url }) => (kept.has(url) ? new Response(kept.get(url), { headers: { "Content-Type": "application/json" } }) : undefined),
    put: async ({ url }, reply) => { kept.set(url, await reply.text()); },
  } };
  t.after(() => { delete globalThis.caches; });
  const read = async (path, country) => {
    const request = new Request("https://forum.test/api/" + path);
    Object.defineProperty(request, "cf", { value: { country } });
    const waiting = [];
    const text = await (await worker.fetch(request, env, { waitUntil: (work) => waiting.push(work) })).text();
    await Promise.all(waiting);
    return text;
  };
  for (const path of ["posts", "posts/1"]) {
    for (const country of ["AU", "US", "AU"]) {
      const text = await read(path, country);
      assert.match(text, /liked/);
      assert.equal(/likeCount|viewCount/.test(text), country === "US", `${path} from ${country}`);
    }
  }
});

test("a forum with ready pages says so, and has a search page without the module", async () => {
  const { env } = await pages();
  const open = async (more, path = "/search?q=cat") => openPage({ ...env, ...more }, path);
  const ready = { READY: {}, FILES_ACCOUNT_ID: "x", FILES_SCRIPT: "x", FILES_TOKEN: "x" };
  assert.deepEqual([(await open({})).status, (await open({})).meta("ready-pages")], [404, undefined]);
  assert.deepEqual([(await open(ready)).status, (await open(ready)).meta("ready-pages")], [200, "1"]);
  const off = await open({ ...ready, READY_PAGES: "off" });
  assert.deepEqual([off.status, off.meta("ready-pages")], [404, undefined]);
});

test("the search box works before the app is up, too", async () => {
  const box = '<form id="site-search" data-form="site-search" action="/" method="get">';
  assert.ok(readFileSync(new URL("../public/index.html", import.meta.url), "utf8").includes(box));
  const { env } = await pages({ READY: {}, FILES_ACCOUNT_ID: "x", FILES_SCRIPT: "x", FILES_TOKEN: "x" });
  env.ASSETS = { fetch: async () => new Response(SHELL.replace("<body>", `<body>${box}`), { headers: { "Content-Type": "text/html" } }) };
  assert.match((await openPage(env, "/")).html, /id="site-search" data-form="site-search" action="\/search"/);
  assert.match((await openPage({ ...env, READY: undefined }, "/")).html, /id="site-search" data-form="site-search" action="\/"/);
});
