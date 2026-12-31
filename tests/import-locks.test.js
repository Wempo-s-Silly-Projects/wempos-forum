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

// A topic that was closed on the old forum arrives closed. Each program's own
// rule was read in its source on 2026-12-30: posting.php (phpBB), newreply.php
// (MyBB), topic_guardian.rb (Discourse), DiscussionPolicy.php (Flarum Lock),
// privileges/topics.js (NodeBB), and Discord's channel docs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { convertPage } from "../api/import/discord/convert.js";
import { convertPost } from "../api/import/nodebb/convert.js";
import { ROWS } from "../api/import/budget.js";
import { linesToBatch } from "../api/import/staged.js";
import { createImportJob, writeMembers, writePlaces } from "../api/import/writer.js";
import { writePosts } from "../api/import/write-posts.js";
import { readFlarum } from "../public/js/import-readers/flarum.js";
import { readMybb } from "../public/js/import-readers/mybb.js";
import { readPhpbb } from "../public/js/import-readers/phpbb.js";
import { readXenforo } from "../public/js/import-readers/xenforo.js";
import { OWNER, forum } from "./helpers/forum.js";

const fixture = (path) => readFileSync(new URL(`./fixtures/${path}`, import.meta.url), "utf8");

/** The topics that came, as { old topic id: is it closed? }. */
async function closedTopics(reader, text) {
  const topics = {};
  for await (const { posts } of reader(async function* () { yield text; })) {
    for (const post of posts) if (post.topicId === null) topics[post.sourceTopicId] = post.locked === true;
    assert.ok(posts.every((post) => post.topicId === null || !("locked" in post)), "only a topic can be closed");
  }
  return topics;
}

/** The dump with one more column, one value for each row of that INSERT. */
function withColumn(dump, table, column, values) {
  const start = [`INSERT INTO ${table} (`, `INSERT INTO \`${table}\` (`].map((text) => dump.indexOf(text)).find((at) => at >= 0);
  const insert = dump.slice(start, dump.indexOf(");", start) + 2);
  const [head, body] = insert.split(/ VALUES\s*/);
  const rows = body.slice(0, -1).split(/\),\s*(?=\()/).map((row) => row.replace(/\)$/, ""));
  assert.equal(rows.length, values.length, `${table} has ${rows.length} rows`);
  const wider = `${head.replace(/\)$/, `, ${column})`)} VALUES ${rows.map((row, index) => `${row}, ${values[index]})`).join(", ")};`;
  return dump.replace(insert, () => wider);
}

test("phpBB: a locked topic is closed, and so is every topic in a locked forum", async () => {
  const dump = fixture("import-forums/phpbb33-backup.sql");
  assert.deepEqual(await closedTopics(readPhpbb, dump), { 1: false, 2: false, 4: false }, "an old dump without the column");
  assert.deepEqual(await closedTopics(readPhpbb, withColumn(dump, "phpbb_topics", "topic_status", [0, 1, 0, 0])), { 1: false, 2: true, 4: false });
  assert.deepEqual(await closedTopics(readPhpbb, withColumn(dump, "phpbb_forums", "forum_status", [0, 1, 0, 0])), { 1: true, 2: false, 4: false });
});

test("MyBB: a closed thread is closed, and so is every thread in a forum that takes no posts", async () => {
  const dump = fixture("import-mybb/mybb18-phpmyadmin.sql");
  assert.deepEqual(await closedTopics(readMybb, dump), { 1: true, 2: false, 5: false });
  assert.deepEqual(await closedTopics(readMybb, withColumn(dump, "mybb_forums", "open", [1, 1, 0, 1])), { 1: true, 2: true, 5: false });
});

test("XenForo: a thread that isn't open for replies is closed", async () => {
  const dump = fixture("import-forums/xenforo2-phpmyadmin.sql");
  assert.deepEqual(await closedTopics(readXenforo, dump), { 1: false, 2: false }, "a dump without the column");
  assert.deepEqual(await closedTopics(readXenforo, withColumn(dump, "xf_thread", "discussion_open", [1, 0, 1, 1])), { 1: false, 2: true });
});

test("Flarum: a discussion the Lock extension locked is closed", async () => {
  const topics = await closedTopics(readFlarum, fixture("import-flarum/flarum1-mysqldump.sql"));
  assert.deepEqual(Object.keys(topics).filter((id) => topics[id]), ["2"]);
});

test("NodeBB: a locked topic is closed, its replies aren't marked", () => {
  const convert = (locked, topicStart) => convertPost(
    { pid: 7, tid: 1, uid: 0, content: "<p>hi</p>", timestamp: Date.UTC(2026, 0, 1) },
    { baseUrl: "https://nbb.example.invalid", unit: { tid: 1, placeId: "2", locked }, place: "General", title: "Hi", topicStart },
  ).post.locked;
  assert.deepEqual([convert(true, null), convert(true, "6"), convert(false, null)], [true, undefined, undefined]);
});

test("Discord: a locked thread is closed, a channel's own topics aren't", () => {
  const context = { guildId: "1", placeId: "301", placeName: "general", users: new Map(), roles: {}, channels: {}, optedOut: new Set(), optOutPolicy: "anonymise" };
  const messages = ["1", "2"].map((id) => ({ id: `145652742881280000${id}`, channel_id: "301", type: 0, author: { id: "111", username: "alice" }, content: "hi", timestamp: "2026-01-01T00:00:00Z" }));
  const locked = (how) => convertPage(messages, context, { open: null, gapHours: 6, ...how }).batch.posts.map((post) => post.locked);
  assert.deepEqual(locked({ isThread: true, isLocked: true }), [true, undefined]);
  assert.deepEqual(locked({ isThread: true, isLocked: false }), [undefined, undefined]);
  assert.deepEqual(locked({ isThread: false }), [undefined, undefined]);
});

test("a closed topic is written closed, once, with a note for staff, and its replies still come", async () => {
  const { env, run } = await forum();
  const jobId = await createImportJob(env, { source: "mybb", communityName: "Old Place", settings: {} });
  await writeMembers(env, jobId, [{ sourceId: "m1", displayName: "Zoe", sourceUsername: "zoe" }], {});
  await writePlaces(env, jobId, [{ sourceId: "p1", name: "General", kind: "forum" }], OWNER, {});
  const line = (sourceId, extra) => JSON.stringify({ t: "post", v: { sourceId, placeId: "p1", authorId: "m1", createdAt: 1_700_000_000, body: `post ${sourceId}`, topicId: null, images: [], ...extra } });
  const { posts } = linesToBatch([line("shut", { locked: true }), line("reply", { topicId: "shut", locked: true }), line("open"), line("odd", { locked: "yes" })], 1, 0);
  const first = await writePosts(env, jobId, posts, async () => null);
  assert.equal(first.counts.imported, 4);
  await writePosts(env, jobId, posts, async () => null);
  const locks = run("SELECT ip.source_id, l.locked_by, l.reason FROM thread_locks l JOIN import_posts ip ON ip.post_id = l.post_id");
  assert.deepEqual(locks.map((lock) => ({ ...lock })), [{ source_id: "shut", locked_by: OWNER, reason: "closed on the old forum" }]);
  assert.equal(ROWS.lock, 2, "the lock and its index");
});
