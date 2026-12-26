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

// NodeBB reader (api/import/nodebb): guest-only read API client, resumable
// scan and resumable import, against a FAKE NodeBB serving made-up
// fixtures (tests/fixtures/import-nodebb). No network, no real data.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { ImportPost, MissingItem } from '../api/import/bundle.ts';
import { BudgetSpent, NodebbClient, NodebbError, normaliseBaseUrl } from '../api/import/nodebb/client.ts';
import { type ImportBatch, type ImportCursor, importStep, newImportCursor } from '../api/import/nodebb/import.ts';
import { type ImportPlan, newScanCursor, type ScanCursor, scanStep } from '../api/import/nodebb/scan.ts';
import { BASE, type FakeNodebb, fakeNodebb, type Fixture, loadFixture, readablePids } from './fixtures/import-nodebb/fake-nodebb.ts';

const T0S = 1767225600;

function client(fake: FakeNodebb, extra: { requestCap?: number; sleeps?: number[]; maxWaitMs?: number } = {}): NodebbClient {
  const sleeps = extra.sleeps ?? [];
  return new NodebbClient({
    baseUrl: BASE,
    fetchImpl: fake.fetchImpl,
    forumUrl: 'https://forum.example.invalid',
    sleep: async (ms) => { sleeps.push(ms); },
    ...(extra.requestCap !== undefined ? { requestCap: extra.requestCap } : {}),
    ...(extra.maxWaitMs !== undefined ? { maxWaitMs: extra.maxWaitMs } : {}),
  });
}

async function scanAll(fake: FakeNodebb, cap = 40): Promise<{ cursor: ScanCursor; ticks: number }> {
  let cursor = newScanCursor(BASE);
  for (let ticks = 1; ticks < 200; ticks += 1) {
    const r = await scanStep(client(fake, { requestCap: cap }), cursor);
    assert.equal(r.error, undefined);
    cursor = JSON.parse(JSON.stringify(r.cursor)) as ScanCursor;
    if (r.done) return { cursor, ticks };
  }
  throw new Error('scan never finished');
}

async function importAll(fake: FakeNodebb, plan: ImportPlan, cap = 40): Promise<{ batches: ImportBatch[]; ticks: number }> {
  const batches: ImportBatch[] = [];
  let cursor: ImportCursor = newImportCursor();
  for (let ticks = 1; ticks < 500; ticks += 1) {
    const r = await importStep(client(fake, { requestCap: cap }), plan, cursor, async (b) => { batches.push(b); });
    assert.equal(r.error, undefined);
    cursor = JSON.parse(JSON.stringify(r.cursor)) as ImportCursor;
    if (r.done) return { batches, ticks };
  }
  throw new Error('import never finished');
}

async function planOf(fx: Fixture): Promise<ImportPlan> {
  return (await scanAll(fakeNodebb(fx))).cursor.plan;
}

const posts = (bs: ImportBatch[]): ImportPost[] => bs.flatMap((b) => b.posts);
const missing = (bs: ImportBatch[]): MissingItem[] => bs.flatMap((b) => b.missing);

// ---- client ---------------------------------------------------------------

test('normaliseBaseUrl: https with a path is kept, trailing slash dropped', () => {
  assert.equal(normaliseBaseUrl(' https://forum.example.invalid/community/ '), 'https://forum.example.invalid/community');
  assert.equal(normaliseBaseUrl('https://forum.example.invalid'), 'https://forum.example.invalid');
  for (const bad of ['http://forum.example.invalid', 'https://u:p@forum.example.invalid', 'https://localhost', 'https://127.0.0.1', 'https://[::1]', 'ftp://x.invalid', 'not a url', 'https://intranet']) {
    assert.throws(() => normaliseBaseUrl(bad), (e: unknown) => e instanceof NodebbError && e.code === 'bad_address', bad);
  }
});

test('client sends no token, an importer User-Agent and asks for JSON', async () => {
  const fake = fakeNodebb(loadFixture());
  const c = client(fake);
  await c.get('/api/config');
  assert.equal(fake.calls[0], '/api/config');
  assert.equal(fake.lastHeaders.Authorization, undefined);
  assert.match(fake.lastHeaders['User-Agent'] ?? '', /^WemposForumImporter\/1 \(\+https:\/\/forum\.example\.invalid;/);
  assert.equal(fake.lastHeaders.Accept, 'application/json');
});

test('client: a short 429 is slept through and retried once', async () => {
  const fake = fakeNodebb(loadFixture());
  fake.queue.push({ status: 429, headers: { 'retry-after': '1' } });
  const sleeps: number[] = [];
  const body = (await client(fake, { sleeps }).get('/api/config')) as { siteTitle: string };
  assert.equal(body.siteTitle, 'Waffle Guild');
  assert.deepEqual(sleeps, [1000]);
  assert.equal(fake.calls.length, 2);
});

test('client: a long 429 ends the tick with rate_limited and the wait', async () => {
  const fake = fakeNodebb(loadFixture());
  fake.queue.push({ status: 429, headers: { 'retry-after': '60' } });
  await assert.rejects(client(fake).get('/api/config'), (e: unknown) => e instanceof NodebbError && e.code === 'rate_limited' && e.retryAfterMs === 60_000);
  assert.equal(fake.calls.length, 1);
});

test('client: two short 429s in a row give up for the tick', async () => {
  const fake = fakeNodebb(loadFixture());
  fake.queue.push({ status: 429, headers: { 'retry-after': '0' } }, { status: 429, headers: { 'retry-after': '0' } });
  await assert.rejects(client(fake).get('/api/config'), (e: unknown) => e instanceof NodebbError && e.code === 'rate_limited');
});

test('client: 401/403 -> not_allowed, 404 -> not_found, 500 -> forum_down, HTML -> not_nodebb', async () => {
  const cases: [number, Record<string, string>, string][] = [
    [401, {}, 'not_allowed'], [403, {}, 'not_allowed'], [404, {}, 'not_found'], [502, {}, 'forum_down'],
    [400, {}, 'invalid_request'], [200, { 'content-type': 'text/html' }, 'not_nodebb'],
  ];
  for (const [status, headers, code] of cases) {
    const fake = fakeNodebb(loadFixture());
    fake.queue.push({ status, headers });
    await assert.rejects(client(fake).get('/api/config'), (e: unknown) => e instanceof NodebbError && e.code === code, `${status}`);
    assert.equal(fake.calls.length, 1, `${status} is never retried`);
  }
});

test('client: network failure -> forum_down; request cap -> BudgetSpent', async () => {
  const down = new NodebbClient({ baseUrl: BASE, forumUrl: 'https://f.invalid', fetchImpl: async () => { throw new TypeError('boom'); } });
  await assert.rejects(down.get('/api/config'), (e: unknown) => e instanceof NodebbError && e.code === 'forum_down');
  const fake = fakeNodebb(loadFixture());
  const c = client(fake, { requestCap: 1 });
  await c.get('/api/config');
  await assert.rejects(c.get('/api/config'), BudgetSpent);
  assert.equal(c.requestsLeft, 0);
});

// ---- scan -----------------------------------------------------------------

test('scan: guest-readable categories become places, the rest are listed', async () => {
  const fx = loadFixture();
  const fake = fakeNodebb(fx);
  const { cursor } = await scanAll(fake);
  const plan = cursor.plan;
  assert.equal(plan.communityName, 'Waffle Guild');
  assert.deepEqual(plan.places.map((p) => [p.sourceId, p.name, p.kind, p.category ?? null]), [
    ['1', 'Announcements', 'announcements', null],
    ['5', 'Old News Archive', 'announcements', 'Announcements'],
    ['2', 'General', 'forum', null],
  ]);
  const placeMiss = plan.placeMissing.map((m) => [m.kind, m.reason, m.sourceId]);
  assert.deepEqual(placeMiss, [
    ['post', 'unsupported', 'topic:12'],
    ['place', 'private_place', '3'],
    ['place', 'private_place', '6'],
  ]);
  // The link category is never requested; the private ones are never paged.
  assert.ok(!fake.calls.some((c) => c.startsWith('/api/category/4')));
  assert.ok(!fake.calls.some((c) => c.startsWith('/api/topic/')), 'the scan never reads posts');
  assert.deepEqual(plan.units.map((u) => u.tid).sort((a, b) => a - b), [10, 11, 13, 20, 30]);
  const s = (await scanStep(client(fake), cursor)).summary;
  assert.equal(s.source, 'nodebb');
  assert.equal(s.posts, 1 + 2 + 3 + 5 + 3);
  assert.equal(s.missing.private_place, 2);
  assert.equal(s.missing.unsupported, 1);
});

test('scan: category pages are followed (2 topics a page) and pinned topics kept once', async () => {
  const fx = loadFixture();
  const fake = fakeNodebb(fx);
  const { cursor } = await scanAll(fake);
  const general = fake.calls.filter((c) => c.startsWith('/api/category/2/general'));
  assert.deepEqual(general, ['/api/category/2/general?page=1&sort=recently_created', '/api/category/2/general?page=2&sort=recently_created']);
  const welcome = cursor.plan.units.find((u) => u.tid === 10);
  assert.equal(welcome?.pinned, true);
  assert.equal(welcome?.slug, '10/welcome-thread');
});

test('scan resumes across ticks: 1 request a tick gives the same plan', async () => {
  const fx = loadFixture();
  const one = await scanAll(fakeNodebb(fx), 1);
  const all = await scanAll(fakeNodebb(fx), 40);
  assert.ok(one.ticks > 5);
  assert.equal(all.ticks, 1);
  assert.deepEqual(one.cursor.plan, all.cursor.plan);
});

test('scan: a long 429 keeps the cursor where it was, the next tick carries on', async () => {
  const fx = loadFixture();
  const fake = fakeNodebb(fx);
  const first = await scanStep(client(fake, { requestCap: 2 }), newScanCursor(BASE));
  fake.queue.push({ status: 429, headers: { 'retry-after': '120' } });
  const limited = await scanStep(client(fake), first.cursor);
  assert.equal(limited.error?.code, 'rate_limited');
  assert.deepEqual(limited.cursor, first.cursor);
  const rest = await scanStep(client(fake), limited.cursor);
  assert.equal(rest.done, true);
  assert.deepEqual(rest.cursor.plan, (await scanAll(fakeNodebb(fx))).cursor.plan);
});

// ---- import ---------------------------------------------------------------

test('import: every readable post is counted exactly once (post or missing)', async () => {
  const fx = loadFixture();
  const plan = await planOf(fx);
  const fake = fakeNodebb(fx);
  fake.repeatMainPost = true;
  const { batches } = await importAll(fake, plan);
  const got = posts(batches).map((p) => p.sourceId);
  const lost = missing(batches).filter((m) => m.kind === 'post' && !m.sourceId.startsWith('topic:')).map((m) => m.sourceId);
  assert.equal(new Set(got).size, got.length, 'no post twice');
  assert.deepEqual([...got, ...lost].sort(), readablePids(fx).sort());
  assert.deepEqual(lost.sort(), ['114', '130']);
  assert.ok(!got.includes('600') && !got.includes('700') && !got.includes('120'));
});

test('import: topics, titles, replies, dates, pins, votes and old addresses', async () => {
  const fx = loadFixture();
  const plan = await planOf(fx);
  const all = posts((await importAll(fakeNodebb(fx), plan)).batches);
  const by = new Map(all.map((p) => [p.sourceId, p]));
  const p110 = by.get('110');
  assert.equal(p110?.topicId, null);
  assert.equal(p110?.body, '**Best syrup?**\n\nWhich syrup is best?');
  assert.deepEqual(p110?.oldPaths, ['/topic/11/best-syrup', '/topic/11', '/post/110']);
  assert.equal(p110?.createdAt, T0S + 20 * 60);
  const p111 = by.get('111');
  assert.equal(p111?.topicId, '110');
  assert.equal(p111?.replyToId, '110');
  assert.equal(p111?.body, '> @butter: Which syrup is best?\n\nMaple, obviously.');
  assert.deepEqual(p111?.reactions, [{ emoji: '\u{1F44D}', count: 3 }]);
  assert.deepEqual(p111?.oldPaths, ['/post/111']);
  assert.equal(by.get('112')?.editedAt, T0S + 30 * 60);
  assert.equal(by.get('100')?.pinned, true);
  assert.equal(by.get('100')?.body, '**Welcome thread**\n\nSay hi \u{1F44B}');
  assert.equal(by.get('102')?.replyToId, '101');
  assert.equal(by.get('102')?.body, '- hello\n- there');
  assert.equal(by.get('200')?.placeId, '1');
  assert.equal(by.get('300')?.body, '**Pancake era**\n\n```js\nlet x = 1 < 2;\n```');
});

test('import: a deleted first post is listed and the next post starts the topic', async () => {
  const fx = loadFixture();
  const plan = await planOf(fx);
  const { batches } = await importAll(fakeNodebb(fx), plan);
  const by = new Map(posts(batches).map((p) => [p.sourceId, p]));
  assert.equal(by.get('131')?.topicId, null);
  assert.equal(by.get('131')?.body, '**Lost first post**\n\nfirst one got deleted');
  assert.equal(by.get('132')?.topicId, '131', 'carried across the page boundary');
  assert.equal(by.get('132')?.authorId, 'guest');
  const m130 = missing(batches).find((m) => m.sourceId === '130');
  assert.deepEqual(m130, { kind: 'post', reason: 'unsupported', sourceId: '130', place: 'General', detail: 'hidden on old forum' });
  const guest = batches.flatMap((b) => b.members).find((m) => m.sourceId === 'guest');
  assert.equal(guest?.displayName, 'Guest');
  const syrup = batches.flatMap((b) => b.members).find((m) => m.sourceId === '1');
  assert.deepEqual(syrup, { sourceId: '1', displayName: 'Maple Syrup', sourceUsername: 'syrup' });
});

test('import: forum pictures are copied, outside pictures stay a link and are listed', async () => {
  const fx = loadFixture();
  const plan = await planOf(fx);
  const { batches } = await importAll(fakeNodebb(fx), plan);
  const by = new Map(posts(batches).map((p) => [p.sourceId, p]));
  assert.deepEqual(by.get('112')?.images, [{ sourceId: '112:img1', url: 'https://waffles.example.invalid/community/assets/uploads/files/1767-jar.png', filename: '1767-jar.png', size: 0, contentType: 'image/png' }]);
  assert.equal(by.get('112')?.body, 'Look:');
  assert.equal(by.get('113')?.body, '[far away](https://pics.example.invalid/far.gif)');
  const far = missing(batches).find((m) => m.sourceId === '113');
  assert.deepEqual(far, { kind: 'image', reason: 'unsupported', sourceId: '113', place: 'General', detail: 'https://pics.example.invalid/far.gif' });
});

test('import: places and place-level missing go first, exactly once', async () => {
  const fx = loadFixture();
  const plan = await planOf(fx);
  const { batches } = await importAll(fakeNodebb(fx), plan, 1);
  assert.deepEqual(batches[0]?.places.map((p) => p.sourceId), ['1', '5', '2']);
  assert.equal(batches.slice(1).every((b) => b.places.length === 0), true);
  assert.equal(missing(batches).filter((m) => m.reason === 'private_place').length, 2);
});

test('import resumes across ticks: 1 request a tick == one big tick', async () => {
  const fx = loadFixture();
  const plan = await planOf(fx);
  const slow = await importAll(fakeNodebb(fx), plan, 1);
  const fast = await importAll(fakeNodebb(fx), plan, 40);
  assert.equal(fast.ticks, 1);
  assert.equal(slow.ticks, 1 + 2 + 3 + 2 + 1); // pages: t20, t13 x2, t11 x3, t10 x2, t30
  assert.deepEqual(posts(slow.batches), posts(fast.batches));
  assert.deepEqual(missing(slow.batches), missing(fast.batches));
});

test('import: a 429 mid-topic keeps the cursor; the next tick re-reads that page', async () => {
  const fx = loadFixture();
  const plan = await planOf(fx);
  const fake = fakeNodebb(fx);
  const got: ImportBatch[] = [];
  const sink = async (b: ImportBatch): Promise<void> => { got.push(b); };
  const first = await importStep(client(fake, { requestCap: 3 }), plan, newImportCursor(), sink);
  assert.equal(first.error, undefined);
  fake.queue.push({ status: 429, headers: { 'retry-after': '300' } });
  const limited = await importStep(client(fake), plan, first.cursor, sink);
  assert.ok(limited.error instanceof NodebbError && limited.error.code === 'rate_limited');
  assert.deepEqual(limited.cursor, first.cursor);
  const rest = await importStep(client(fake), plan, limited.cursor, sink);
  assert.equal(rest.done, true);
  const ids = posts(got).map((p) => p.sourceId);
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids.sort(), posts((await importAll(fakeNodebb(fx), plan)).batches).map((p) => p.sourceId).sort());
});

test('import: a sink failure keeps the cursor so the page is sent again', async () => {
  const fx = loadFixture();
  const plan = await planOf(fx);
  const fake = fakeNodebb(fx);
  let calls = 0;
  const r = await importStep(client(fake), plan, newImportCursor(), async () => {
    calls += 1;
    if (calls === 2) throw new Error('db full');
  });
  assert.equal(r.error?.message, 'db full');
  assert.equal(r.cursor.started, true);
  assert.equal(r.cursor.unitIndex, 0);
  assert.equal(r.cursor.page, 1);
});

test('import: a topic deleted after the scan is listed, the rest still comes', async () => {
  const fx = loadFixture();
  const plan = await planOf(fx);
  const fake = fakeNodebb(fx);
  fake.gone.add(11);
  const { batches } = await importAll(fake, plan);
  const gone = missing(batches).find((m) => m.sourceId === 'topic:11');
  assert.equal(gone?.detail, 'topic gone during import');
  assert.ok(posts(batches).some((p) => p.sourceId === '100'));
  assert.ok(!posts(batches).some((p) => p.sourceId === '110'));
});

test('import: topic pages are asked for oldest first, by slug', async () => {
  const fx = loadFixture();
  const plan = await planOf(fx);
  const fake = fakeNodebb(fx);
  await importAll(fake, plan);
  assert.ok(fake.calls.includes('/api/topic/11/best-syrup?page=3&sort=oldest_to_newest'));
});
