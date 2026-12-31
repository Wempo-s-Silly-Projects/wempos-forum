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

// Moving an old community in: names, placeholder accounts, tags, the three
// levels of replies, pictures, the daily row budget, links and the report.
import assert from "node:assert/strict";
import { test } from "node:test";
import { DAILY_ROWS, ROWS, canSpend } from "../api/import/budget.js";
import { fixLinksPage, replaceTokens, rewriteKnownLinks } from "../api/import/links.js";
import { baseUsername, tagLabel, tagSlug, usernameCandidate } from "../api/import/names.js";
import { importReport, missingCsv } from "../api/import/report.js";
import { csvCell } from "../public/js/shared/csv.js";
import { createImportJob, recordMissing, writeMembers, writePlaces } from "../api/import/writer.js";
import { writePosts } from "../api/import/write-posts.js";
import { reactionsLine } from "../public/js/import-readers/compose.js";
import { verifyPassword } from "../api/core/passwords.js";
import { OWNER, forum } from "./helpers/forum.js";
import { png } from "./helpers/png.js";

const NOW_MS = Date.UTC(2026, 11, 26, 12);
const DAY_MS = 86_400_000;
const at = { nowMs: NOW_MS };

// "png:7" is a picture of its own, "zip" isn't one, "big" is 11 MB, "null" is refused.
async function fetchImage(url) {
  if (url.startsWith("png:")) return png({ shade: Number(url.slice(4)) });
  if (url === "zip") return new TextEncoder().encode("PK\u0003\u0004 not a picture");
  if (url === "big") return new Uint8Array(11 * 1024 * 1024);
  if (url === "null") return null;
  throw new Error("network down");
}

const image = (sourceId, url, extra) => ({ sourceId, url, filename: sourceId + ".png", size: 100, ...extra });
const member = (sourceId, displayName, extra) => ({ sourceId, displayName, sourceUsername: "u" + sourceId, ...extra });
let clock = 1_700_000_000;
const post = (sourceId, extra) => ({
  sourceId, placeId: "c1", authorId: "m1", createdAt: (clock += 60), body: "post " + sourceId, topicId: null, images: [], ...extra,
});

async function community(settings = {}, places = [{ sourceId: "c1", name: "General Chat", kind: "chat" }]) {
  const { env, run, switchOn } = await forum();
  const jobId = await createImportJob(env, { source: "discord", communityName: "Test Server", settings });
  await writeMembers(env, jobId, [member("m1", "Zoë"), member("m2", "Robin")], at);
  await writePlaces(env, jobId, places, OWNER, at);
  const count = (table, where = "1") => run(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`)[0].n;
  return {
    env, run, switchOn, jobId, count,
    write: (posts, options) => writePosts(env, jobId, posts, fetchImage, { ...at, ...options }),
    found: (sourceId) => run("SELECT p.* FROM import_posts ip JOIN posts p ON p.id = ip.post_id WHERE ip.job_id = ? AND ip.source_id = ?", jobId, sourceId)[0],
    missing: () => run("SELECT source_id, kind, reason, detail FROM import_missing WHERE job_id = ? ORDER BY id", jobId),
  };
}

test("old names become forum names and tags", () => {
  const names = [["Zoë Łukasz", "Zoe_Lukasz"], ["  ~~cool guy!!~~ ", "cool_guy"], ["ß", "ss_"], ["a".repeat(40), "a".repeat(24)], ["WemposClaude", "WemposClaude_old"]];
  for (const [name, expected] of names) assert.equal(baseUsername(name, "x"), expected);
  assert.equal(baseUsername("🎮🎮", "gamer.42"), "gamer_42");
  assert.equal(baseUsername("🎮", "🎲"), "member");
  assert.equal(usernameCandidate("a".repeat(24), 12), "a".repeat(21) + "_12");
  assert.deepEqual(["General Chat", "🎉", "x"].map(tagSlug), ["general-chat", "imported", "x-x"]);
  assert.match(tagSlug("a really long channel name for memes"), /^[a-z0-9-]{2,24}$/);
  assert.equal(tagLabel("  "), "imported");
});

test("members get accounts nobody can sign in to, and a taken name gets a number", async () => {
  const { env, run } = await forum();
  const jobId = await createImportJob(env, { source: "discord", communityName: "x" });
  const members = [member("1", "ann"), member("2", "Ann!"), member("3", "Zoë", { isBot: true, joinedAt: 5 })];
  assert.equal((await writeMembers(env, jobId, members, at)).done, true);
  const made = run("SELECT m.is_bot, u.* FROM import_members m JOIN users u ON u.id = m.user_id WHERE m.job_id = ? ORDER BY m.source_id", jobId);
  assert.deepEqual(made.map((row) => row.username), ["ann_2", "Ann_3", "Zoe"]);
  assert.deepEqual([made[2].is_bot, made[2].created_at, made[0].created_at], [1, 5, NOW_MS / 1000]);
  for (const row of made) {
    assert.equal(row.role, "member");
    assert.equal(await verifyPassword("!", row.password_salt, row.password_hash, "p".repeat(40)), false);
  }
  const again = await writeMembers(env, jobId, members, at);
  assert.deepEqual([again.counts.alreadyThere, again.counts.created, again.rowsWritten], [3, 0, 0]);
});

test("members who asked to be hidden share one account, and their names are never stored", async () => {
  const { env, run } = await forum();
  const jobId = await createImportJob(env, { source: "discord", communityName: "x" });
  await writeMembers(env, jobId, [member("1", "Alice", { anonymise: true }), member("2", "Bea", { anonymise: true }), member("3", "Botty", { isBot: true })], at);
  const people = run("SELECT m.source_id, u.username FROM import_members m JOIN users u ON u.id = m.user_id WHERE m.source_id NOT LIKE '~%' ORDER BY 1");
  assert.deepEqual(people.map((row) => row.username), ["former_member", "former_member", "Botty"]);
  assert.equal(run("SELECT 1 FROM users WHERE username IN ('Alice', 'Bea')").length, 0);
  const { members, bots } = await importReport(env.FORUM_DB, jobId);
  assert.deepEqual([members, bots], [3, 1]);
});

test("every place is a tag, and announcements go to the updates board", async () => {
  const { write, found, run } = await community({}, [
    { sourceId: "c1", name: "General Chat", kind: "chat" }, { sourceId: "c2", name: "announcements", kind: "announcements" }]);
  await write([post("t1"), post("t2", { placeId: "c2" }), post("r1", { topicId: "t2" })]);
  assert.deepEqual(["t1", "t2", "r1"].map((id) => found(id).board), ["general", "updates", "updates"]);
  const tagged = run("SELECT ip.source_id || ' ' || t.slug AS tag FROM thread_tags tt JOIN forum_tags t ON t.id = tt.tag_id JOIN import_posts ip ON ip.post_id = tt.post_id ORDER BY 1");
  assert.deepEqual(tagged.map((row) => row.tag), ["t1 general-chat", "t2 announcements"]);
});

test("past the tag limit a place gets no tag and is listed", async () => {
  const { env, run } = await forum();
  for (let n = 0; n < 50; n += 1) run("INSERT OR IGNORE INTO forum_tags (slug, label, created_by, created_at) VALUES (?, ?, ?, 1)", "t" + n, "t" + n, OWNER);
  const jobId = await createImportJob(env, { source: "discord", communityName: "x" });
  await writePlaces(env, jobId, [{ sourceId: "c1", name: "brand new", kind: "chat" }], OWNER, at);
  assert.equal(run("SELECT tag_id FROM import_places")[0].tag_id, null);
  assert.deepEqual(run("SELECT kind, reason FROM import_missing").map((row) => [row.kind, row.reason]), [["place", "unsupported"]]);
});

test("replies land on the forum's three levels, and a deeper one quotes what it answers", async () => {
  const { write, found, missing, run } = await community();
  const result = await write([
    post("t"), post("a", { topicId: "t" }), post("b", { topicId: "t", replyToId: "a", authorId: "m2", body: "it was ||the butler||" }),
    post("c", { topicId: "t", replyToId: "b", body: "deeper" }), post("d", { topicId: "t", replyToId: "t" }), post("e", { topicId: "t", replyToId: "ghost" }),
    post("t2"), post("f", { topicId: "t2", replyToId: "a" }), post("g", { topicId: "lost" }),
  ]);
  const parents = { t: null, a: "t", b: "a", c: "a", d: "t", e: "t", t2: null, f: "t2", g: null };
  for (const [id, parent] of Object.entries(parents)) assert.equal(found(id).parent_id, parent && found(parent).id, id);
  assert.match(found("c").body, /^> @Robin: it was .+\ndeeper$/);
  assert.ok(!found("c").body.includes("butler"));
  assert.equal(found("f").body, "> @Zoe: post a\npost f");
  assert.deepEqual(missing().map((row) => [row.source_id, row.kind, row.reason]), [["e", "other", "reply_target_missing"]]);
  assert.deepEqual([result.counts.promotedToTopic, result.counts.quoted], [1, 2]);
  assert.equal(run("SELECT COUNT(*) AS n FROM import_posts WHERE root_post_id = ?", found("t").id)[0].n, 6);
});

test("a later call finds the levels again and bumps the topic", async () => {
  const { write, found } = await community();
  const [t, a, b, c] = [post("t"), post("a", { topicId: "t" }), post("b", { topicId: "t", replyToId: "a" }), post("c", { topicId: "t", replyToId: "b" })];
  await write([t, a]);
  assert.equal(found("t").last_activity_at, a.createdAt);
  await write([t, a, b]);
  await write([c]);
  assert.deepEqual([found("b").parent_id, found("c").parent_id], [found("a").id, found("a").id]);
  assert.equal(found("t").last_activity_at, c.createdAt);
  assert.equal(found("c").created_at, c.createdAt);
});

test("pins, edits, reactions and odd dates come along, and nobody is notified", async () => {
  const { write, found, count } = await community();
  const reactions = [{ emoji: "👍", count: 12 }, { emoji: "🎉", count: 3 }];
  await write([post("t", { body: "hey @Olu", pinned: true, editedAt: clock + 500, reactions }), post("old", { createdAt: 0 }), post("odd", { createdAt: -5 })]);
  const topic = found("t");
  assert.equal(topic.pinned_at, topic.created_at);
  assert.ok(topic.edited_at > topic.created_at);
  assert.equal(topic.body, "hey @Olu\n\n*reactions: 👍 12 · 🎉 3*");
  assert.equal(reactionsLine([]), "");
  assert.deepEqual([found("old").created_at, found("old").last_activity_at, found("odd").created_at], [0, 0, NOW_MS / 1000]);
  assert.equal(count("notifications"), 0);
});

test("running it again never doubles anything", async () => {
  const { write, count } = await community();
  const posts = [post("t", { images: [image("i1", "png:1"), image("i2", "zip")] }), post("r", { topicId: "t", replyToId: "nope" })];
  await write(posts);
  const counts = () => ["posts", "attachments", "attachment_chunks", "thread_tags", "import_missing", "import_posts"].map((table) => count(table));
  const before = counts();
  assert.equal((await write(posts)).counts.alreadyThere, 2);
  assert.deepEqual(counts(), before);
});

test("it stops before the day's rows run out and ends complete", async () => {
  const { write, run, found, count } = await community({ dailyRowBudget: 40 });
  const posts = [post("t"), ...Array.from({ length: 9 }, (_, n) => post("r" + n, { topicId: "t" }))];
  const first = await write(posts);
  assert.deepEqual([first.done, first.stoppedForBudget], [false, true]);
  assert.ok(first.nextIndex > 0);
  const job = run("SELECT budget_day, budget_used FROM import_jobs")[0];
  assert.equal(job.budget_day, "2026-12-26");
  assert.ok(job.budget_used <= 40);
  const sameDay = await write(posts, { startIndex: first.nextIndex });
  assert.deepEqual([sameDay.nextIndex, sameDay.rowsWritten], [first.nextIndex, 0]);
  let next = first.nextIndex;
  for (let day = 1; next < posts.length; day += 1) {
    const { nextIndex } = await write(posts, { startIndex: next, nowMs: NOW_MS + day * DAY_MS });
    assert.ok(nextIndex > next, "every day gets further");
    next = nextIndex;
  }
  assert.equal(count("posts", `parent_id = ${found("t").id}`), 9);
  assert.equal(found("t").last_activity_at, posts.at(-1).createdAt);
  assert.ok(run("SELECT rows_written_total AS n FROM import_jobs")[0].n > 0);
});

test("the row costs count every index, so the days an owner is told are honest", async () => {
  const { run } = await forum();
  const indexes = (table) => run(`SELECT COUNT(*) AS n FROM pragma_index_list('${table}') WHERE origin <> 'pk'`)[0].n;
  assert.ok(ROWS.post >= 1 + indexes("posts"));
  assert.ok(ROWS.replyTally >= 2 + indexes("thread_reply_tally"));
  assert.ok(ROWS.attachment >= 1 + indexes("attachments"));
  assert.deepEqual([canSpend({ used: 90, limit: 100 }, 10), canSpend({ used: 90, limit: 100 }, 11)], [true, false]);
  assert.equal(DAILY_ROWS, 60_000);
});

test("good pictures are stored approved, and the others are listed by reason", async () => {
  const { write, run, missing } = await community();
  await write([post("t", { images: [
    image("ok", "png:7"), image("zip", "zip", { filename: "game.zip" }), image("declared", "png:8", { contentType: "video/mp4" }), image("big", "big"),
    image("bigsaid", "png:9", { size: 20 * 1024 * 1024 }), image("fail", "fail"), image("nul", "null"),
  ] })]);
  const stored = run("SELECT a.status, a.mime, a.created_by = p.author_id AS own, (SELECT kind FROM attachment_chunks WHERE attachment_id = a.id) AS kind FROM attachments a JOIN posts p ON p.id = a.post_id");
  assert.deepEqual(stored.map((row) => ({ ...row })), [{ status: "approved", mime: "image/png", own: 1, kind: "approved" }]);
  assert.deepEqual(missing().map((row) => [row.source_id, row.kind, row.reason]), [
    ["zip", "file", "file_not_image"], ["declared", "file", "file_not_image"], ["big", "image", "image_too_big"],
    ["bigsaid", "image", "image_too_big"], ["fail", "image", "image_fetch_failed"], ["nul", "image", "image_fetch_failed"],
  ]);
  assert.equal(missing()[0].detail, "game.zip");
});

test("pictures past the third go in replies by the same author", async () => {
  const { write, run, found } = await community();
  const result = await write([post("t", { images: Array.from({ length: 7 }, (_, n) => image("i" + n, "png:" + (20 + n))) })]);
  assert.equal(result.counts.followUps, 2);
  const posts = run("SELECT p.parent_id, p.author_id, COUNT(*) AS n FROM posts p JOIN attachments a ON a.post_id = p.id GROUP BY p.id ORDER BY p.id");
  assert.deepEqual(posts.map((row) => row.n), [3, 3, 1]);
  assert.deepEqual([posts[1].parent_id, posts[2].author_id], [found("t").id, found("t").author_id]);
});

test("an empty message comes only with a picture, and pictures stop when the database is full", async () => {
  const { write, found, missing } = await community();
  await write([post("t", { body: "", images: [image("i", "png:3")] }), post("e", { body: "  " })]);
  assert.equal(found("t").body, "*(picture)*");
  assert.deepEqual(missing().map((row) => [row.kind, row.reason]), [["post", "empty_message"]]);
  const full = await community({ maxDatabaseBytes: 1024 });
  await full.write([post("t", { images: [image("i", "png:4")] })]);
  assert.ok(full.found("t"));
  assert.deepEqual(full.missing().map((row) => row.reason), ["over_size_budget"]);
});

test("a topic keeps every name old links had for it", async () => {
  const { write, run, found } = await community();
  await write([post("t", { sourceTopicId: "77", sourceTopicAliases: ["80", "path:old/way", "77"] }), post("r", { topicId: "t", sourceTopicId: "nope" })]);
  const names = run("SELECT source_topic_id AS name, root_post_id AS id FROM import_topics ORDER BY 1");
  assert.deepEqual(names.map((row) => [row.name, row.id]), ["77", "80", "path:old/way"].map((name) => [name, found("t").id]));
});

test("posts go in the search index only while search is on, and that counts too", async () => {
  const { env, jobId, switchOn } = await community();
  const batches = [];
  const SEARCH_DB = {
    prepare: () => ({ bind: (...binds) => ({ binds }) }),
    batch: async (statements) => (batches.push(statements), statements.map(() => ({ results: [], meta: { rows_written: 5 } }))),
  };
  const withSearch = { ...env, SEARCH_DB };
  await writePosts(withSearch, jobId, [post("off")], fetchImage, at);
  assert.equal(batches.length, 0);
  switchOn("search");
  const plain = await writePosts(env, jobId, [post("plain")], fetchImage, at);
  const result = await writePosts(withSearch, jobId, [post("t")], fetchImage, at);
  assert.equal(batches.length, 1);
  assert.equal(JSON.parse(batches[0][0].binds[0]).length, 1);
  assert.ok(result.rowsWritten >= plain.rowsWritten + 5);
});

test("links between messages become forum links, or go back to what they were", async () => {
  const link = "https://discord.com/channels/1/2/9";
  const { env, jobId, write, found } = await community();
  await write([post("5"), post("t", { body: `see {{discord-msg:9|${link}}} and [this]({{discord-msg:5|${link}}}) or {{discord-msg:6|${link}}}` }), post("6")]);
  const page = await fixLinksPage(env.FORUM_DB, jobId, 0);
  const [five, six] = [found("5").id, found("6").id];
  assert.equal(found("t").body, `see ${link} and [this](/posts/${five}) or [/posts/${six}](/posts/${six})`);
  assert.deepEqual(page, { done: true, afterId: found("t").id, changedIds: [found("t").id], rewritten: 2, original: 1 });
  const early = await rewriteKnownLinks(env.FORUM_DB, jobId, [post("x", { body: "{{discord-msg:5}} {{discord-msg:7}}" })]);
  assert.equal(early.rewritten, 1);
  assert.equal(early.posts[0].body, `[/posts/${five}](/posts/${five}) {{discord-msg:7}}`);
  assert.equal(replaceTokens("{{discord-msg:7}}", new Map(), true).body, "");
});

test("the report adds up: imported and missing are what there was", async () => {
  const { env, jobId, write } = await community();
  await writeMembers(env, jobId, [member("m3", "Gone", { anonymise: true })], at);
  await recordMissing(env, jobId, [{ kind: "sticker", reason: "sticker", sourceId: "s1", place: "General Chat" }], at);
  const posts = [
    post("t1"), post("r1", { topicId: "t1" }), post("x1", { authorId: "unknown" }), post("x2", { body: "" }),
    post("r2", { topicId: "t1", authorId: "m3", images: [image("i", "png:5"), image("bad", "fail")] }), post("r3", { topicId: "x1", replyToId: "x1" }),
  ];
  await write(posts);
  const report = await importReport(env.FORUM_DB, jobId);
  assert.equal(report.posts + report.missingByKind.post, posts.length);
  assert.deepEqual([report.missingByReason.sticker, report.missingByReason.image_fetch_failed], [1, 1]);
  const lines = (await missingCsv(env.FORUM_DB, jobId)).trim().split("\n");
  assert.equal(lines[0], "kind,reason,source_id,place,detail");
  assert.equal(lines.length, 1 + report.missingTotal);
  assert.ok(!lines.join().includes("post t1"));
  assert.deepEqual(["plain", 'a "b", c', "=HYPERLINK(1)", "@x"].map(csvCell), ["plain", '"a ""b"", c"', "'=HYPERLINK(1)", "'@x"]);
});
