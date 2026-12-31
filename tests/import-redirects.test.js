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

// Import redirects (api/import/old-links.js): old forum links worked out by
// rule from import_posts / import_topics, no row per old address. Staff
// permalinks still win, hidden posts and unknown ids stay a plain 404.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseOldPath } from "../public/js/shared/old-paths.js";
import { call, makeEnv, seedPost, seedUser, session } from "./helpers/import.js";

const SHELL = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const assets = () => ({ fetch: async () => new Response(SHELL, { headers: { "Content-Type": "text/html; charset=utf-8" } }) });

const parsed = (path, source) => {
  const url = new URL(path, "https://old.example");
  return parseOldPath(url.pathname, url.search).filter((hit) => hit.source === source).map((hit) => hit.kind + ":" + hit.id);
};

test("every source's old path shapes parse to a topic or post id", () => {
  const cases = [
    ["phpbb", "/viewtopic.php?t=12", "topic:12"],
    ["phpbb", "/viewtopic.php?f=3&t=12", "topic:12"],
    ["phpbb", "/viewtopic.php?t=12&start=50", "topic:12"],
    ["phpbb", "/viewtopic.php?p=99", "post:99"],
    ["phpbb", "/viewtopic.php?f=3&t=12&p=99", "post:99"],
    ["phpbb", "/forum/viewtopic.php?t=012", "topic:12"],
    ["xenforo", "/threads/my-slug.12/", "topic:12"],
    ["xenforo", "/threads/12/", "topic:12"],
    ["xenforo", "/threads/my-slug.12/page-3", "topic:12"],
    ["xenforo", "/threads/my-slug.12/post-99", "post:99"],
    ["xenforo", "/posts/99/", "post:99"],
    ["xenforo", "/community/index.php?threads/my-slug.12/", "topic:12"],
    ["xenforo", "/community/?threads/my-slug.12/", "topic:12"],
    ["mybb", "/showthread.php?tid=12", "topic:12"],
    ["mybb", "/showthread.php?tid=12&pid=99", "post:99"],
    ["mybb", "/thread-12.html", "topic:12"],
    ["mybb", "/thread-12-page-2.html", "topic:12"],
    ["mybb", "/thread-12-post-99.html", "post:99"],
    ["mybb", "/post-99.html", "post:99"],
    ["flarum", "/d/12-slug", "topic:12"],
    ["flarum", "/d/12/3", "topic:12"],
    ["flarum", "/d/12-slug/3", "topic:12"],
    ["discourse", "/t/slug/12/3", "topic:12"],
    ["discourse", "/t/slug/12", "topic:12"],
    ["discourse", "/t/12", "topic:12"],
    ["nodebb", "/topic/12/slug", "topic:12"],
    ["nodebb", "/topic/12/slug/5", "topic:12"],
    ["nodebb", "/topic/12", "topic:12"],
    ["nodebb", "/post/99", "post:99"],
    ["phpbb", "/viewtopic.php?f=3&amp;t=12", "topic:12"],
    ["phpbb", "/some-old-title-t12.html", "topic:12"],
    ["phpbb", "/a-board-f3/some-old-title-t12-15.html", "topic:12"],
    ["phpbb", "/topic12.html", "topic:12"],
    ["phpbb", "/post99.html", "post:99"],
    ["xenforo", "/threads/my-slug.12/latest", "topic:12"],
    ["xenforo", "/threads/my-slug.12/unread", "topic:12"],
    ["xenforo", "/community/goto/post?id=99", "post:99"],
    ["xenforo", "/index.php?goto/post&id=99", "post:99"],
    ["mybb", "/thread-12-lastpost.html", "topic:12"],
    ["mybb", "/thread-12-newpost.html", "topic:12"],
    ["mybb", "/printthread.php?tid=12", "topic:12"],
    ["mybb", "/forum/archive/index.php/thread-12.html", "topic:12"],
    ["mybb", "/forum/archive/index.php/thread-12-2.html", "topic:12"],
    ["mybb", "/our/old/forum/archive/index.php/thread-12-2.html", "topic:12"],
    ["mybb", "/archive/index.php?thread-12.html", "topic:12"],
    ["mybb", "/archive/index.php?thread-12-2.html", "topic:12"],
    ["mybb", "/showthread.php?tid=12&amp;pid=99", "post:99"],
    ["flarum", "/d/12-slug/reply", "topic:12"],
    ["discourse", "/t/12/3", "topic:12"],
    ["discourse", "/forum/t/12/3", "topic:12"],
    ["discourse", "/t/2024-news/12/3", "topic:12"],
    ["discourse", "/t/-/12", "topic:12"],
    ["discourse", "/t/slug/12/last", "topic:12"],
    ["discourse", "/t/slug/12.rss", "topic:12"],
    ["discourse", "/t/12.json", "topic:12"],
    ["discourse", "/p/99", "post:99"],
    ["discourse", "/p/99/4", "post:99"],
    ["phpbb", "/some-old-title-t12-s30.html", "topic:12"],
    ["xenforo", "/brews/my-slug.12/", "topic:12"],
    ["xenforo", "/posts/99/permalink", "post:99"],
    ["flarum", "/blog/12-slug", "topic:12"],
    ["discourse", "/n/slug/12/3", "topic:12"],
    ["mybb", "/Thread-some-title?pid=99", "post:99"],
    ["mybb", "/topic/board/some_title/?pid=99", "post:99"],
    ["xenforo", "/brews/12/", "topic:12"],
    ["xenforo", "/brews/my-slug.12/post-99", "post:99"],
    ["xenforo", "/community/threads/my-slug.12/preview", "topic:12"],
    ["discourse", "/posts/by_number/12/3", "topic:12"],
    ["burningboard", "/board/print.php?threadid=12&page=1", "topic:12"],
    ["smf", "/smf/index.php/topic,12.0/all.html", "topic:12"],
    ["smf", "/smf/index.php/topic,12.msg99/topicseen.html", "post:99"],
    ["smf", "/smf/index.php/topic,12.15/prev_next,next.html", "topic:12"],
    ["smf", "/smf/index.php/action,printpage/topic,12.0.html", "topic:12"],
    ["bbpress", "/?reply=99", "post:99"],
  ];
  for (const [source, path, want] of cases) assert.deepEqual(parsed(path, source).slice(0, 1), [want], source + " " + path);
});

test("other XenForo pages and Discourse's external ids aren't taken for a topic", () => {
  for (const path of ["/members/sam.12/", "/forums/general.12/", "/media/cat.12/", "/tags/12/", "/pages/12/"]) assert.deepEqual(parsed(path, "xenforo"), [], path);
  assert.deepEqual(parsed("/t/external_id/12", "discourse"), []);
});

test("an address that only looks like a renamed XenForo thread is tried last", () => {
  for (const [path, first] of [["/topic/12/", "nodebb"], ["/t/12/", "discourse"], ["/p/99/", "discourse"]]) {
    const url = new URL(path, "https://old.example");
    assert.equal(parseOldPath(url.pathname, url.search)[0]?.source, first, path);
  }
});

test("paths that aren't old forum links parse to nothing", () => {
  for (const path of ["/viewtopic.php", "/viewtopic.php?t=abc", "/threads/", "/thread-x.html", "/d/slug", "/about", "/t/", "/%E0%A4%A"]) {
    const url = new URL(path, "https://old.example");
    assert.deepEqual(parseOldPath(url.pathname, url.search), [], path);
  }
});

let counter = 0;

async function seed(source, status = "done") {
  const env = makeEnv({ CAPTCHA: "off", ASSETS: assets() });
  counter += 1;
  const ownerId = seedUser(env, { username: "rd" + counter, role: "admin" });
  const topic = seedPost(env, { authorId: ownerId, body: "topic" });
  const reply = seedPost(env, { authorId: ownerId, body: "reply", parentId: topic });
  const hiddenTopic = seedPost(env, { authorId: ownerId, body: "hidden", visibility: "hidden" });
  const db = env.FORUM_DB.database;
  const job = Number(db.prepare(
    "INSERT INTO import_jobs (source, status, created_at, updated_at) VALUES (?, ?, 0, 0) RETURNING id",
  ).get(source, status)?.id);
  const map = db.prepare("INSERT INTO import_posts (job_id, source_id, post_id, root_post_id) VALUES (?, ?, ?, ?)");
  map.run(job, "98", topic, topic);
  map.run(job, "99", reply, topic);
  map.run(job, "200", hiddenTopic, hiddenTopic);
  const topics = db.prepare("INSERT INTO import_topics (job_id, source_topic_id, root_post_id) VALUES (?, ?, ?)");
  topics.run(job, "12", topic);
  topics.run(job, "20", hiddenTopic);
  return { env, topic, reply, hiddenTopic, ownerId };
}

const locationOf = async (env, path, init = {}) => {
  const res = await call(env, path, init);
  return res.status === 301 ? res.headers.get("Location") : res.status;
};

test("phpBB topic and post links 301 to the topic and the reply anchor", async () => {
  const { env, topic, reply } = await seed("phpbb");
  assert.equal(await locationOf(env, "/viewtopic.php?f=3&t=12"), "/posts/" + topic);
  assert.equal(await locationOf(env, "/forum/viewtopic.php?t=12&start=25"), "/posts/" + topic);
  assert.equal(await locationOf(env, "/viewtopic.php?p=98"), "/posts/" + topic);
  assert.equal(await locationOf(env, "/viewtopic.php?p=99"), "/posts/" + topic + "#reply-" + reply);
  const res = await call(env, "/viewtopic.php?t=12");
  assert.equal(res.headers.get("Cache-Control"), "no-store");
});

test("each reader's source redirects its own shapes", async () => {
  const shapes = [
    ["xenforo", "/threads/hello.12/", "topic"],
    ["xenforo", "/threads/hello.12/post-99", "reply"],
    ["discourse", "/t/hello/12/4", "topic"],
    ["nodebb", "/topic/12/hello", "topic"],
    ["nodebb", "/post/99", "reply"],
  ];
  for (const [source, path, want] of shapes) {
    const { env, topic, reply } = await seed(source);
    assert.equal(await locationOf(env, path), want === "topic" ? "/posts/" + topic : "/posts/" + topic + "#reply-" + reply, source + " " + path);
  }
});

test("XenForo's /posts/99/ is an old link only when an import knows it; ours never end in a slash", async () => {
  const { env, topic, reply } = await seed("xenforo");
  assert.equal(await locationOf(env, "/posts/99/"), "/posts/" + topic + "#reply-" + reply);
  assert.notEqual((await call(env, "/posts/" + topic)).status, 301);
  assert.notEqual((await call(env, "/posts/99")).status, 301);
  assert.notEqual((await call(env, "/posts/12345/")).status, 301);
  const other = await seed("phpbb");
  assert.notEqual((await call(other.env, "/posts/99/")).status, 301);
});

test("a topic's other names redirect: moved stubs and addresses the old forum passed on", async () => {
  const xf = await seed("xenforo");
  xf.env.FORUM_DB.database.prepare("INSERT INTO import_topics (job_id, source_topic_id, root_post_id) SELECT job_id, '17', root_post_id FROM import_topics WHERE source_topic_id = '12'").run();
  assert.equal(await locationOf(xf.env, "/threads/moved.17/"), "/posts/" + xf.topic);
  const dc = await seed("discourse");
  const add = dc.env.FORUM_DB.database.prepare("INSERT INTO import_topics (job_id, source_topic_id, root_post_id) SELECT job_id, ?, root_post_id FROM import_topics WHERE source_topic_id = '12'");
  add.run("path:archive/topic/900");
  add.run("path:viewtopic.php?p=7");
  assert.equal(await locationOf(dc.env, "/archive/topic/900"), "/posts/" + dc.topic);
  assert.equal(await locationOf(dc.env, "/forum/archive/topic/900/?x=1"), "/posts/" + dc.topic);
  assert.equal(await locationOf(dc.env, "/viewtopic.php?p=7"), "/posts/" + dc.topic);
  assert.equal(await locationOf(dc.env, "/viewtopic.php?p=8"), 404);
  assert.equal(await locationOf(xf.env, "/archive/topic/900"), 404, "another forum's names");
});

test("unknown ids, other sources, unfinished jobs and hidden posts stay a normal 404", async () => {
  const { env } = await seed("phpbb");
  assert.equal(await locationOf(env, "/viewtopic.php?t=13"), 404);
  assert.equal(await locationOf(env, "/viewtopic.php?p=1000"), 404);
  assert.equal(await locationOf(env, "/thread-12.html"), 404, "a MyBB shape on a phpBB import");
  assert.equal(await locationOf(env, "/viewtopic.php?t=20"), 404, "hidden topic");
  assert.equal(await locationOf(env, "/viewtopic.php?p=200"), 404, "hidden post");
  const running = await seed("phpbb", "importing");
  assert.equal(await locationOf(running.env, "/viewtopic.php?t=12"), 404);
  const none = makeEnv({ CAPTCHA: "off", ASSETS: assets() });
  assert.equal(await locationOf(none, "/viewtopic.php?t=12"), 404);
});

test("staff permalinks are checked first and keep working unchanged", async () => {
  const { env, ownerId, topic } = await seed("discourse");
  const owner = await session(env, ownerId);
  assert.equal((await call(env, "/api/admin/settings", { method: "PUT", as: owner, body: { key: "permalinks", value: true } })).status, 200);
  const made = await call(env, "/api/admin/permalinks", { method: "POST", as: owner, body: { from: "/t/hello/12", path: "/about" } });
  assert.equal(made.status, 201);
  assert.equal(await locationOf(env, "/t/hello/12?x=1"), "/about?x=1");
  assert.equal(await locationOf(env, "/t/other/12"), "/posts/" + topic);
});

test("guests on a login-required forum are never redirected", async () => {
  const { env, ownerId } = await seed("phpbb");
  const owner = await session(env, ownerId);
  assert.equal((await call(env, "/api/admin/settings", { method: "PUT", as: owner, body: { key: "login_required", value: true } })).status, 200);
  assert.notEqual((await call(env, "/viewtopic.php?t=12")).status, 301);
});

test("MyBB Google SEO links open the topic, or the post they name", async () => {
  const { env, topic, reply } = await seed("mybb");
  env.FORUM_DB.database.prepare("INSERT INTO import_topics (job_id, source_topic_id, root_post_id) SELECT id, 'path:Thread-Caf\u00e9-times', ? FROM import_jobs").run(topic);
  assert.equal(await locationOf(env, "/Thread-Caf%C3%A9-times"), "/posts/" + topic);
  assert.equal(await locationOf(env, "/forum/Thread-Caf%C3%A9-times?page=2"), "/posts/" + topic);
  assert.equal(await locationOf(env, "/Thread-Caf%C3%A9-times?pid=99"), "/posts/" + topic + "#reply-" + reply);
  assert.equal(await locationOf(env, "/Thread-Someone-else"), 404);
});

test("a renamed XenForo route without a slash or in the query, and Discourse's plain text", () => {
  const ids = (path, search = "") => parseOldPath(path, search).map((hit) => `${hit.source}:${hit.kind}:${hit.id}`);
  assert.ok(ids("/community/topics/36").includes("xenforo:topic:36"));
  assert.ok(ids("/community/index.php", "?topics/108/").includes("xenforo:topic:108"));
  assert.deepEqual(ids("/index.php", "?members/someone.12/"), [], "a profile is no topic");
  assert.equal(ids("/raw/104/5")[0], "discourse:topic:104");
  assert.equal(ids("/raw/31378")[0], "discourse:topic:31378");
});

test("an address longer than any old forum wrote isn't read", () => {
  for (const [path, search] of [["/t/1", ""], ["/", "?t/1"]]) {
    assert.equal(parseOldPath(path, search)[0]?.id, "1", path + search);
    assert.deepEqual(parseOldPath(path + (search ? "" : "-".repeat(15_000)), search && search + "-".repeat(15_000)), [], path + search);
  }
});

test("an old link to a post nobody may see takes no more work than one that leads nowhere", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const { env, topic } = await seed("discourse");
  const prepare = env.FORUM_DB.prepare.bind(env.FORUM_DB);
  let asked = 0;
  env.FORUM_DB.prepare = (sql) => { asked += 1; return prepare(sql); };
  const work = async (path) => {
    await locationOf(env, path); // fills the short caches
    asked = 0;
    return { to: await locationOf(env, path), asked };
  };
  assert.equal((await work("/t/other/12")).to, "/posts/" + topic);
  env.FORUM_DB.database.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(topic);
  const hidden = await work("/t/other/12");
  assert.equal(hidden.to, 404);
  assert.deepEqual(hidden, await work("/t/other/7777"));
});
