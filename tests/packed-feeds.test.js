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

// Packed old threads in every list a visitor finds threads in: tags, the feeds
// and pages for robots, the sitemap, the /mcp tools and the small numbers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { forgetOwnerConfig } from "../api/core/owner-config.js";
import { readForum } from "../public/js/import-readers/pack-forum.js";
import { sendForum } from "../public/js/import-readers/upload-run.js";
import { answer, call, count, importWorld, row, seedPost, seedUser, session } from "./helpers/import.js";

const PEOPLE = ["ann", "ben", "cat", "dan"];
const START = 1_200_000_000;
const REQUEST = { source: "mybb", communityName: "old place", oldSiteUrl: "https://old.example.com", fileBytes: 1, consent: { ownerOfForum: true, membersTold: true } };
const MARKDOWN = { Accept: "text/markdown" };

/** Topics as { by, replies: [[author, answers which reply (0 = the topic), text], ...] }, all of them in "Chatter". */
async function* batchesOf(topics) {
  const batch = { places: [], members: [], missing: [], posts: [] };
  yield {
    ...batch, places: [{ sourceId: "1", name: "Chatter", kind: "forum" }],
    members: PEOPLE.map((name, index) => ({ sourceId: String(index), displayName: name, sourceUsername: name, joinedAt: START, isBot: false, anonymise: false })),
  };
  for (const [number, { by = "ann", body = `topic ${number}`, replies = [] }] of topics.entries()) {
    const id = (n) => String((number + 1) * 1000 + n);
    const post = (n, author, to, text) => ({
      sourceId: id(n), placeId: "1", authorId: String(PEOPLE.indexOf(author)), createdAt: START + number * 1000 + n, editedAt: null, images: [], reactions: [],
      topicId: id(0), replyToId: to === null ? null : id(to), sourceTopicId: String(number + 1), sourceTopicAliases: [], body: text, title: null,
    });
    yield { ...batch, posts: [post(0, by, null, body), ...replies.map(([author, to, text], index) => post(index + 1, author, to, text))] };
  }
}

async function world(topics) {
  const made = await importWorld();
  const { env, io, owner } = made;
  // Posts and members count apart, so without this the same number would be both.
  row(env, "DELETE FROM sqlite_sequence WHERE name = 'posts'");
  row(env, "INSERT INTO sqlite_sequence (name, seq) VALUES ('posts', 1000)");
  await sendForum(await readForum(batchesOf(topics)), REQUEST, io);
  const newcomer = seedUser(env, { username: "newcomer" });
  const first = Number(row(env, "SELECT first_post FROM packed_forums").first_post);
  const firstMember = Number(row(env, "SELECT first_member FROM packed_forums").first_member);
  const text = async (path, headers = {}) => (await call(env, path, { headers })).text();
  return {
    ...made, first, text, newcomer,
    memberId: (name) => firstMember + PEOPLE.indexOf(name),
    get: async (path, as = {}) => answer(await call(env, path, { as })),
    ban: async (id) => assert.equal((await call(env, `/api/admin/users/${id}/bans`, { method: "POST", as: owner, body: { reason: "spam from 2009" } })).status, 201),
    tool: async (name, args = {}) => {
      const body = { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } };
      const { result } = await answer(await call(env, "/mcp", { method: "POST", body, headers: { Accept: "application/json, text/event-stream" } }));
      return result.isError ? null : JSON.parse(result.content[0].text);
    },
  };
}

// ann opens topic 0; ben answers it, cat answers ben, dan answers the topic.
const FAMILY = [{ replies: [["ben", 0, "from ben"], ["cat", 1, "cat to ben"], ["dan", 0, "from dan"]] }, { by: "ben" }, { by: "dan" }];
const switchOn = (env, ...modules) => {
  for (const id of modules) row(env, "INSERT INTO instance_modules (id, enabled, updated_at) VALUES (?, 1, 1)", id);
  forgetOwnerConfig();
};
const setTo = (env, key, value) => {
  row(env, "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, 1)", `setting.${key}`, JSON.stringify(value));
  forgetOwnerConfig();
};
const oldMap = ({ env }) => `/sitemap.xml?old=${row(env, "SELECT id FROM packed_forums").id}-1`;
const linkedPosts = (text) => [...new Set([...text.matchAll(/\/posts\/(\d+)/g)].map(([, id]) => Number(id)))].sort((a, b) => a - b);

/** Which of the three topics of FAMILY each public list has. */
async function listed(made) {
  const { get, text, tool, first } = made;
  const topics = [first, first + 4, first + 5];
  const has = (ids) => topics.map((id) => ids.includes(id));
  return {
    tag: has((await get("/api/tags/chatter/posts")).threads.map(({ id }) => id)),
    sitemap: has(linkedPosts(await text(oldMap(made)))),
    rss: has(linkedPosts(await text("/feed.xml"))),
    boardRss: has(linkedPosts(await text("/c/general/feed.xml"))),
    home: has(linkedPosts(await text("/", MARKDOWN))),
    board: has(linkedPosts(await text("/c/general", MARKDOWN))),
    recent: has((await tool("recent_posts")).map(({ id }) => id)),
    boardTool: has((await tool("list_board", { board: "general" })).map(({ id }) => id)),
  };
}
const everywhere = (lists, wanted) => { for (const [name, found] of Object.entries(lists)) assert.deepEqual(found, wanted, name); };

test("every public list has the packed threads", async () => {
  everywhere(await listed(await world(FAMILY)), [true, true, true]);
});

test("a banned member's packed threads are in none of them", async () => {
  const made = await world(FAMILY);
  await made.ban(made.memberId("ben"));
  everywhere(await listed(made), [true, false, true]);
});

test("an erased member's packed threads are in none of them", async () => {
  const made = await world(FAMILY);
  row(made.env, "INSERT INTO packed_erased (member_id) VALUES (?)", made.memberId("ben"));
  everywhere(await listed(made), [true, false, true]);
});

test("a removed thread is in none of them, and one that woke up is there once", async () => {
  const made = await world(FAMILY);
  const { env, first } = made;
  const as = await session(env, made.newcomer);
  for (const id of [first, first + 4]) assert.ok((await call(env, `/api/posts/${id}/bookmark`, { method: "PUT", as, body: {} })).ok);
  row(env, "DELETE FROM posts WHERE id = ?", first + 4);
  const lists = await listed(made);
  // Awake, it is in the ordinary sitemap instead.
  assert.deepEqual(lists.sitemap, [false, false, true]);
  assert.ok(linkedPosts(await made.text("/sitemap.xml")).includes(first));
  everywhere({ ...lists, sitemap: [true, false, true] }, [true, false, true]);
  const { threads } = await made.get("/api/tags/chatter/posts");
  assert.deepEqual(threads.map(({ id, replyCount }) => [id, replyCount]), [[first + 5, 0], [first, 3]]);
});

test("a block takes them out of the tag page, for that member only", async () => {
  const { env, get, first, memberId, newcomer } = await world(FAMILY);
  const as = await session(env, newcomer);
  assert.ok((await call(env, `/api/users/${memberId("dan")}/block`, { method: "POST", as, body: {} })).ok);
  const counts = async (who) => (await get("/api/tags/chatter/posts", who)).threads.map(({ id, replyCount }) => [id, replyCount]);
  assert.deepEqual(await counts(as), [[first + 4, 0], [first, 2]]);
  assert.deepEqual(await counts(), [[first + 5, 0], [first + 4, 0], [first, 3]]);
});

test("a forum that needs a sign-in shows guests none of it", async () => {
  const made = await world(FAMILY);
  const { env, text, first } = made;
  setTo(env, "login_required", true);
  for (const [path, headers] of [["/api/tags/chatter/posts"], [oldMap(made)], ["/sitemap.xml?old=all"], ["/feed.xml"], ["/", MARKDOWN], [`/posts/${first}`, MARKDOWN], [`/posts/${first}`, { Accept: "text/html" }]]) {
    const shown = await text(path, headers);
    assert.ok(!shown.includes("topic 0") && !shown.includes("/posts/"), `${path}: ${shown.slice(0, 200)}`);
  }
  assert.equal((await call(env, "/mcp", { method: "POST", body: {} })).status, 403);
});

test("the pages of a tag have new and packed threads in one order", async () => {
  const { env, get, newcomer } = await world(Array.from({ length: 45 }, (_, n) => ({ replies: n % 2 ? [["ben", 0, "hi"]] : [] })));
  const fresh = seedPost(env, { authorId: newcomer, body: "brand new" });
  row(env, "INSERT INTO thread_tags (post_id, tag_id) SELECT ?, id FROM forum_tags WHERE slug = 'chatter'", fresh);
  const seen = [];
  for (let before = ""; before !== null;) {
    const page = await get(`/api/tags/chatter/posts${before && `?before=${before}`}`);
    seen.push(...page.threads);
    before = page.nextBefore;
  }
  assert.deepEqual(seen.map(({ excerpt }) => excerpt), ["brand new", ...Array.from({ length: 45 }, (_, n) => `topic ${44 - n}`)]);
  assert.deepEqual(seen.slice(0, 3).map(({ authorName, replyCount }) => [authorName, replyCount]), [["newcomer", 0], ["ann", 0], ["ann", 1]]);
  assert.equal(seen[1].lastActivityAt, new Date((START + 44_000) * 1000).toISOString());
});

test("a packed thread says which tags it has", async () => {
  const { get, first } = await world(FAMILY);
  assert.deepEqual((await get(`/api/posts/${first}/tags`)).tags.map(({ slug }) => slug), ["chatter"]);
  assert.deepEqual((await get(`/api/posts/${first + 1}/tags`)).tags, []);
});

test("the old threads' sitemap comes in files, and robots.txt says where", async () => {
  const { env, text, first } = await world(Array.from({ length: 2300 }, () => ({})));
  assert.match(await text("/robots.txt"), /^Sitemap: \S+\/sitemap\.xml\nSitemap: \S+\/sitemap\.xml\?old=all$/m);
  const index = await text("/sitemap.xml?old=all");
  assert.match(index, /<sitemapindex/);
  const files = [...index.matchAll(/<loc>https:\/\/[^/]+([^<]+)<\/loc>/g)].map(([, path]) => path);
  assert.equal(files.length, 2);
  const [one, two] = await Promise.all(files.map((path) => text(path)));
  assert.deepEqual([linkedPosts(one).length, linkedPosts(two).length], [2000, 300]);
  assert.deepEqual([...linkedPosts(one), ...linkedPosts(two)], Array.from({ length: 2300 }, (_, n) => first + n));
  for (const odd of ["0-1", "1-0", "1-3", "1-01", "x", "9-1"]) assert.equal((await call(env, `/sitemap.xml?old=${odd}`)).status, 404, odd);
});

test("a packed thread as markdown, for /mcp and in the page's head", async () => {
  const { env, text, tool, first, ban, memberId } = await world(FAMILY);
  const page = await text(`/posts/${first}`, MARKDOWN);
  assert.match(page, /^# topic 0\n\n- Author: \[ann\]/);
  assert.match(page, /## Replies \(3\)[\s\S]*from ben[\s\S]*#### ↳ cat[\s\S]*cat to ben[\s\S]*from dan/);
  assert.match(await text(`/posts/${first + 1}`, MARKDOWN), /In reply to: \S+\/posts\/\d+\n[\s\S]*## Replies \(1\)[\s\S]*cat to ben/);
  const post = await tool("get_post", { id: first });
  assert.deepEqual([post.body, post.author, post.replies.map(({ body, parent_id: parent }) => [body, parent - first])],
    ["topic 0", "ann", [["from ben", 0], ["cat to ben", 1], ["from dan", 0]]]);
  assert.match(await text("/c/general", MARKDOWN), /topic 0\]\S+ — by \[ann\].* · 3 replies/);
  const html = await text(`/posts/${first}`, { Accept: "text/html" });
  assert.match(html, /<title>topic 0 — /);
  assert.match(html, /"userInteractionCount":3/);
  await ban(memberId("ben"));
  assert.deepEqual((await tool("get_post", { id: first })).replies.map(({ body }) => body), ["from dan"]);
  for (const id of [first + 1, first + 2, first + 4]) {
    assert.equal(await tool("get_post", { id }), null, `post ${id}`);
    assert.equal((await call(env, `/posts/${id}`, { headers: MARKDOWN })).status, 404, `post ${id}`);
    assert.match(await text(`/posts/${id}`, { Accept: "text/html" }), /content="noindex"/);
  }
});

test("a long thread that is partly awake loses and doubles nothing", async () => {
  const { env, tool, first, newcomer, text } = await world([{ replies: Array.from({ length: 80 }, (_, n) => (n % 4 === 1 ? ["cat", n, `under ${n}`] : ["ben", 0, `reply ${n}`])) }]);
  const before = await tool("get_post", { id: first });
  assert.equal(before.replies.length, 80);
  const as = await session(env, newcomer);
  assert.ok((await call(env, `/api/posts/${before.replies[0].id}/bookmark`, { method: "PUT", as, body: {} })).ok);
  assert.ok(count(env, "SELECT COUNT(*) AS n FROM posts") < 10);
  assert.deepEqual((await tool("get_post", { id: first })).replies, before.replies);
  assert.match(await text(`/posts/${first}`, { Accept: "text/html" }), /"userInteractionCount":80/);
});

test("a list says when a packed text is only its start", async () => {
  const { tool, first } = await world([{ body: "many words ".repeat(90).trim() }, {}]);
  const [short, long] = await tool("recent_posts");
  assert.deepEqual([short.truncated, long.truncated], [undefined, true]);
  assert.equal((await tool("get_post", { id: first })).body.length, 989);
});

test("the numbers on the about page and the posts to read next know them too", async () => {
  const { env, get, first, newcomer } = await world(FAMILY);
  const about = async () => (({ topics, replies }) => [topics, replies])((await get("/api/about")).stats);
  switchOn(env, "about", "suggested-topics");
  assert.deepEqual(await about(), [3, 3]);
  const as = await session(env, newcomer);
  assert.ok((await call(env, `/api/posts/${first}/bookmark`, { method: "PUT", as, body: {} })).ok);
  assert.deepEqual(await about(), [3, 3]);
  const next = async () => (await get(`/api/posts/${first + 4}/suggested`)).posts.map(({ id, author }) => [id, author]);
  assert.deepEqual(await next(), [], "too old for the usual 180 days");
  setTo(env, "suggested_topics_max_days_old", 0);
  assert.deepEqual(await next(), [[first + 5, "dan"], [first, "ann"]]);
});

test("a forum without packed imports asks nothing extra", async () => {
  const made = await importWorld();
  const { env } = made;
  const id = seedPost(env, { authorId: seedUser(env, { username: "newcomer" }), body: "hello" });
  row(env, "INSERT INTO forum_tags (slug, label, created_by, created_at) SELECT 'chatter', 'Chatter', id, 1 FROM users LIMIT 1");
  switchOn(env, "about", "suggested-topics");
  const asked = [];
  const { prepare } = env.FORUM_DB;
  env.FORUM_DB.prepare = function (sql) { asked.push(sql); return prepare.call(this, sql); };
  for (const [path, headers] of [["/feed.xml"], ["/sitemap.xml"], ["/robots.txt"], ["/", MARKDOWN], [`/posts/${id}`, MARKDOWN], [`/posts/${id}`, { Accept: "text/html" }], ["/api/about"],
    ["/api/tags/chatter/posts"], [`/api/posts/${id}/tags`], [`/api/posts/${id}/suggested`]]) assert.equal((await call(env, path, { headers })).status, 200, path);
  assert.ok(asked.length > 10);
  // Whether there are any is asked once and then remembered.
  assert.deepEqual(asked.filter((sql) => sql.includes("packed_")).map((sql) => sql.match(/packed_\w+/)[0]), ["packed_forums"]);
  assert.equal((await call(env, "/sitemap.xml?old=all")).status, 404);
});
