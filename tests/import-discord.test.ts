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

// Discord reader (api/import/discord): REST client, resumable scan and
// resumable import, against a FAKE Discord serving made-up fixtures
// (tests/fixtures/import-discord). No network, no real community data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ImportPost, MissingItem } from '../api/import/bundle.ts';
import { BudgetSpent, DiscordClient, DiscordError } from '../api/import/discord/client.ts';
import { type ImportBatch, type ImportCursor, importStep, newImportCursor, type ImportOptions } from '../api/import/discord/import.ts';
import { everyoneCanView, type ImportPlan, newScanCursor, type ScanCursor, scanStep } from '../api/import/discord/scan.ts';
import type { DiscordMessage } from '../api/import/discord/types.ts';
import { type FakeDiscord, fakeDiscord, type Fixture, loadFixture } from './fixtures/import-discord/fake-discord.ts';

const G = '100000000000000000';
const EPOCH = 1420070400000n;
const T0 = 1767225600000; // 2026-01-01T00:00:00Z
const MIN = 60_000;
const HOUR = 3_600_000;

function client(fake: FakeDiscord, extra: { requestCap?: number; sleeps?: number[]; maxWaitMs?: number } = {}): DiscordClient {
  const sleeps = extra.sleeps ?? [];
  return new DiscordClient({
    token: 'fake-token',
    fetchImpl: fake.fetchImpl,
    forumUrl: 'https://forum.example.invalid',
    sleep: async (ms) => { sleeps.push(ms); },
    ...(extra.requestCap !== undefined ? { requestCap: extra.requestCap } : {}),
    ...(extra.maxWaitMs !== undefined ? { maxWaitMs: extra.maxWaitMs } : {}),
  });
}

async function fullScan(fx: Fixture): Promise<{ fake: FakeDiscord; cursor: ScanCursor }> {
  const fake = fakeDiscord(fx);
  const r = await scanStep(client(fake), newScanCursor(G));
  assert.equal(r.error, undefined);
  assert.equal(r.done, true);
  return { fake, cursor: r.cursor };
}

async function fullImport(fake: FakeDiscord, plan: ImportPlan, cap: number, options: ImportOptions = {}): Promise<{ batches: ImportBatch[]; ticks: number }> {
  const batches: ImportBatch[] = [];
  let cursor: ImportCursor = newImportCursor();
  let ticks = 0;
  for (; ticks < 500; ticks += 1) {
    const r = await importStep(client(fake, { requestCap: cap }), plan, cursor, async (b) => { batches.push(b); }, options);
    assert.equal(r.error, undefined);
    cursor = JSON.parse(JSON.stringify(r.cursor)) as ImportCursor; // the cron stores it as JSON
    if (r.done) break;
  }
  return { batches, ticks: ticks + 1 };
}

function snowflake(ms: number, seq = 0): string {
  return ((BigInt(ms) - EPOCH) << 22n | BigInt(seq)).toString();
}

// ---- visibility -----------------------------------------------------------

test('everyoneCanView: base permission, @everyone deny/allow overwrite, admin', () => {
  const view = '1024';
  const chan = (overwrites: { id: string; type: number; allow: string; deny: string }[]) => ({ id: '1', type: 0, permission_overwrites: overwrites });
  assert.equal(everyoneCanView(G, view, chan([])), true);
  assert.equal(everyoneCanView(G, '0', chan([])), false);
  assert.equal(everyoneCanView(G, view, chan([{ id: G, type: 0, allow: '0', deny: '1024' }])), false);
  assert.equal(everyoneCanView(G, '0', chan([{ id: G, type: 0, allow: '1024', deny: '0' }])), true);
  // Another role's allow doesn't make it public.
  assert.equal(everyoneCanView(G, view, chan([{ id: G, type: 0, allow: '0', deny: '1024' }, { id: '200', type: 0, allow: '1024', deny: '0' }])), false);
  assert.equal(everyoneCanView(G, '8', chan([{ id: G, type: 0, allow: '0', deny: '1024' }])), true);
});

// ---- client ---------------------------------------------------------------

test('client sends Bot auth and the DiscordBot User-Agent', async () => {
  const fake = fakeDiscord(loadFixture());
  await client(fake).get(`/guilds/${G}`);
  assert.equal(fake.lastHeaders.Authorization, 'Bot fake-token');
  assert.equal(fake.lastHeaders['User-Agent'], 'DiscordBot (https://forum.example.invalid, 1)');
});

test('client sleeps through a short 429 and retries once', async () => {
  const fake = fakeDiscord(loadFixture());
  fake.queue.push({ status: 429, body: { retry_after: 0.5, global: false } });
  const sleeps: number[] = [];
  const c = client(fake, { sleeps });
  const guild = (await c.get(`/guilds/${G}`)) as { name: string };
  assert.equal(guild.name, 'Pancake Club');
  assert.deepEqual(sleeps, [500]);
  assert.equal(c.requestsUsed, 2);
});

test('client gives up the tick on a long 429 or a second 429', async () => {
  const fake = fakeDiscord(loadFixture());
  fake.queue.push({ status: 429, body: {}, headers: { 'retry-after': '30' } });
  await assert.rejects(client(fake).get(`/guilds/${G}`), (e) => e instanceof DiscordError && e.code === 'rate_limited' && e.retryAfterMs === 30_000);
  fake.queue.push({ status: 429, body: { retry_after: 0.1 } }, { status: 429, body: { retry_after: 0.1 } });
  await assert.rejects(client(fake).get(`/guilds/${G}`), (e) => e instanceof DiscordError && e.code === 'rate_limited');
});

test('client waits when the bucket says 0 remaining', async () => {
  const fake = fakeDiscord(loadFixture());
  fake.queue.push({ status: 200, body: { id: G, name: 'x' }, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset-after': '1.25' } });
  const sleeps: number[] = [];
  const c = client(fake, { sleeps });
  await c.get(`/guilds/${G}`);
  await c.get(`/guilds/${G}`);
  assert.deepEqual(sleeps, [1250]);
});

test('client maps 401/403/5xx/400 to typed errors and never retries them', async () => {
  const cases: [number, string][] = [[401, 'bad_token'], [403, 'missing_permission'], [502, 'discord_down'], [400, 'invalid_request'], [404, 'not_found']];
  for (const [status, code] of cases) {
    const fake = fakeDiscord(loadFixture());
    fake.queue.push({ status, body: { message: 'no' } });
    await assert.rejects(client(fake).get(`/guilds/${G}`), (e) => e instanceof DiscordError && e.code === code && !e.message.includes('fake-token'));
    assert.equal(fake.calls.length, 1, `${status} must not be retried`);
  }
});

test('client stops at its per-tick request cap', async () => {
  const fake = fakeDiscord(loadFixture());
  const c = client(fake, { requestCap: 2 });
  await c.get(`/guilds/${G}`);
  await c.get(`/guilds/${G}`);
  await assert.rejects(c.get(`/guilds/${G}`), (e) => e instanceof BudgetSpent);
  assert.equal(fake.calls.length, 2);
});

test('default cap stays under the free plan 50 subrequests', async () => {
  const fake = fakeDiscord(loadFixture());
  const c = client(fake);
  assert.ok(c.requestsLeft <= 40);
});

// ---- scan -----------------------------------------------------------------

test('scan: public places, private never read, threads and forum posts found', async () => {
  const fx = loadFixture();
  const { fake, cursor } = await fullScan(fx);
  const plan = cursor.plan;
  assert.equal(plan.communityName, 'Pancake Club');
  assert.deepEqual(plan.places.map((p) => [p.sourceId, p.kind, p.category ?? null]), [
    ['301', 'chat', 'Chatter'], ['303', 'announcements', null], ['304', 'forum', null],
  ]);
  const missing = plan.placeMissing.map((m) => `${m.reason}:${m.sourceId}`).sort();
  assert.deepEqual(missing, ['private_place:302', 'private_place:402', 'voice_or_call:305']);
  const units = plan.units.map((u) => u.id);
  assert.ok(units.includes('401'), 'public thread of a public channel');
  assert.ok(!units.includes('402') && !units.includes('403'), 'private thread / thread of a private channel');
  assert.ok(!units.includes('304'), 'forum channel itself holds no messages');
  assert.equal(plan.units.filter((u) => u.placeId === '304').length, 4, 'forum posts are threads (1 active + 3 archived)');
  for (const call of fake.calls) {
    assert.ok(!/\/channels\/(302|402|403)\//.test(call), `never read a private place: ${call}`);
  }
});

test('scan: archived threads are paged with before= until has_more is false', async () => {
  const { fake } = await fullScan(loadFixture());
  const archivedCalls = fake.calls.filter((c) => c.startsWith('/channels/304/threads/archived/public'));
  assert.equal(archivedCalls.length, 2);
  assert.ok(!archivedCalls[0]?.includes('before='));
  assert.ok(archivedCalls[1]?.includes('before='));
});

test('scan summary counts messages, images and what will be missing', async () => {
  const { cursor } = await fullScan(loadFixture());
  const r = await scanStep(client(fakeDiscord(loadFixture())), cursor);
  const s = r.summary;
  assert.equal(s.source, 'discord');
  const general = s.places.find((p) => p.sourceId === '301');
  // 9 channel messages + 2 thread messages (the type-21 starter echo is not counted).
  assert.equal(general?.posts, 11);
  assert.equal(general?.images, 1);
  assert.equal(general?.imageBytes, 2048);
  assert.equal(s.places.find((p) => p.sourceId === '304')?.posts, 5);
  assert.equal(s.posts, 17);
  assert.equal(s.missing.private_place, 2);
  assert.equal(s.missing.voice_or_call, 1);
  assert.equal(s.missing.system_message, 1);
  assert.equal(s.missing.file_not_image, 1);
  assert.equal(s.missing.embed, 2);
  assert.equal(s.missing.sticker, 1);
  assert.equal(s.missing.poll, 1);
  assert.equal(s.missing.custom_emoji_reaction, 1);
  assert.equal(s.members, 4);
});

test('scan resumes across ticks: a 2-request cap ends with the same plan', async () => {
  const fx = loadFixture();
  const { cursor: once } = await fullScan(fx);
  const fake = fakeDiscord(fx);
  let cursor = newScanCursor(G);
  let ticks = 0;
  for (; ticks < 100; ticks += 1) {
    const r = await scanStep(client(fake, { requestCap: 2 }), cursor);
    assert.equal(r.error, undefined);
    cursor = JSON.parse(JSON.stringify(r.cursor)) as ScanCursor;
    if (r.done) break;
  }
  assert.ok(ticks > 3, 'needed several ticks');
  assert.deepEqual(cursor.plan, once.plan);
  assert.deepEqual(cursor.stats, once.stats);
});

test('scan stops with bad_token / missing_permission and keeps its progress', async () => {
  const fx = loadFixture();
  const fake = fakeDiscord(fx);
  fake.queue.push({ status: 401 });
  const r1 = await scanStep(client(fake), newScanCursor(G));
  assert.equal(r1.error?.code, 'bad_token');
  assert.equal(r1.done, false);
  assert.equal(r1.cursor.phase, 'guild');

  const fake2 = fakeDiscord(fx);
  const c2 = client(fake2, { requestCap: 3 });
  const partial = await scanStep(c2, newScanCursor(G));
  assert.equal(partial.cursor.phase, 'active_threads');
  fake2.queue.push({ status: 403 });
  const r2 = await scanStep(client(fake2), partial.cursor);
  assert.equal(r2.error?.code, 'missing_permission');
  assert.equal(r2.cursor.phase, 'active_threads', 'cursor not advanced past the refused step');
  assert.equal(partial.cursor.phase, 'active_threads', 'input cursor not mutated');
});

// ---- import ---------------------------------------------------------------

function allPosts(batches: ImportBatch[]): ImportPost[] {
  return batches.flatMap((b) => b.posts);
}
function allMissing(batches: ImportBatch[]): MissingItem[] {
  return batches.flatMap((b) => b.missing);
}

test('import: every message of every public place is a post, a post-missing, or a thread-starter echo', async () => {
  const fx = loadFixture();
  const { fake, cursor } = await fullScan(fx);
  const { batches } = await fullImport(fake, cursor.plan, 40);
  const posts = allPosts(batches);
  const missing = allMissing(batches);
  const postIds = posts.map((p) => p.sourceId);
  assert.equal(new Set(postIds).size, postIds.length, 'no post twice');
  const missingPostIds = missing.filter((m) => m.kind === 'post').map((m) => m.sourceId);
  for (const unit of cursor.plan.units) {
    for (const m of fx.messages[unit.id] ?? []) {
      const asPost = postIds.filter((id) => id === m.id).length;
      const asMissing = missingPostIds.filter((id) => id === m.id).length;
      if (m.type === 21) assert.equal(asPost + asMissing, 0, `starter echo ${m.id}`);
      else assert.equal(asPost + asMissing, 1, `message ${m.id} accounted exactly once`);
    }
  }
  assert.ok(!posts.some((p) => p.body.includes('must never be read')), 'nothing from a private place');
  assert.equal(batches[0]?.places.length, 3, 'first batch carries the places');
  assert.deepEqual(batches[0]?.missing.map((m) => m.reason).sort(), ['private_place', 'private_place', 'voice_or_call']);
});

test('import: threads are one topic each; chat splits on a 6 hour gap', async () => {
  const fx = loadFixture();
  const { fake, cursor } = await fullScan(fx);
  const posts = allPosts((await fullImport(fake, cursor.plan, 40)).batches);
  const general = fx.messages['301'] ?? [];
  const byId = new Map(posts.map((p) => [p.sourceId, p]));
  const first = byId.get(general[0]?.id ?? '');
  assert.equal(first?.topicId, null);
  assert.equal(byId.get(general[1]?.id ?? '')?.topicId, first?.sourceId);
  assert.equal(byId.get(general[1]?.id ?? '')?.replyToId, first?.sourceId);
  assert.equal(byId.get(general[3]?.id ?? '')?.topicId, null, '7h later starts a new topic');
  assert.equal(byId.get(general[5]?.id ?? '')?.topicId, general[3]?.id);
  // Thread 401: 23h gap inside, still one topic.
  const thread = fx.messages['401'] ?? [];
  assert.equal(byId.get(thread[1]?.id ?? '')?.topicId, null);
  assert.equal(byId.get(thread[2]?.id ?? '')?.topicId, thread[1]?.id);
  assert.ok(posts.every((p) => p.placeId !== '401'), 'thread posts live in the parent place');
});

function bigChannel(fx: Fixture): Fixture {
  // 250 messages one minute apart, with a 7h gap right before message 100
  // (the first of the second page) and before message 170.
  const msgs: DiscordMessage[] = [];
  let at = T0;
  for (let i = 0; i < 250; i += 1) {
    at += (i === 100 || i === 170) ? 7 * HOUR : MIN;
    msgs.push({
      id: snowflake(at, 7), channel_id: '301', type: 0, author: { id: '111', username: 'alice.w' },
      content: `message ${i}`, timestamp: new Date(at).toISOString(),
    });
  }
  return { ...fx, messages: { ...fx.messages, '301': msgs } };
}

test('import: grouping survives tick boundaries (1 request per tick == one long tick)', async () => {
  const fx = bigChannel(loadFixture());
  const { fake, cursor } = await fullScan(fx);
  const one = allPosts((await fullImport(fake, cursor.plan, 40)).batches);
  const { batches, ticks } = await fullImport(fakeDiscord(fx), cursor.plan, 1);
  const many = allPosts(batches);
  assert.ok(ticks > 5);
  assert.deepEqual(many, one);
  const msgs = fx.messages['301'] ?? [];
  const topicOf = (i: number) => many.find((p) => p.sourceId === msgs[i]?.id)?.topicId;
  assert.equal(topicOf(0), null);
  assert.equal(topicOf(99), msgs[0]?.id);
  assert.equal(topicOf(100), null, 'gap at a page boundary opens a topic');
  assert.equal(topicOf(101), msgs[100]?.id);
  assert.equal(topicOf(169), msgs[100]?.id, 'open topic carried across the page/tick boundary');
  assert.equal(topicOf(170), null);
  assert.equal(topicOf(249), msgs[170]?.id);
});

test('import: a 401 mid-way returns the last good cursor and posts nothing twice', async () => {
  const fx = bigChannel(loadFixture());
  const { fake, cursor } = await fullScan(fx);
  const seen: string[] = [];
  const sink = async (b: ImportBatch) => { seen.push(...b.posts.map((p) => p.sourceId)); };
  const first = await importStep(client(fake, { requestCap: 1 }), cursor.plan, newImportCursor(), sink);
  assert.equal(first.cursor.after !== '0', true);
  fake.queue.push({ status: 401 });
  const failed = await importStep(client(fake), cursor.plan, first.cursor, sink);
  assert.equal((failed.error as DiscordError).code, 'bad_token');
  assert.deepEqual(failed.cursor, first.cursor);
  let c = failed.cursor;
  for (let i = 0; i < 50 && !c.done; i += 1) c = (await importStep(client(fake), cursor.plan, c, sink)).cursor;
  assert.equal(new Set(seen).size, seen.length);
});

test('import: a sink failure keeps the cursor before that page', async () => {
  const fx = loadFixture();
  const { fake, cursor } = await fullScan(fx);
  let calls = 0;
  const sink = async () => {
    calls += 1;
    if (calls === 2) throw new Error('writer full');
  };
  const r = await importStep(client(fake), cursor.plan, newImportCursor(), sink);
  assert.equal(r.error?.message, 'writer full');
  assert.equal(r.cursor.started, true);
  assert.equal(r.cursor.unitIndex, 0);
  assert.equal(r.cursor.after, '0');
});

test('import: opted-out member skipped or anonymised', async () => {
  const fx = loadFixture();
  const { fake, cursor } = await fullScan(fx);
  const skip = await fullImport(fake, cursor.plan, 40, { optOut: new Set(['113']), optOutPolicy: 'skip' });
  assert.ok(!allPosts(skip.batches).some((p) => p.authorId === '113'));
  assert.equal(allMissing(skip.batches).filter((m) => m.reason === 'opted_out').length, 1);
  assert.ok(!skip.batches.flatMap((b) => b.members).some((m) => m.sourceId === '113'));
  const anon = await fullImport(fakeDiscord(fx), cursor.plan, 40, { optOut: new Set(['113']), optOutPolicy: 'anonymise' });
  assert.ok(allPosts(anon.batches).some((p) => p.authorId === '113'));
  assert.equal(anon.batches.flatMap((b) => b.members).find((m) => m.sourceId === '113')?.anonymise, true);
});
