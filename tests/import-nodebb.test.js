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

// Asking a NodeBB forum as a visitor, the scan of its boards and reading its
// topics, against a pretend forum with made-up posts. The whole import is in
// import-nodebb-jobs.test.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { forumAddress, nodebbClient } from "../api/import/nodebb/client.js";
import { newImportCursor, readTopics } from "../api/import/nodebb/posts.js";
import { newScanCursor, scanNodebb } from "../api/import/nodebb/scan.js";
import { RequestsSpent } from "../api/import/source.js";
import { BASE, fakeNodebb, loadFixture, readablePids } from "./fixtures/import-nodebb/fake-nodebb.js";

const START = 1_767_225_600;
const CONFIG = "/api/config";
const stored = (value) => JSON.parse(JSON.stringify(value)); // the job row keeps it as text

function connect(fake, cap = 40, fetch = fake.fetchImpl) {
  const sleeps = [];
  const tick = { requests: { used: 0, cap }, fetch, sleep: async (ms) => { sleeps.push(ms); }, forumUrl: "https://forum.example.invalid", job: { settings: { oldSiteUrl: BASE } } };
  return { client: nodebbClient(tick, cap), sleeps };
}

async function scanAll(fake, cap) {
  let cursor = newScanCursor(BASE);
  const found = { units: [], placeMissing: [] };
  for (let ticks = 1; ticks < 200; ticks += 1) {
    const result = await scanNodebb(connect(fake, cap).client, cursor);
    assert.equal(result.error, undefined);
    assert.deepEqual([result.cursor.plan.units, result.cursor.plan.placeMissing], [[], []], "topics are kept apart from the cursor");
    found.units.push(...result.found.units);
    found.placeMissing.push(...result.found.missing);
    cursor = stored(result.cursor);
    if (cursor.phase === "done") return { plan: { ...cursor.plan, ...found }, summary: result.summary, ticks };
  }
  throw new Error("the scan never finished");
}

async function readAll(fake, plan, cap) {
  const batches = [];
  let cursor = newImportCursor();
  for (let ticks = 1; ticks < 500; ticks += 1) {
    const result = await readTopics(connect(fake, cap).client, plan, cursor, async (batch) => { batches.push(batch); });
    assert.equal(result.error, undefined);
    cursor = stored(result.cursor);
    if (cursor.done) return { batches, posts: batches.flatMap(({ posts }) => posts), missing: batches.flatMap(({ missing }) => missing), members: batches.flatMap(({ members }) => members), ticks };
  }
  throw new Error("reading never finished");
}

async function scanned(change = () => {}) {
  const fixture = loadFixture();
  const { plan } = await scanAll(fakeNodebb(fixture));
  const fake = fakeNodebb(fixture);
  change(fake);
  return { fixture, plan, fake };
}
const byId = (items) => Object.fromEntries(items.map((item) => [item.sourceId, item]));

test("the owner's address: https and a real domain, folder kept", () => {
  assert.equal(forumAddress(" https://forum.example.invalid/community/ "), "https://forum.example.invalid/community");
  assert.equal(forumAddress("https://forum.example.invalid"), "https://forum.example.invalid");
  for (const bad of ["http://forum.example.invalid", "https://u:p@forum.example.invalid", "https://localhost", "https://127.0.0.1", "https://[::1]", "ftp://x.invalid", "not a url", "https://intranet"]) {
    assert.equal(forumAddress(bad), null, bad);
  }
});

test("asks as a visitor, and says who it is", async () => {
  const fake = fakeNodebb(loadFixture());
  await connect(fake).client.get(CONFIG);
  assert.deepEqual([fake.lastHeaders.Authorization, fake.lastHeaders.Accept], [undefined, "application/json"]);
  assert.match(fake.lastHeaders["User-Agent"], /^WemposForumImporter\/1 \(\+https:\/\/forum\.example\.invalid;/);
});

test("sleeps through one short slow-down, and gives up on a long or a second one", async () => {
  const slowDown = (seconds) => ({ status: 429, headers: { "retry-after": seconds } });
  const fake = fakeNodebb(loadFixture());
  const { client, sleeps } = connect(fake);
  fake.queue.push(slowDown("1"));
  assert.equal((await client.get(CONFIG)).siteTitle, "Waffle Guild");
  assert.deepEqual(sleeps, [1000]);
  for (const queue of [[slowDown("60")], [slowDown("0"), slowDown("0")]]) {
    fake.queue.push(...queue);
    await assert.rejects(connect(fake).client.get(CONFIG), { code: "rate_limited" });
    assert.equal(fake.queue.length, 0);
  }
});

test("other refusals have a code and are never asked again", async () => {
  const refusals = [[401, "not_allowed"], [403, "not_allowed"], [404, "not_found"], [502, "forum_down"], [400, "invalid_request"], [200, "not_nodebb", { "content-type": "text/html" }]];
  for (const [status, code, headers = {}] of refusals) {
    const fake = fakeNodebb(loadFixture());
    fake.queue.push({ status, headers });
    await assert.rejects(connect(fake).client.get(CONFIG), { code });
    assert.equal(fake.calls.length, 1);
  }
  await assert.rejects(connect(null, 40, async () => { throw new TypeError("boom"); }).client.get(CONFIG), { code: "forum_down" });
});

test("stops when this tick's requests are spent", async () => {
  const { client } = connect(fakeNodebb(loadFixture()), 1);
  await client.get(CONFIG);
  await assert.rejects(client.get(CONFIG), RequestsSpent);
});

test("the scan: boards a visitor may read are places, the rest is listed", async () => {
  const fake = fakeNodebb(loadFixture());
  const { plan, summary } = await scanAll(fake);
  assert.equal(plan.communityName, "Waffle Guild");
  assert.deepEqual(plan.places.map(({ sourceId, name, kind, category }) => [sourceId, name, kind, category]), [
    ["1", "Announcements", "announcements", undefined], ["5", "Old News Archive", "announcements", "Announcements"], ["2", "General", "forum", undefined],
  ]);
  assert.deepEqual(plan.placeMissing.map(({ kind, reason, sourceId }) => [kind, reason, sourceId]), [["post", "unsupported", "topic:12"], ["place", "private_place", "3"], ["place", "private_place", "6"]]);
  assert.deepEqual(plan.units.map(({ tid }) => tid).toSorted(), [10, 11, 13, 20, 30], "each topic once");
  const pinned = plan.units.find(({ tid }) => tid === 10);
  assert.deepEqual([pinned.pinned, pinned.slug], [true, "10/welcome-thread"]);
  assert.deepEqual(plan.units.filter(({ locked }) => locked).map(({ tid }) => tid), [10]);
  assert.deepEqual([summary.source, summary.posts, summary.missing.private_place, summary.missing.unsupported], ["nodebb", 14, 2, 1]);
  assert.ok(!fake.calls.some((path) => /^\/api\/(category\/4|topic\/)/.test(path)), "no link board, and no posts yet");
  assert.deepEqual(fake.calls.filter((path) => path.startsWith("/api/category/2/")), [1, 2].map((page) => `/api/category/2/general?page=${page}&sort=recently_created`));
});

test("one request a tick finds the same as one long tick", async () => {
  const slow = await scanAll(fakeNodebb(loadFixture()), 1);
  const quick = await scanAll(fakeNodebb(loadFixture()));
  assert.ok(slow.ticks > 5);
  assert.equal(quick.ticks, 1);
  assert.deepEqual(slow.plan, quick.plan);
});

test("a topic that slides onto the next page during the scan is found once", async () => {
  const fixture = loadFixture();
  const fake = fakeNodebb(fixture);
  fake.fetchImpl = ((ask) => async (url, init) => {
    const answer = await ask(url, init);
    if (fake.calls.at(-1).startsWith("/api/category/2/general?page=1")) fixture.topics[2].unshift({ ...fixture.topics[2][0], tid: 99, slug: "99/brand-new" });
    return answer;
  })(fake.fetchImpl);
  const { plan } = await scanAll(fake, 1);
  const tids = plan.units.map(({ tid }) => tid);
  assert.equal(new Set(tids).size, tids.length);
  for (const tid of [10, 11, 13]) assert.ok(tids.includes(tid), `topic ${tid}`);
});

test("a long slow-down keeps the scan where it was", async () => {
  const fake = fakeNodebb(loadFixture());
  const { cursor } = await scanNodebb(connect(fake, 2).client, newScanCursor(BASE));
  fake.queue.push({ status: 429, headers: { "retry-after": "120" } });
  const limited = await scanNodebb(connect(fake).client, cursor);
  assert.equal(limited.error.code, "rate_limited");
  assert.deepEqual(limited.cursor, cursor);
});

test("every readable post comes once, or is listed once", async () => {
  const { fixture, plan, fake } = await scanned((forum) => { forum.repeatMainPost = true; });
  const { posts, missing } = await readAll(fake, plan);
  const lost = missing.filter(({ kind, sourceId }) => kind === "post" && !sourceId.startsWith("topic:")).map(({ sourceId }) => sourceId);
  assert.deepEqual([...posts.map(({ sourceId }) => sourceId), ...lost].toSorted(), readablePids(fixture).toSorted());
  assert.deepEqual(lost.toSorted(), ["114", "130"]);
  assert.ok(fake.calls.includes("/api/topic/11/best-syrup?page=3&sort=oldest_to_newest"));
});

test("titles, replies, dates, pins, likes and pictures", async () => {
  const { plan, fake } = await scanned();
  const { posts, missing } = await readAll(fake, plan);
  const post = byId(posts);
  assert.deepEqual([post[110].topicId, post[110].body, post[110].createdAt, post[110].sourceTopicId], [null, "**Best syrup?**\n\nWhich syrup is best?", START + 1200, "11"]);
  assert.deepEqual([post[111].topicId, post[111].replyToId, post[111].body], ["110", "110", "> @butter: Which syrup is best?\n\nMaple, obviously."]);
  assert.deepEqual(post[111].reactions, [{ emoji: "\u{1F44D}", count: 3 }]);
  assert.equal(post[112].editedAt, START + 1800);
  assert.deepEqual([post[100].pinned, post[100].body], [true, "**Welcome thread**\n\nSay hi \u{1F44B}"]);
  assert.deepEqual([post[102].replyToId, post[102].body], ["101", "- hello\n- there"]);
  assert.deepEqual([post[200].placeId, post[300].body], ["1", "**Pancake era**\n\n```js\nlet x = 1 < 2;\n```"]);
  const jar = `${BASE}/assets/uploads/files/1767-jar.png`;
  assert.deepEqual(post[112].images, [{ sourceId: "112:img1", url: jar, filename: "1767-jar.png", size: 0, contentType: "image/png" }]);
  assert.deepEqual([post[112].body, post[113].body], ["Look:", "[far away](https://pics.example.invalid/far.gif)"]);
  assert.deepEqual(byId(missing)[113], { kind: "image", reason: "unsupported", sourceId: "113", place: "General", detail: "https://pics.example.invalid/far.gif" });
});

test("without its first post a topic starts with the next one", async () => {
  const { plan, fake } = await scanned();
  const { posts, missing, members } = await readAll(fake, plan, 1);
  const post = byId(posts);
  assert.deepEqual([post[131].topicId, post[131].body], [null, "**Lost first post**\n\nfirst one got deleted"]);
  assert.deepEqual([post[132].topicId, post[132].authorId], ["131", "guest"], "also on the next page");
  assert.deepEqual(byId(missing)[130], { kind: "post", reason: "unsupported", sourceId: "130", place: "General", detail: "hidden on old forum" });
  assert.equal(byId(members).guest.displayName, "Guest");
  assert.deepEqual(byId(members)[1], { sourceId: "1", displayName: "Maple Syrup", sourceUsername: "syrup" });
});

test("one request a tick reads the same as one long tick, boards first and once", async () => {
  const { fixture, plan, fake } = await scanned();
  const slow = await readAll(fake, plan, 1);
  const quick = await readAll(fakeNodebb(fixture), plan);
  assert.deepEqual([quick.ticks, slow.ticks], [1, 9]);
  assert.deepEqual([slow.posts, slow.missing], [quick.posts, quick.missing]);
  assert.deepEqual(slow.batches.flatMap(({ places }, index) => places.map(({ sourceId }) => [index, sourceId])), [[0, "1"], [0, "5"], [0, "2"]]);
});

test("a slow-down or a broken write keeps the page to read again", async () => {
  const { plan, fake } = await scanned();
  const seen = [];
  const keep = async ({ posts }) => { seen.push(...posts.map(({ sourceId }) => sourceId)); };
  const first = await readTopics(connect(fake, 3).client, plan, newImportCursor(), keep);
  fake.queue.push({ status: 429, headers: { "retry-after": "300" } });
  const limited = await readTopics(connect(fake).client, plan, first.cursor, keep);
  assert.equal(limited.error.code, "rate_limited");
  assert.deepEqual(limited.cursor, first.cursor);
  const full = await readTopics(connect(fake).client, plan, first.cursor, async () => { throw new Error("db full"); });
  assert.equal(full.error.message, "db full");
  assert.deepEqual(full.cursor, first.cursor);
  assert.equal((await readTopics(connect(fake).client, plan, first.cursor, keep)).cursor.done, true);
  assert.equal(new Set(seen).size, seen.length);
  assert.equal(seen.length, 12);
});

test("a topic deleted after the scan is listed, the rest still comes", async () => {
  const { plan, fake } = await scanned((forum) => { forum.gone.add(11); });
  const { posts, missing } = await readAll(fake, plan);
  assert.equal(byId(missing)["topic:11"].detail, "topic gone during import");
  assert.ok(byId(posts)[100]);
  assert.equal(byId(posts)[110], undefined);
});
