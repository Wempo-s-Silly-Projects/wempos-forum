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

// Asking Discord, and the scan of a server, against a pretend Discord with
// made-up messages. The whole import is in import-jobs.test.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { discordClient } from "../api/import/discord/client.js";
import { everyoneCanSee, newScanCursor, scanDiscord } from "../api/import/discord/scan.js";
import { RequestsSpent } from "../api/import/source.js";
import { fakeDiscord, loadFixture } from "./fixtures/import-discord/fake-discord.js";
import { all, call, makeEnv, seedUser, session, tickUntil } from "./helpers/import.js";

const GUILD = "100000000000000000";
const GUILD_PATH = `/guilds/${GUILD}`;
const TOKEN = "made-up-token";
const EPOCH = 1_420_070_400_000n;
const START = Date.UTC(2026, 0, 1);
const MINUTE = 60_000;

function connect(fake, cap = 40) {
  const sleeps = [];
  const tick = { requests: { used: 0, cap }, fetch: fake.fetchImpl, sleep: async (ms) => { sleeps.push(ms); }, forumUrl: "https://forum.example.invalid" };
  return { client: discordClient(tick, TOKEN), tick, sleeps };
}
const scanOnce = (fake, cursor = newScanCursor(GUILD), cap = 40) => scanDiscord(connect(fake, cap).client, cursor);

test("a place is public when @everyone may see it", () => {
  const sees = (base, ...overwrites) => everyoneCanSee(GUILD, base, { permission_overwrites: overwrites.map(([id, allow, deny]) => ({ id, type: 0, allow, deny })) });
  assert.equal(sees("1024"), true);
  assert.equal(sees("0"), false);
  assert.equal(sees("1024", [GUILD, "0", "1024"]), false);
  assert.equal(sees("0", [GUILD, "1024", "0"]), true);
  assert.equal(sees("1024", [GUILD, "0", "1024"], ["200", "1024", "0"]), false, "another role may, visitors may not");
  assert.equal(sees("8", [GUILD, "0", "1024"]), true, "everyone is an administrator");
});

test("says who it is", async () => {
  const fake = fakeDiscord(loadFixture());
  await connect(fake).client.get(GUILD_PATH);
  assert.equal(fake.lastHeaders.Authorization, `Bot ${TOKEN}`);
  assert.equal(fake.lastHeaders["User-Agent"], "DiscordBot (https://forum.example.invalid, 1)");
});

test("sleeps through one short slow-down, and gives up on a long or a second one", async () => {
  const fake = fakeDiscord(loadFixture());
  const { client, sleeps, tick } = connect(fake);
  fake.queue.push({ status: 429, body: { retry_after: 0.5 } });
  assert.equal((await client.get(GUILD_PATH)).name, "Pancake Club");
  assert.deepEqual([sleeps, tick.requests.used], [[500], 2]);
  fake.queue.push({ status: 429, headers: { "retry-after": "30" } });
  await assert.rejects(connect(fake).client.get(GUILD_PATH), { code: "rate_limited" });
  fake.queue.push({ status: 429, body: { retry_after: 0.1 } }, { status: 429, body: { retry_after: 0.1 } });
  await assert.rejects(connect(fake).client.get(GUILD_PATH), { code: "rate_limited" });
});

test("waits before the next request when none are left", async () => {
  const fake = fakeDiscord(loadFixture());
  fake.queue.push({ status: 200, body: {}, headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset-after": "1.25" } });
  const { client, sleeps } = connect(fake);
  await client.get(GUILD_PATH);
  assert.deepEqual(sleeps, []);
  await client.get(GUILD_PATH);
  assert.deepEqual(sleeps, [1250]);
});

test("other refusals have a code, are never asked again and never show the token", async () => {
  for (const [status, code] of [[401, "bad_token"], [403, "missing_permission"], [502, "discord_down"], [400, "invalid_request"], [404, "not_found"]]) {
    const fake = fakeDiscord(loadFixture());
    fake.queue.push({ status });
    await assert.rejects(connect(fake).client.get(GUILD_PATH), (error) => error.code === code && !String(error).includes(TOKEN));
    assert.equal(fake.calls.length, 1);
  }
});

test("stops when this tick's requests are spent", async () => {
  const fake = fakeDiscord(loadFixture());
  const { client } = connect(fake, 1);
  await client.get(GUILD_PATH);
  await assert.rejects(client.get(GUILD_PATH), RequestsSpent);
  assert.equal(fake.calls.length, 1);
});

test("the scan finds public places and threads, and never reads a private one", async () => {
  const fake = fakeDiscord(loadFixture());
  const { cursor: { plan }, error } = await scanOnce(fake);
  assert.equal(error, undefined);
  assert.equal(plan.communityName, "Pancake Club");
  assert.deepEqual(plan.places.map(({ sourceId, kind, category }) => [sourceId, kind, category]), [["301", "chat", "Chatter"], ["303", "announcements", undefined], ["304", "forum", undefined]]);
  assert.deepEqual(plan.placeMissing.map(({ reason, sourceId }) => `${reason}:${sourceId}`).toSorted(), ["private_place:302", "private_place:402", "voice_or_call:305"]);
  const units = plan.units.map(({ id }) => id);
  assert.ok(units.includes("401"));
  for (const id of ["402", "403", "304"]) assert.ok(!units.includes(id), id);
  assert.equal(plan.units.filter(({ placeId }) => placeId === "304").length, 4, "one open and three archived threads, over two pages");
  assert.deepEqual(plan.units.filter(({ isLocked }) => isLocked).map(({ name }) => name), ["old post a"], "archived alone isn't locked");
  assert.equal(fake.calls.filter((path) => path.startsWith("/channels/304/threads/archived/")).length, 2);
  assert.ok(!fake.calls.some((path) => /\/channels\/(302|402|403)\//.test(path)));
});

test("the scan counts what comes and what won't", async () => {
  const { summary } = await scanOnce(fakeDiscord(loadFixture()));
  assert.deepEqual(summary.places.find(({ sourceId }) => sourceId === "301"), { sourceId: "301", name: "general", posts: 11, images: 1, imageBytes: 2048 });
  assert.deepEqual([summary.source, summary.posts, summary.members], ["discord", 17, 4]);
  const lost = Object.fromEntries(Object.entries(summary.missing).filter(([, count]) => count));
  assert.deepEqual(lost, { file_not_image: 1, sticker: 1, custom_emoji_reaction: 1, embed: 2, poll: 1, voice_or_call: 1, system_message: 1, private_place: 2 });
});

test("two requests a tick find the same as one long tick", async () => {
  const fake = fakeDiscord(loadFixture());
  let cursor = newScanCursor(GUILD);
  let ticks = 0;
  for (; cursor.phase !== "done" && ticks < 100; ticks += 1) cursor = JSON.parse(JSON.stringify((await scanOnce(fake, cursor, 2)).cursor));
  assert.ok(ticks > 3);
  assert.deepEqual(cursor, (await scanOnce(fakeDiscord(loadFixture()))).cursor);
});

test("a refusal keeps the scan where it was", async () => {
  const fake = fakeDiscord(loadFixture());
  const { cursor } = await scanOnce(fake, undefined, 3);
  assert.equal(cursor.phase, "active_threads");
  fake.queue.push({ status: 403 });
  const refused = await scanOnce(fake, cursor);
  assert.equal(refused.error.code, "missing_permission");
  assert.deepEqual(refused.cursor, cursor);
});

/** 250 messages a minute apart, with seven silent hours before number 100 (a page's first) and 170. */
function longChannel() {
  const fixture = loadFixture();
  let at = START;
  const messages = Array.from({ length: 250 }, (_, index) => {
    at += [100, 170].includes(index) ? 420 * MINUTE : MINUTE;
    return { id: ((BigInt(at) - EPOCH) << 22n).toString(), channel_id: "301", type: 0, author: { id: "111", username: "alice.w" }, content: `message ${index}`, timestamp: new Date(at).toISOString() };
  });
  return { fixture: { ...fixture, messages: { ...fixture.messages, 301: messages } }, ids: messages.map(({ id }) => id) };
}

async function importedTopics(fixture, requestCap) {
  const env = makeEnv();
  const owner = await session(env, seedUser(env, { username: "owner", role: "admin" }));
  const { fetchImpl } = fakeDiscord(fixture);
  const fetch = async (url, init) => (new URL(url).hostname === "discord.com" ? fetchImpl(url, init) : new Response("no", { status: 404 }));
  const post = (path, body) => call(env, `/api/admin/import/${path}`, { method: "POST", as: owner, body });
  const started = await post("discord/start", {
    token: "x".repeat(60), guildId: GUILD, gapHours: 6, optOut: "", optOutPolicy: "anonymise", consent: { ownerOfServer: true, membersTold: true, noPrivate: true },
  });
  assert.equal(started.status, 201);
  const ticks = await tickUntil(env, "scanned", fetch, { requestCap });
  await post("go", {});
  await tickUntil(env, "done", fetch, { requestCap });
  const topics = all(env, "SELECT i.source_id AS id, r.source_id AS topic FROM import_posts i JOIN posts p ON p.id = i.post_id JOIN import_posts r ON r.post_id = COALESCE(p.parent_id, p.id)");
  return { ticks, topicOf: Object.fromEntries(topics.map(({ id, topic }) => [id, topic])) };
}

test("topics come out the same however few requests a tick makes", async () => {
  const { fixture, ids } = longChannel();
  const quick = await importedTopics(fixture, 45);
  const slow = await importedTopics(fixture, 2);
  assert.ok(slow.ticks > quick.ticks);
  assert.deepEqual(slow.topicOf, quick.topicOf);
  const roots = [[0, 0], [99, 0], [100, 100], [101, 100], [169, 100], [170, 170], [249, 170]];
  for (const [index, root] of roots) assert.equal(quick.topicOf[ids[index]], ids[root], `message ${index}`);
});
