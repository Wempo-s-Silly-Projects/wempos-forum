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

// Community import writer (api/import/writer.ts): placeholder members,
// tags per place, reply placement on the forum's three levels, re-runs
// that never double, the daily budget stop + resume, image rules, and the
// count law: imported + listed as missing = what the bundle had.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { seedUser } from "./helpers/seed.ts";
import { verifyPassword } from "../api/core/passwords.ts";
import type { ImportImage, ImportMember, ImportPlace, ImportPost } from "../api/import/bundle.ts";
import { ROWS } from "../api/import/batch.ts";
import { canSpend, utcDay } from "../api/import/budget.ts";
import { baseUsername, tagSlug, usernameCandidate } from "../api/import/names.ts";
import { csvCell, importReport, missingCsv } from "../api/import/report.ts";
import { reactionsLine } from "../api/import/writer-posts.ts";
import { createImportJob, recordMissing, writeMembers, writePlaces, writePosts, type FetchImage } from "../api/import/writer.ts";
import { forgetConfigCache } from "../api/core/config-cache.ts";

const NOW_MS = Date.UTC(2026, 11, 26, 12, 0, 0);
const DAY = 86_400_000;

const concat = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
};
const ascii = (text: string) => Uint8Array.from([...text].map((c) => c.charCodeAt(0)));
const u32be = (n: number) => Uint8Array.from([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const pngChunk = (type: string, data: Uint8Array) => concat(u32be(data.length), ascii(type), data, new Uint8Array(4));
const png = (seed = 0) => concat(
  Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  pngChunk("IHDR", concat(u32be(4), u32be(4), Uint8Array.from([8, 6, 0, 0, 0]))),
  pngChunk("IDAT", Uint8Array.from([seed])),
  pngChunk("IEND", new Uint8Array(0)),
);

// Fake fetch: "png:<seed>" -> a PNG, "zip" -> not a picture, "big" -> 11 MiB, "fail" -> throws.
const fetchImage: FetchImage = async (url) => {
  if (url.startsWith("png:")) return png(Number(url.slice(4)));
  if (url === "zip") return ascii("PK\u0003\u0004 not a picture");
  if (url === "big") return new Uint8Array(11 * 1024 * 1024);
  if (url === "null") return null;
  throw new Error("network down");
};

const image = (sourceId: string, url: string, extra: Partial<ImportImage> = {}): ImportImage =>
  ({ sourceId, url, filename: sourceId + ".png", size: 100, ...extra });

const member = (sourceId: string, displayName: string, extra: Partial<ImportMember> = {}): ImportMember =>
  ({ sourceId, displayName, sourceUsername: "u" + sourceId, ...extra });

let clock = 1_700_000_000;
const post = (sourceId: string, extra: Partial<ImportPost> = {}): ImportPost => ({
  sourceId, placeId: "c1", authorId: "m1", createdAt: (clock += 60), body: "post " + sourceId, topicId: null, images: [], ...extra,
});

interface Setup { env: TestEnv; jobId: number; ownerId: number }

async function setup(settings: Record<string, unknown> = {}, places: ImportPlace[] = [{ sourceId: "c1", name: "General Chat", kind: "chat" }]): Promise<Setup> {
  const env = makeEnv();
  const ownerId = await seedUser(env.__sqlite, { username: "owner", role: "admin" });
  const jobId = await createImportJob(env, { source: "discord", communityName: "Test Server", settings }, NOW_MS);
  await writeMembers(env, jobId, [member("m1", "Zoë"), member("m2", "Bob")], { nowMs: NOW_MS });
  await writePlaces(env, jobId, places, ownerId, { nowMs: NOW_MS });
  return { env, jobId, ownerId };
}

type Row = Record<string, unknown>;
const all = (env: TestEnv, sql: string, ...binds: (string | number | null)[]): Row[] =>
  env.__sqlite.prepare(sql).all(...binds);
const one = (env: TestEnv, sql: string, ...binds: (string | number | null)[]): Row =>
  env.__sqlite.prepare(sql).get(...binds) as Row;
const postFor = (env: TestEnv, jobId: number, sourceId: string): Row =>
  one(env, "SELECT p.* FROM import_posts ip JOIN posts p ON p.id = ip.post_id WHERE ip.job_id = ? AND ip.source_id = ?", jobId, sourceId);
const missing = (env: TestEnv, jobId: number): Row[] =>
  all(env, "SELECT kind, reason, source_id, detail FROM import_missing WHERE job_id = ? ORDER BY id", jobId);

// ------------------------------------------------------------- names

test("usernames fold accents and symbols to [A-Za-z0-9_], 3-24 long", () => {
  assert.equal(baseUsername("Zoë Łukasz", "x"), "Zoe_Lukasz");
  assert.equal(baseUsername("  ~~cool guy!!~~ ", "x"), "cool_guy");
  assert.equal(baseUsername("ß", "x"), "ss_");
  assert.equal(baseUsername("🎮🎮", "gamer.42"), "gamer_42");
  assert.equal(baseUsername("🎮", "🎲"), "member");
  assert.equal(baseUsername("a".repeat(40), "x").length, 24);
  assert.equal(baseUsername("WemposClaude", "x"), "WemposClaude_old");
  assert.equal(usernameCandidate("a".repeat(24), 12), "a".repeat(21) + "_12");
});

test("place names become tag slugs", () => {
  assert.equal(tagSlug("General Chat"), "general-chat");
  assert.equal(tagSlug("🎉"), "imported");
  assert.equal(tagSlug("x"), "x-x");
  assert.match(tagSlug("a really long channel name for memes"), /^[a-z0-9-]{2,24}$/);
});

test("username collisions get _2, _3 (existing users and within the import)", async () => {
  const env = makeEnv();
  await seedUser(env.__sqlite, { username: "Sam" });
  const jobId = await createImportJob(env, { source: "discord", communityName: "x" }, NOW_MS);
  const result = await writeMembers(env, jobId, [member("1", "sam"), member("2", "Sam!"), member("3", "Zoë")], { nowMs: NOW_MS });
  assert.equal(result.done, true);
  const names = all(env, "SELECT m.source_id, u.username, u.password_salt, u.password_hash, u.role FROM import_members m " +
    "JOIN users u ON u.id = m.user_id WHERE m.job_id = ? ORDER BY m.source_id", jobId);
  assert.deepEqual(names.map((row) => row.username), ["sam_2", "Sam_3", "Zoe"]);
  for (const row of names) {
    assert.equal(row.role, "member");
    assert.equal(await verifyPassword("!", row.password_salt, row.password_hash, "p".repeat(32)), false, "placeholders can't sign in");
  }
});

test("anonymised members share one former_member placeholder; bots are kept and flagged", async () => {
  const env = makeEnv();
  const jobId = await createImportJob(env, { source: "discord", communityName: "x" }, NOW_MS);
  await writeMembers(env, jobId, [
    member("1", "Alice", { anonymise: true }), member("2", "Bea", { anonymise: true }), member("3", "Botty", { isBot: true }),
  ], { nowMs: NOW_MS });
  const rows = all(env, "SELECT m.source_id, m.user_id, m.is_bot, u.username FROM import_members m JOIN users u ON u.id = m.user_id WHERE m.job_id = ? ORDER BY m.source_id", jobId);
  const byId = Object.fromEntries(rows.map((row) => [row.source_id, row]));
  assert.equal(byId["1"]?.username, "former_member");
  assert.equal(byId["1"]?.user_id, byId["2"]?.user_id);
  assert.equal(byId["3"]?.is_bot, 1);
  assert.equal(all(env, "SELECT 1 FROM users WHERE username IN ('Alice', 'Bea')").length, 0, "hidden names never stored");
  const report = await importReport(env.FORUM_DB, jobId);
  assert.equal(report.members, 3);
  assert.equal(report.bots, 1);
});

test("member re-run creates nobody twice", async () => {
  const env = makeEnv();
  const jobId = await createImportJob(env, { source: "discord", communityName: "x" }, NOW_MS);
  const list = [member("1", "A_one"), member("2", "B", { anonymise: true })];
  await writeMembers(env, jobId, list, { nowMs: NOW_MS });
  const before = one(env, "SELECT COUNT(*) AS n FROM users").n;
  const again = await writeMembers(env, jobId, list, { nowMs: NOW_MS });
  assert.equal(again.counts.alreadyThere, 2);
  assert.equal(one(env, "SELECT COUNT(*) AS n FROM users").n, before);
});

// -------------------------------------------------------------- places

test("each place gets a tag; announcements go to updates; topics carry the tag", async () => {
  const { env, jobId } = await setup({}, [
    { sourceId: "c1", name: "General Chat", kind: "chat" },
    { sourceId: "c2", name: "announcements", kind: "announcements" },
  ]);
  await writePosts(env, jobId, [post("t1"), post("t2", { placeId: "c2" }), post("r1", { topicId: "t2" })], fetchImage, { nowMs: NOW_MS });
  const tags = all(env, "SELECT slug, label FROM forum_tags ORDER BY slug");
  assert.deepEqual(tags.map((row) => row.slug), ["announcements", "general-chat"]);
  assert.equal(postFor(env, jobId, "t2").board, "updates");
  assert.equal(postFor(env, jobId, "r1").board, "updates", "replies carry the topic's board");
  assert.equal(postFor(env, jobId, "t1").board, "general");
  const tagged = all(env, "SELECT t.slug, ip.source_id FROM thread_tags tt JOIN forum_tags t ON t.id = tt.tag_id " +
    "JOIN import_posts ip ON ip.post_id = tt.post_id ORDER BY ip.source_id");
  assert.deepEqual(tagged.map((row) => [row.source_id, row.slug]), [["t1", "general-chat"], ["t2", "announcements"]]);
});

test("past the tag limit a place gets no tag and is listed", async () => {
  const env = makeEnv();
  const ownerId = await seedUser(env.__sqlite, { username: "owner", role: "admin" });
  for (let n = 0; n < 50; n += 1) {
    env.__sqlite.prepare("INSERT INTO forum_tags (slug, label, created_by, created_at) VALUES (?, ?, ?, 1)").run("t" + n, "t" + n, ownerId);
  }
  const jobId = await createImportJob(env, { source: "discord", communityName: "x" }, NOW_MS);
  await writePlaces(env, jobId, [{ sourceId: "c1", name: "brand new", kind: "chat" }], ownerId, { nowMs: NOW_MS });
  assert.equal(one(env, "SELECT tag_id FROM import_places WHERE job_id = ?", jobId).tag_id, null);
  assert.deepEqual(missing(env, jobId).map((row) => [row.kind, row.reason]), [["place", "unsupported"]]);
});

// ----------------------------------------------------------- placement

test("reply placement: replies, replies to replies, and depth flattening with a quote", async () => {
  const { env, jobId } = await setup();
  await writePosts(env, jobId, [
    post("t", { body: "the topic" }),
    post("a", { topicId: "t" }),                                   // no replyTo -> under topic
    post("b", { topicId: "t", replyToId: "a", authorId: "m2" }),   // reply to level 1 -> level 2
    post("c", { topicId: "t", replyToId: "b", body: "deeper" }),   // reply to level 2 -> flattened under a, quoted
    post("d", { topicId: "t", replyToId: "t" }),                   // reply to the topic -> level 1
    post("e", { topicId: "t", replyToId: "ghost" }),               // target never came -> under topic + listed
  ], fetchImage, { nowMs: NOW_MS });
  const id = (source: string) => Number(postFor(env, jobId, source).id);
  assert.equal(postFor(env, jobId, "t").parent_id, null);
  assert.equal(postFor(env, jobId, "a").parent_id, id("t"));
  assert.equal(postFor(env, jobId, "b").parent_id, id("a"));
  assert.equal(postFor(env, jobId, "c").parent_id, id("a"));
  assert.equal(postFor(env, jobId, "c").body, "> @Bob: post b\ndeeper");
  assert.equal(postFor(env, jobId, "d").parent_id, id("t"));
  assert.equal(postFor(env, jobId, "e").parent_id, id("t"));
  assert.deepEqual(missing(env, jobId).map((row) => [row.kind, row.reason, row.source_id]), [["other", "reply_target_missing", "e"]]);
  // root_post_id map is right for every level
  const roots = all(env, "SELECT DISTINCT root_post_id FROM import_posts WHERE job_id = ?", jobId);
  assert.deepEqual(roots.map((row) => row.root_post_id), [id("t")]);
});

test("a quoted spoiler stays hidden", async () => {
  const { env, jobId } = await setup();
  await writePosts(env, jobId, [
    post("t"), post("a", { topicId: "t" }), post("b", { topicId: "t", replyToId: "a", body: "it was ||the butler||" }),
    post("c", { topicId: "t", replyToId: "b", body: "no way" }),
  ], fetchImage, { nowMs: NOW_MS });
  const body = String(postFor(env, jobId, "c").body);
  assert.ok(body.startsWith("> @Zoe: it was "));
  assert.ok(!body.includes("butler"));
});

test("a reply whose topic start never came becomes a topic of its own", async () => {
  const { env, jobId } = await setup();
  const result = await writePosts(env, jobId, [post("r", { topicId: "lost" })], fetchImage, { nowMs: NOW_MS });
  assert.equal(postFor(env, jobId, "r").parent_id, null);
  assert.equal(result.counts.promotedToTopic, 1);
});

test("topics are written with their final last_activity_at; later calls bump once", async () => {
  const { env, jobId } = await setup();
  const t = post("t");
  const r1 = post("r1", { topicId: "t" });
  const r2 = post("r2", { topicId: "t" });
  await writePosts(env, jobId, [t, r1], fetchImage, { nowMs: NOW_MS });
  assert.equal(postFor(env, jobId, "t").last_activity_at, r1.createdAt);
  await writePosts(env, jobId, [t, r1, r2], fetchImage, { nowMs: NOW_MS });
  assert.equal(postFor(env, jobId, "t").last_activity_at, r2.createdAt);
  assert.equal(postFor(env, jobId, "r2").created_at, r2.createdAt);
});

test("pins, edits and reactions come along", async () => {
  const { env, jobId } = await setup();
  await writePosts(env, jobId, [post("t", {
    pinned: true, editedAt: clock + 500, reactions: [{ emoji: "👍", count: 12 }, { emoji: "🎉", count: 3 }],
  })], fetchImage, { nowMs: NOW_MS });
  const row = postFor(env, jobId, "t");
  assert.equal(row.pinned_at, row.created_at);
  assert.ok(Number(row.edited_at) > Number(row.created_at));
  assert.equal(row.body, "post t\n\n*reactions: 👍 12 · 🎉 3*");
  assert.equal(reactionsLine([]), "");
});

test("never fires notifications or other post side effects", async () => {
  const { env, jobId } = await setup();
  await writePosts(env, jobId, [post("t", { body: "hey @owner" }), post("r", { topicId: "t" })], fetchImage, { nowMs: NOW_MS });
  for (const table of ["notifications", "follows", "thread_follows"]) {
    const exists = one(env, "SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?", table).n;
    if (exists) assert.equal(one(env, "SELECT COUNT(*) AS n FROM " + table).n, 0, table);
  }
});

// ------------------------------------------------------- idempotence

test("a re-run never doubles posts, images, tags or missing items", async () => {
  const { env, jobId } = await setup();
  const bundle = [
    post("t", { images: [image("i1", "png:1"), image("i2", "zip", { filename: "a.zip" })] }),
    post("r", { topicId: "t", replyToId: "nope" }),
  ];
  await writePosts(env, jobId, bundle, fetchImage, { nowMs: NOW_MS });
  const count = () => ["posts", "attachments", "attachment_chunks", "thread_tags", "import_missing", "import_posts"]
    .map((table) => one(env, "SELECT COUNT(*) AS n FROM " + table).n);
  const before = count();
  const again = await writePosts(env, jobId, bundle, fetchImage, { nowMs: NOW_MS });
  assert.equal(again.counts.alreadyThere, 2);
  assert.deepEqual(count(), before);
});

// ------------------------------------------------------------ budget

test("canSpend respects the limit", () => {
  const budget = { jobId: 1, day: "2026-12-26", used: 90, limit: 100, maxBytes: 1 };
  assert.equal(canSpend(budget, 10), true);
  assert.equal(canSpend(budget, 11), false);
  assert.equal(utcDay(NOW_MS), "2026-12-26");
});

test("budget stop + resume: stops before the limit, picks up the next day, ends complete", async () => {
  const { env, jobId } = await setup({ dailyRowBudget: 40 });
  const bundle = [post("t")];
  for (let n = 0; n < 9; n += 1) bundle.push(post("r" + n, { topicId: "t" }));
  const first = await writePosts(env, jobId, bundle, fetchImage, { nowMs: NOW_MS });
  assert.equal(first.done, false);
  assert.equal(first.stoppedForBudget, true);
  assert.ok(first.nextIndex > 0 && first.nextIndex < bundle.length);
  const job = one(env, "SELECT budget_day, budget_used, cursor_json FROM import_jobs WHERE id = ?", jobId);
  assert.ok(Number(job.budget_used) <= 40, "never past today's budget");
  assert.equal(job.budget_day, "2026-12-26");
  // Same day: nothing more fits.
  const sameDay = await writePosts(env, jobId, bundle, fetchImage, { nowMs: NOW_MS, startIndex: first.nextIndex });
  assert.equal(sameDay.nextIndex, first.nextIndex);
  assert.equal(sameDay.rowsWritten, 0);
  // Next days until done.
  let next = first.nextIndex;
  let day = 1;
  while (next < bundle.length && day < 20) {
    const result = await writePosts(env, jobId, bundle, fetchImage, { nowMs: NOW_MS + day * DAY, startIndex: next });
    assert.ok(result.nextIndex > next, "every new day makes progress");
    next = result.nextIndex;
    day += 1;
  }
  assert.equal(next, bundle.length);
  assert.equal(one(env, "SELECT COUNT(*) AS n FROM import_posts WHERE job_id = ?", jobId).n, bundle.length);
  const tId = Number(postFor(env, jobId, "t").id);
  assert.equal(one(env, "SELECT COUNT(*) AS n FROM posts WHERE parent_id = ?", tId).n, 9, "every reply under its topic");
  assert.ok(Number(one(env, "SELECT rows_written_total AS n FROM import_jobs WHERE id = ?", jobId).n) > 0);
});

test("row costs count every index on the tables, so owners get honest day estimates", async () => {
  const { env } = await setup();
  const indexes = (table: string) => Number(one(env, "SELECT COUNT(*) AS n FROM pragma_index_list('" + table + "') WHERE origin <> 'pk'").n);
  // A row costs one write, plus one for each index on its table.
  assert.ok(ROWS.post >= 1 + indexes("posts"), "a new posts index has to go into ROWS.post");
  // Each reply adds a tally row (and its indexes) and bumps the thread total.
  assert.ok(ROWS.replyTally >= 1 + indexes("thread_reply_tally") + 1, "a new tally index has to go into ROWS.replyTally");
  assert.ok(ROWS.attachment >= 1 + indexes("attachments"));
});

// ------------------------------------------------------------ images

test("image rules: good pictures stored approved; others listed by reason", async () => {
  const { env, jobId } = await setup();
  await writePosts(env, jobId, [post("t", { images: [
    image("ok", "png:7"),
    image("zip", "zip", { filename: "game.zip" }),
    image("declared", "png:8", { contentType: "video/mp4", filename: "clip.mp4" }),
    image("big", "big"),
    image("bigsaid", "png:9", { size: 20 * 1024 * 1024 }),
    image("fail", "fail"),
    image("nul", "null"),
  ] })], fetchImage, { nowMs: NOW_MS });
  const attachments = all(env, "SELECT a.status, a.mime, a.created_by, p.author_id FROM attachments a JOIN posts p ON p.id = a.post_id");
  assert.equal(attachments.length, 1);
  assert.equal(attachments[0]?.status, "approved");
  assert.equal(attachments[0]?.mime, "image/png");
  assert.equal(attachments[0]?.created_by, attachments[0]?.author_id);
  assert.equal(one(env, "SELECT COUNT(*) AS n FROM attachment_chunks WHERE kind = 'approved'").n, 1);
  assert.deepEqual(missing(env, jobId).map((row) => [row.source_id, row.kind, row.reason]), [
    ["zip", "file", "file_not_image"],
    ["declared", "file", "file_not_image"],
    ["big", "image", "image_too_big"],
    ["bigsaid", "image", "image_too_big"],
    ["fail", "image", "image_fetch_failed"],
    ["nul", "image", "image_fetch_failed"],
  ]);
  assert.equal(missing(env, jobId)[0]?.detail, "game.zip");
});

test("more than 3 pictures: extras go to follow-up replies by the same author, none lost", async () => {
  const { env, jobId } = await setup();
  const images = Array.from({ length: 7 }, (_, n) => image("i" + n, "png:" + (20 + n)));
  const result = await writePosts(env, jobId, [post("t", { images })], fetchImage, { nowMs: NOW_MS });
  assert.equal(result.counts.followUps, 2);
  const t = postFor(env, jobId, "t");
  const perPost = all(env, "SELECT p.id, p.parent_id, p.author_id, COUNT(a.id) AS n FROM posts p JOIN attachments a ON a.post_id = p.id GROUP BY p.id ORDER BY p.id");
  assert.deepEqual(perPost.map((row) => row.n), [3, 3, 1]);
  assert.equal(perPost[1]?.parent_id, t.id);
  assert.equal(perPost[2]?.author_id, t.author_id);
});

test("an empty message with a picture still comes; an empty one without is listed", async () => {
  const { env, jobId } = await setup();
  await writePosts(env, jobId, [post("t", { body: "", images: [image("i", "png:3")] }), post("e", { body: "  " })], fetchImage, { nowMs: NOW_MS });
  assert.equal(postFor(env, jobId, "t").body, "*(picture)*");
  assert.deepEqual(missing(env, jobId).map((row) => [row.kind, row.reason]), [["post", "empty_message"]]);
});

test("size guard: pictures stop once the database would pass the ceiling", async () => {
  const { env, jobId } = await setup({ maxDatabaseBytes: 1024 });
  await writePosts(env, jobId, [post("t", { images: [image("i", "png:4")] })], fetchImage, { nowMs: NOW_MS });
  assert.equal(one(env, "SELECT COUNT(*) AS n FROM attachments").n, 0);
  assert.deepEqual(missing(env, jobId).map((row) => row.reason), ["over_size_budget"]);
  assert.ok(postFor(env, jobId, "t"), "the post itself still comes");
});

// -------------------------------------------------- permalinks + search

test("topic starts map their source topic id and other names (a row each); no permalink rows are written", async () => {
  const { env, jobId } = await setup();
  await writePosts(env, jobId, [
    post("t", { sourceTopicId: "77", sourceTopicAliases: ["80", "path:old/way", "77"], oldPaths: ["/viewtopic.php?t=77"] }),
    post("r", { topicId: "t", sourceTopicId: "nope", oldPaths: ["/viewtopic.php?p=2"] }),
  ], fetchImage, { nowMs: NOW_MS });
  assert.deepEqual(all(env, "SELECT source_topic_id, root_post_id FROM import_topics WHERE job_id = ? ORDER BY source_topic_id", jobId).map((row) => ({ ...row })),
    ["77", "80", "path:old/way"].map((source_topic_id) => ({ source_topic_id, root_post_id: Number(postFor(env, jobId, "t").id) })));
  assert.equal(one(env, "SELECT COUNT(*) AS n FROM site_settings WHERE key LIKE 'permalink.%'").n, 0);
});

test("imported posts are indexed when search is on, and cost nothing when it is off", async () => {
  const { env, jobId } = await setup();
  const batches: unknown[][] = [];
  const searchDb = {
    prepare: () => ({ bind: (...values: unknown[]) => ({ values }) }),
    batch: async (statements: unknown[]) => { batches.push(statements); return statements.map(() => ({ success: true, results: [], meta: { rows_written: 5 } })); },
  };
  const searchOff = { ...env, SEARCH_DB: searchDb } as unknown as TestEnv;
  await writePosts(searchOff, jobId, [post("off")], fetchImage, { nowMs: NOW_MS });
  assert.equal(batches.length, 0, "the owner's rebuild button covers these later");
  env.__sqlite.prepare("INSERT OR REPLACE INTO instance_modules (id, enabled, updated_at, updated_by) VALUES ('search', 1, 1, NULL)").run();
  forgetConfigCache();
  const withSearch = { ...env, SEARCH_DB: searchDb } as unknown as TestEnv;
  const result = await writePosts(withSearch, jobId, [post("t"), post("r", { topicId: "t" })], fetchImage, { nowMs: NOW_MS });
  assert.equal(batches.length, 1);
  const pairs = JSON.parse(String((batches[0]?.[0] as { values: unknown[] }).values[0])) as unknown[][];
  assert.equal(pairs.length, 2);
  assert.ok(result.rowsWritten >= 5, "search writes count against the budget");
});

// ------------------------------------------------------ the count law

test("counts add up: imported + listed as missing = posts in the bundle", async () => {
  const { env, jobId } = await setup();
  await writeMembers(env, jobId, [member("m3", "Gone", { anonymise: true })], { nowMs: NOW_MS });
  const bundle = [
    post("t1"),
    post("r1", { topicId: "t1" }),
    post("x1", { authorId: "unknown-member" }),
    post("x2", { body: "" }),
    post("r2", { topicId: "t1", authorId: "m3", images: [image("i", "png:5"), image("bad", "fail")] }),
    post("r3", { topicId: "x1", replyToId: "x1" }),
  ];
  await recordMissing(env, jobId, [{ kind: "sticker", reason: "sticker", sourceId: "s1", place: "General Chat" }], { nowMs: NOW_MS });
  await writePosts(env, jobId, bundle, fetchImage, { nowMs: NOW_MS });
  const report = await importReport(env.FORUM_DB, jobId);
  assert.equal(report.posts + (report.missingByKind.post ?? 0), bundle.length);
  assert.equal(report.missingByReason.sticker, 1);
  assert.equal(report.missingByReason.image_fetch_failed, 1);
  const csv = await missingCsv(env.FORUM_DB, jobId);
  const lines = csv.trim().split("\n");
  assert.equal(lines[0], "kind,reason,source_id,place,detail");
  assert.equal(lines.length, 1 + report.missingTotal);
  assert.ok(!csv.includes("post x2") && !csv.includes("post t1"), "never message text");
});

test("CSV cells are quoted and can't run as formulas", () => {
  assert.equal(csvCell("plain"), "plain");
  assert.equal(csvCell('a "b", c'), '"a ""b"", c"');
  assert.equal(csvCell("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(csvCell("@x"), "'@x");
});

test("a post the old forum dated 1970 stays there instead of jumping to today", async () => {
  const { env, jobId } = await setup();
  await writePosts(env, jobId, [post("old", { createdAt: 0 }), post("odd", { createdAt: -5 })], fetchImage, { nowMs: NOW_MS });
  assert.equal(postFor(env, jobId, "old").created_at, 0);
  assert.equal(postFor(env, jobId, "old").last_activity_at, 0);
  assert.equal(postFor(env, jobId, "odd").created_at, Math.floor(NOW_MS / 1000));
});
