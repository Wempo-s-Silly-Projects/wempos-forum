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

// What the forum publishes for readers that aren't people: feeds, the sitemap,
// robots.txt, llms.txt, pages as markdown, the API's documents and what goes
// in the head of a page. Nothing hidden may be in any of them.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import worker from "../worker.js";
import { sha256Hex } from "../api/core/crypto.js";
import { contractProblems } from "./helpers/contract.js";
import { ANN, BANNED, BOB, forum } from "./helpers/forum.js";

const ORIGIN = "https://forum.test";
const PAGE = "<!doctype html><html lang=\"en\"><head><title>x</title></head><body><main id=\"app\"></main></body></html>";
const SECRETS = ["hiddenwords", "bannedwords", "spoilerwords"];

let f;
beforeEach(async () => {
  f = await forum();
  f.env.ASSETS = { fetch: async () => new Response(PAGE, { headers: { "Content-Type": "text/html" } }) };
  f.post(100, ANN, { body: "First <b>words</b> & more\nthen ||spoilerwords|| here" });
  f.post(101, BOB, { parent: 100, body: "a visible reply" });
  f.post(102, ANN, { visibility: "hidden", body: "hiddenwords" });
  f.post(103, BANNED, { body: "bannedwords" });
  f.post(104, BANNED, { parent: 100, body: "bannedwords too" });
  f.post(105, BOB, { board: "help", body: "help me ]]> </script><script>alert(1)</script>" });
});

async function visit(path, headers = {}, method = "GET") {
  const tasks = [];
  const reply = await worker.fetch(new Request(ORIGIN + path, { method, headers: { "User-Agent": "Mozilla/5.0 Firefox/140.0", ...headers } }),
    f.env, { waitUntil: (task) => tasks.push(task) });
  const text = await reply.text();
  await Promise.all(tasks);
  return { status: reply.status, headers: reply.headers, text };
}

const markdown = (path) => visit(path, { Accept: "text/markdown" });
const page = (path) => visit(path, { Accept: "text/html" });

test("nothing hidden, by a banned member or behind a spoiler is in any document", async () => {
  const shown = await Promise.all(["/feed.xml", "/c/general/feed.xml", "/sitemap.xml", "/llms.txt"].map((path) => visit(path)));
  const pages = await Promise.all(["/", "/c/general", "/posts/100", "/posts/102", "/posts/103"].flatMap((path) => [markdown(path), page(path)]));
  for (const { text } of [...shown, ...pages]) for (const secret of SECRETS) assert.ok(!text.includes(secret), secret);
  for (const { text } of shown) assert.ok(!text.includes("/posts/102") && !text.includes("/posts/103"));
});

test("feeds: the newest posts of the forum or one board, escaped", async () => {
  const all = await visit("/feed.xml");
  assert.match(all.headers.get("Content-Type"), /^application\/rss\+xml/);
  assert.match(all.text, /<title>First &lt;b&gt;words/);
  assert.ok(!all.text.includes("<script>"));
  assert.equal(all.text.split("<item>").length - 1, 2, "posts, not replies");
  const help = await visit("/c/help/feed.xml");
  assert.ok(help.text.includes("/posts/105") && !help.text.includes("/posts/100"));
  assert.equal((await visit("/c/nope/feed.xml")).status, 404);
});

test("a document that didn't change is a 304, and HEAD has no body", async () => {
  for (const path of ["/robots.txt", "/feed.xml", "/openapi.json"]) {
    const { headers } = await visit(path);
    assert.equal((await visit(path, { "If-None-Match": headers.get("ETag") })).status, 304, path);
    const head = await visit(path, {}, "HEAD");
    assert.deepEqual([head.status, head.text], [200, ""], path);
  }
});

test("the sitemap has the boards and posts, robots.txt points to it", async () => {
  const { text } = await visit("/sitemap.xml");
  for (const path of ["/", "/c/help", "/posts/100", "/posts/105"]) assert.ok(text.includes(`<loc>${ORIGIN}${path}</loc>`), path);
  assert.match((await visit("/robots.txt")).text, new RegExp(`^Sitemap: ${ORIGIN}/sitemap.xml$`, "m"));
});

test("pages as markdown for who asks for it, with the same address", async () => {
  const post = await markdown("/posts/100");
  assert.match(post.headers.get("Content-Type"), /^text\/markdown/);
  assert.match(post.headers.get("Vary"), /Accept/);
  assert.match(post.text, /## Replies \(1\)[\s\S]*a visible reply/);
  for (const path of ["/posts/102", "/posts/103", "/posts/9999"]) assert.equal((await markdown(path)).status, 404, path);
  assert.match((await page("/posts/100")).headers.get("Content-Type"), /^text\/html/);
});

test("the API's documents are valid JSON and describe what is there", async () => {
  const [api, catalog, mcp, agent, skills] = (await Promise.all(["/openapi.json", "/.well-known/api-catalog", "/.well-known/mcp/server-card.json",
    "/.well-known/agent-card.json", "/.well-known/agent-skills/index.json"].map((path) => visit(path)))).map(({ text }) => JSON.parse(text));
  assert.equal(api.openapi, "3.1.0");
  assert.ok(catalog.linkset.length);
  assert.ok(JSON.stringify(mcp).includes(`${ORIGIN}/mcp`));
  assert.ok(agent.skills.length);
  const [skill] = skills.skills;
  assert.equal(skill.digest, `sha256:${await sha256Hex((await visit(skill.url)).text)}`);
  for (const [path, methods] of Object.entries(api.paths)) {
    if (path.includes("{") || !methods.get?.parameters?.every(({ required }) => !required)) continue;
    const { status, headers, text } = await visit(path);
    const type = headers.get("Content-Type") ?? "";
    assert.deepEqual(contractProblems({ method: "GET", path, status, type, body: type.includes("json") ? JSON.parse(text) : text, isGuest: true }), [], path);
  }
});

test("a post's page says what it is, a hidden one looks like any other page", async () => {
  const { text } = await page("/posts/100");
  assert.match(text, /<title>First &lt;b&gt;words&lt;\/b&gt; &amp; more — /);
  assert.ok(text.includes(`<link rel="canonical" href="${ORIGIN}/posts/100">`));
  assert.ok(text.includes("DiscussionForumPosting"));
  for (const path of ["/posts/102", "/posts/103"]) {
    const hidden = (await page(path)).text;
    assert.ok(hidden.includes("content=\"noindex\"") && !hidden.includes("DiscussionForumPosting"), path);
  }
});

test("a member's words can't end the script or the tag they are in", async () => {
  const { text } = await page("/posts/105");
  assert.ok(!text.includes("<script>alert"));
  for (const [, data] of text.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) assert.doesNotThrow(() => JSON.parse(data));
});

test("a forum that needs a sign-in publishes none of its posts", async () => {
  f.setting("setting.login_required", true);
  for (const path of ["/feed.xml", "/c/general/feed.xml", "/sitemap.xml"]) assert.ok(!(await visit(path)).text.includes("/posts/100"), path);
  assert.ok(!(await markdown("/posts/100")).text.includes("visible reply"));
  assert.ok(!(await page("/posts/100")).text.includes("First"));
});
