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

// phpBB and XenForo readers (api/import/forums/phpbb.ts, xenforo.ts) and
// their markup conversion, on made-up dumps in tests/fixtures/import-forums/.
// The invariant: every post row comes out as exactly one ImportPost or one
// MissingItem of kind 'post', and a topic's start comes before its replies.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { ImportPost, MissingItem } from '../api/import/bundle.ts';
import type { ForumBatch, ForumReaderOptions } from '../api/import/forums/common.ts';
import { parseBbcode } from '../api/import/forums/bbcode.ts';
import { convertDiscourseRaw } from '../api/import/forums/discourse-markup.ts';
import { renderTree } from '../api/import/forums/markup.ts';
import { convertPhpbbText, readPhpbb } from '../api/import/forums/phpbb.ts';
import { rows } from '../api/import/forums/sql-dump.ts';
import { convertXenforoText, readXenforo, xfSlug } from '../api/import/forums/xenforo.ts';

type Reader = (reopen: () => AsyncIterable<string>, o?: ForumReaderOptions) => AsyncGenerator<ForumBatch>;

const fixture = (name: string): string => readFileSync(new URL(`./fixtures/import-forums/${name}`, import.meta.url), 'utf8');

/** Re-openable source, cut into small chunks like a browser File stream. */
function source(text: string, size = 97): () => AsyncIterable<string> {
  return async function* () {
    for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size);
  };
}

interface Result {
  batches: ForumBatch[];
  posts: ImportPost[];
  missing: MissingItem[];
  members: ForumBatch['members'];
  places: ForumBatch['places'];
}

async function run(read: Reader, text: string, options: ForumReaderOptions = {}, size?: number): Promise<Result> {
  const batches: ForumBatch[] = [];
  for await (const b of read(source(text, size), options)) batches.push(b);
  return {
    batches,
    posts: batches.flatMap((b) => b.posts),
    missing: batches.flatMap((b) => b.missing),
    members: batches.flatMap((b) => b.members),
    places: batches.flatMap((b) => b.places),
  };
}

async function postRowCount(text: string, table: string): Promise<number> {
  let n = 0;
  for await (const r of rows(source(text)(), new Set([table]))) n += r.table === table ? 1 : 0;
  return n;
}

/** Every post row is one post or one missing 'post'; nothing twice. */
function assertAccounted(r: Result, rowCount: number): void {
  const ids = [...r.posts.map((p) => p.sourceId), ...r.missing.filter((m) => m.kind === 'post').map((m) => m.sourceId)];
  assert.equal(ids.length, rowCount, 'imported + missing posts = rows in the dump');
  assert.equal(new Set(ids).size, ids.length, 'no post counted twice');
}

/** Starts before replies; replies point at a start that came earlier;
 *  authors and places were sent before (or with) the post. */
function assertOrdered(r: Result): void {
  const started = new Set<string>();
  const members = new Set<string>();
  const places = new Set<string>();
  for (const b of r.batches) {
    b.members.forEach((m) => members.add(m.sourceId));
    b.places.forEach((p) => places.add(p.sourceId));
    for (const p of b.posts) {
      if (p.topicId === null) started.add(p.sourceId);
      else assert.ok(started.has(p.topicId), `reply ${p.sourceId} before its topic ${p.topicId}`);
      assert.ok(members.has(p.authorId), `author ${p.authorId} of ${p.sourceId} not sent first`);
      assert.ok(places.has(p.placeId), `place ${p.placeId} of ${p.sourceId} not sent first`);
    }
  }
}

const byId = (r: Result, id: string): ImportPost => {
  const p = r.posts.find((x) => x.sourceId === id);
  assert.ok(p, `post ${id}`);
  return p;
};

// ------------------------------------------------------------------ phpBB 3.3

test('phpBB 3.3 backup: every post accounted for, in order', async () => {
  const text = fixture('phpbb33-backup.sql');
  const r = await run(readPhpbb, text, { oldSiteUrl: 'https://old.example/forum/' });
  assertAccounted(r, await postRowCount(text, 'phpbb_posts'));
  assertOrdered(r);
  assert.deepEqual(r.posts.map((p) => p.sourceId), ['1', '2', '3', '5', '4', '8', '11']);
  const missingPosts = Object.fromEntries(r.missing.filter((m) => m.kind === 'post').map((m) => [m.sourceId, m.reason]));
  assert.deepEqual(missingPosts, { 6: 'unsupported', 7: 'unsupported', 9: 'unsupported', 10: 'empty_message' });
});

test('phpBB 3.3: s9e markup, titles, pinned, old paths', async () => {
  const r = await run(readPhpbb, fixture('phpbb33-backup.sql'), { oldSiteUrl: 'https://old.example/forum' });
  const first = byId(r, '1');
  assert.equal(first.body, [
    '**Welcome!**', '',
    '**Hello & welcome** to the [rules](https://example.org/rules) :)', '',
    '> **bob** wrote:', '> old words', '',
    '- one', '- two', '',
    '```', 'if (a < b) { x(); }', '```',
  ].join('\n'));
  assert.equal(first.pinned, true);
  assert.equal(first.editedAt, 1700000500);
  assert.deepEqual(first.oldPaths, ['/viewtopic.php?t=1', '/viewtopic.php?f=2&t=1', '/viewtopic.php?p=1']);
  const reply = byId(r, '2');
  assert.equal(reply.topicId, '1');
  assert.equal(reply.body, 'it\'s me, "bob" *again*\nlook: https://img.example.org/far.png');
  assert.deepEqual(reply.oldPaths, ['/viewtopic.php?p=2']);
  assert.ok(r.missing.some((m) => m.kind === 'image' && m.reason === 'unsupported' && m.sourceId === '2'));
  assert.equal(byId(r, '5').body, '**Pics & more**\n\nPost your pictures ~~here~~ please');
});

test('phpBB 3.3: a reply older than its topic start waits for it', async () => {
  const r = await run(readPhpbb, fixture('phpbb33-backup.sql'), { oldSiteUrl: 'https://old.example' });
  const ids = r.posts.map((p) => p.sourceId);
  assert.ok(ids.indexOf('5') < ids.indexOf('4'));
  assert.equal(byId(r, '4').topicId, '5');
  assert.equal(byId(r, '11').topicId, '5');
});

test('phpBB 3.3: members, guests, bots, places', async () => {
  const r = await run(readPhpbb, fixture('phpbb33-backup.sql'), { oldSiteUrl: 'https://old.example' });
  const m = Object.fromEntries(r.members.map((x) => [x.sourceId, x]));
  assert.equal(m['2']?.displayName, 'Admin & Co');
  assert.equal(m['4']?.isBot, true);
  assert.equal(m['guest:Drive-by Dave']?.displayName, 'Drive-by Dave');
  assert.equal(byId(r, '3').authorId, 'guest:Drive-by Dave');
  assert.equal(m['1'], undefined, 'the Anonymous account is not a member');
  assert.equal(m['5'], undefined, 'members who never posted are not sent');
  assert.equal(new Set(r.members.map((x) => x.sourceId)).size, r.members.length);
  const places = Object.fromEntries(r.places.map((p) => [p.sourceId, p]));
  assert.deepEqual(places['2'], { sourceId: '2', name: 'Announcements', kind: 'announcements', category: 'General Stuff' });
  assert.equal(places['3']?.name, 'Chit & chat');
  assert.equal(places['4'], undefined, 'link forums are skipped');
  assert.equal(places['0']?.name, 'Global announcements');
  assert.equal(byId(r, '8').placeId, '0');
});

test('phpBB 3.3: attachments with and without the old site address', async () => {
  const withUrl = await run(readPhpbb, fixture('phpbb33-backup.sql'), { oldSiteUrl: 'https://old.example/forum/' });
  assert.deepEqual(byId(withUrl, '5').images, [
    { sourceId: '1', url: 'https://old.example/forum/download/file.php?id=1', filename: 'sunset.png', size: 20480, contentType: 'image/png' },
  ]);
  assert.equal(byId(withUrl, '4').images[0]?.filename, 'cat & dog.jpg');
  assert.ok(withUrl.missing.some((m) => m.kind === 'file' && m.reason === 'file_not_image' && m.detail === 'notes.zip'));
  assert.ok(withUrl.missing.some((m) => m.kind === 'embed' && m.sourceId === '11'));
  assert.ok(!JSON.stringify(withUrl).includes('never-posted'), 'orphan attachments are ignored');

  const without = await run(readPhpbb, fixture('phpbb33-backup.sql'));
  assert.deepEqual(byId(without, '5').images, []);
  const lost = without.missing.filter((m) => m.reason === 'image_fetch_failed');
  assert.deepEqual(lost.map((m) => [m.sourceId, m.detail]).sort(), [['4', 'old site address not given'], ['5', 'old site address not given']]);
});

test('phpBB: small batches still keep every invariant', async () => {
  const text = fixture('phpbb33-backup.sql');
  const r = await run(readPhpbb, text, { batchSize: 1 }, 13);
  assert.ok(r.batches.length >= 5);
  assertAccounted(r, await postRowCount(text, 'phpbb_posts'));
  assertOrdered(r);
});

// ------------------------------------------------------------------ phpBB 3.0

test('phpBB 3.0 mysqldump: prefix found, column-less inserts, every post accounted for', async () => {
  const text = fixture('phpbb30-mysqldump.sql');
  const r = await run(readPhpbb, text);
  assertAccounted(r, await postRowCount(text, 'oldbb_posts'));
  assertOrdered(r);
  assert.deepEqual(r.posts.map((p) => p.sourceId), ['1', '2', '3']);
  assert.deepEqual(r.missing.filter((m) => m.kind === 'post').map((m) => [m.sourceId, m.detail]), [['4', 'hidden on old forum']]);
  assert.equal(byId(r, '3').authorId, 'guest:Old Guest');
  assert.equal(r.members.find((m) => m.sourceId === '2')?.displayName, 'Zoë');
});

test('phpBB 3.0: [b:uid] BBCode, smilies, magic links, escapes', async () => {
  const r = await run(readPhpbb, fixture('phpbb30-mysqldump.sql'));
  assert.equal(byId(r, '1').body, [
    '**First!**', '',
    '**Bold** and', '',
    '> **Bob** wrote:', '> quoted *it*', '',
    ':) see http://example.com/a?b=1&c=2 literal [b]not bold[/b]', '',
    '- a', '- b', '',
    '```', 'x < y [b]', '```', '',
    '[link text](http://example.com/x) http://example.com/p.png',
  ].join('\n'));
  assert.equal(byId(r, '2').body, 'Tab\there, back\\\\slash, 100% "sure", it\'s fine');
  assert.equal(byId(r, '3').body, '**News & notes**\n\nred big under');
});

test('phpBB: an explicit prefix that is wrong fails clearly; none found fails too', async () => {
  await assert.rejects(run(readPhpbb, fixture('phpbb30-mysqldump.sql'), { prefix: 'nope_' }), /nope_posts/);
  const r = await run(readPhpbb, fixture('phpbb30-mysqldump.sql'), { prefix: 'oldbb_' });
  assert.equal(r.posts.length, 3);
  await assert.rejects(run(readPhpbb, fixture('xenforo2-phpmyadmin.sql')), /phpBB tables/);
});

// ------------------------------------------------------------------ XenForo 2

test('XenForo 2 phpMyAdmin export: every post accounted for, in order', async () => {
  const text = fixture('xenforo2-phpmyadmin.sql');
  const r = await run(readXenforo, text, { oldSiteUrl: 'https://xf.example' });
  assertAccounted(r, await postRowCount(text, 'xf_post'));
  assertOrdered(r);
  assert.deepEqual(r.posts.map((p) => p.sourceId), ['1', '2', '3', '4', '7']);
  assert.deepEqual(r.missing.filter((m) => m.kind === 'post').map((m) => [m.sourceId, m.detail]), [
    ['5', 'hidden on old forum'], ['6', 'topic hidden on old forum'],
  ]);
});

test('XenForo 2: BBCode, attachments, embeds, places, old paths', async () => {
  const r = await run(readXenforo, fixture('xenforo2-phpmyadmin.sql'), { oldSiteUrl: 'https://xf.example/' });
  const first = byId(r, '1');
  assert.equal(first.body, '**My First Thread!**\n\n**Hi** *all*\n\n> **Bob** wrote:\n> earlier\n\n||twist|| [site](https://example.net)');
  assert.equal(first.pinned, true);
  assert.deepEqual(first.oldPaths, ['/threads/my-first-thread.1/', '/threads/1/', '/posts/1/']);
  assert.deepEqual(first.images, [
    { sourceId: '1', url: 'https://xf.example/attachments/1/', filename: 'beach.JPG', size: 34567, contentType: 'image/jpeg' },
  ]);
  assert.equal(byId(r, '2').body, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ\n\n1. x\n2. y');
  assert.ok(r.missing.some((m) => m.kind === 'embed' && m.detail === 'youtube:dQw4w9WgXcQ'));
  assert.ok(r.missing.some((m) => m.kind === 'file' && m.detail === 'rules.pdf'));
  assert.equal(byId(r, '3').body, '```php\n<?php echo "hi"; ?>\n```');
  assert.equal(byId(r, '3').authorId, 'guest:Guesty');
  assert.equal(byId(r, '4').body, '**Launch day**\n\nBig day! https://example.net/p.jpg thanks @Bob');
  assert.equal(byId(r, '7').body, 'unclosed [B]bold and *mixed* case');
  assert.deepEqual(r.places.map((p) => [p.sourceId, p.kind, p.category]), [['2', 'forum', 'Main'], ['3', 'announcements', 'Main']]);
  assert.ok(r.missing.some((m) => m.kind === 'place' && m.place === 'About us'));
  assert.ok(!JSON.stringify(r).includes('secret.png'), 'attachments of private conversations are not read');
});

// ------------------------------------------------------------------ markup units

test('markup: nesting, unsafe links, unclosed and stray tags', () => {
  assert.equal(convertXenforoText('[B][I]both[/I][/B]').text, '***both***');
  assert.equal(convertXenforoText('[URL=javascript:alert(1)]x[/URL]').text, 'x');
  assert.equal(convertXenforoText('a [/B] b').text, 'a [/B] b');
  assert.equal(convertXenforoText('a[B] spaced [/B]b').text, 'a **spaced** b');
  assert.equal(convertXenforoText('[QUOTE][QUOTE=inner]deep[/QUOTE]outer[/QUOTE]').text, '> > **inner** wrote:\n> > deep\n>\n> outer');
  assert.equal(convertXenforoText('[CODE]keep [B]this[/B]\n\n\n\nspacing[/CODE]').text, '```\nkeep [B]this[/B]\n\n\n\nspacing\n```');
  assert.equal(convertXenforoText('[HEADING=2]Title[/HEADING]text').text, '## Title\ntext');
  assert.equal(convertPhpbbText('<t>a &amp;lt; b</t>', '').text, 'a &lt; b');
  assert.equal(convertPhpbbText('<r><EMOJI seq="1f600"></EMOJI></r>', '').text, '\u{1f600}');
  assert.equal(convertPhpbbText('<t>line<br/>next</t>', '').text, 'line\nnext');
});

test('xfSlug', () => {
  assert.equal(xfSlug('My First Thread!'), 'my-first-thread');
  assert.equal(xfSlug('Café & Crème'), 'cafe-creme');
  assert.equal(xfSlug('!!!'), '');
});

test('a post that is one long run of spaces converts quickly', () => {
  const body = 'a' + ' '.repeat(100_000) + 'b  \nc';
  const started = performance.now();
  const { text } = renderTree(parseBbcode(body));
  assert.ok(text.endsWith('b\nc'), 'spaces before a line end still go');
  assert.ok(convertDiscourseRaw(body).text.endsWith('b\nc'));
  assert.ok(performance.now() - started < 1500, 'the slow version took seconds');
});
