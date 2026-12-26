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

// Discourse import building blocks: the streaming tar reader
// (api/import/forums/tar.ts), the pg_dump COPY parser (pg-copy.ts) and the
// raw-Markdown converter (discourse-markup.ts). Everything here is made up.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { copyRows, type CopyFilter, type CopyTableRow, parseCopyHead, unescapeCopy } from '../api/import/forums/pg-copy.ts';
import { gunzipIfNeeded, looksLikeTar, readTar } from '../api/import/forums/tar.ts';
import { base62FromSha1, convertDiscourseRaw, sha1FromBase62, uploadRef } from '../api/import/forums/discourse-markup.ts';
import { chunked, tarArchive } from './fixtures/import-discourse/helpers.ts';

async function* strings(parts: readonly string[]): AsyncGenerator<string> {
  for (const p of parts) yield p;
}

async function rowsOf(parts: readonly string[], want: CopyFilter, tables?: string[]): Promise<CopyTableRow[]> {
  const out: CopyTableRow[] = [];
  for await (const r of copyRows(strings(parts), want, tables ? (t) => { tables.push(t); } : undefined)) out.push(r);
  return out;
}

const DUMP = [
  '--\n-- PostgreSQL database dump\n--\n',
  "SET client_encoding = 'UTF8';\n",
  'CREATE TABLE public.posts (\n    id integer NOT NULL,\n    raw text\n);\n',
  'COPY public.skipme (id, raw) FROM stdin;\n',
  '1\tnot \\\\ wanted\n',
  '\\.\n',
  'COPY public.fake (id) FROM stdin;\n',
  '\\.\n',
  'COPY public.posts (id, raw, "Weird Col") FROM stdin;\n',
  '1\ttab\\there\\nnew line \\\\ back \\r\\b\\f\\v end\t\\N\n',
  '2\t\\303\\251t\\303\\251 \\x41\\x4 \\101 \\q\tx\n',
  '3\t\\N\t\n',
  'COPY public.not_a_block (id) FROM stdin;\n',
  '\\.\n',
  'COPY "public"."Users" (id) FROM stdin;\n',
  '7\n',
  '\\.\n',
  'CREATE INDEX x ON public.posts USING btree (id);\n',
].join('');

const WANT: CopyFilter = new Map([['posts', null], ['Users', null]]);
const EXPECTED: CopyTableRow[] = [
  { table: 'posts', row: { id: '1', raw: 'tab\there\nnew line \\ back \r\b\f\v end', 'Weird Col': null } },
  { table: 'posts', row: { id: '2', raw: 'été A\x04 A q', 'Weird Col': 'x' } },
  { table: 'posts', row: { id: '3', raw: null, 'Weird Col': '' } },
  { table: 'posts', row: { id: 'COPY public.not_a_block (id) FROM stdin;', raw: null, 'Weird Col': null } },
  { table: 'Users', row: { id: '7' } },
];

test('pg-copy: escapes, \\N, quoted names, skipped tables, data lines that look like COPY', async () => {
  const tables: string[] = [];
  assert.deepEqual(await rowsOf([DUMP], WANT, tables), EXPECTED);
  assert.deepEqual(tables, ['skipme', 'fake', 'posts', 'Users']);
});

test('pg-copy: the dump cut at every offset gives the same rows', async () => {
  for (let i = 0; i <= DUMP.length; i++) {
    assert.deepEqual(await rowsOf([DUMP.slice(0, i), DUMP.slice(i)], WANT), EXPECTED, `cut at ${i}`);
  }
});

test('pg-copy: one row split into every pair of offsets', async () => {
  const head = 'COPY public.posts (id, raw) FROM stdin;\n';
  const row = '9\ta\\\\b\\tc\\nd\\303\\251\\x41\n';
  const want = [{ table: 'posts', row: { id: '9', raw: 'a\\b\tc\ndéA' } }];
  for (let i = 0; i <= row.length; i++) {
    for (let j = i; j <= row.length; j++) {
      const got = await rowsOf([head, row.slice(0, i), row.slice(i, j), row.slice(j), '\\.\n'], new Map([['posts', null]]));
      assert.deepEqual(got, want, `cut at ${i},${j}`);
    }
  }
});

test('pg-copy: only the asked-for columns are decoded; no final newline still ends the row', async () => {
  const got = await rowsOf(['COPY public.posts (id, raw) FROM stdin;\n5\tbig\\ttext'], new Map([['posts', new Set(['id'])]]));
  assert.deepEqual(got, [{ table: 'posts', row: { id: '5' } }]);
});

test('pg-copy: head and field helpers', () => {
  assert.deepEqual(parseCopyHead('COPY public.users (id, "user name", Name) FROM stdin;'), { table: 'users', columns: ['id', 'user name', 'name'] });
  assert.deepEqual(parseCopyHead('COPY users FROM stdin;'), { table: 'users', columns: null });
  assert.equal(parseCopyHead('COPY public.users (id) TO stdout;'), null);
  assert.equal(unescapeCopy('plain'), 'plain');
  assert.equal(unescapeCopy('end\\'), 'end\\');
  assert.equal(unescapeCopy('\\360\\237\\230\\200!'), '\u{1F600}!');
});

// ---------------------------------------------------------------- tar

async function collectTar(bytes: Uint8Array, size: number, readBodies: (name: string) => boolean): Promise<{ name: string; size: number; text?: string }[]> {
  const out: { name: string; size: number; text?: string }[] = [];
  for await (const e of readTar(chunked(bytes, size))) {
    if (!readBodies(e.name)) {
      out.push({ name: e.name, size: e.size });
      continue;
    }
    const parts: Uint8Array[] = [];
    for await (const p of e.body) parts.push(Uint8Array.from(p));
    out.push({ name: e.name, size: e.size, text: Buffer.concat(parts).toString('utf8') });
  }
  return out;
}

const LONG = `uploads/${'d'.repeat(90)}/original/1X/long.png`;
const ARCHIVE = tarArchive([
  { name: './dump.sql.gz', data: 'dump body', format: 'pax' },
  { name: 'uploads/', data: '', type: '5' },
  { name: 'uploads/default/original/1X/a.png', data: 'x'.repeat(1300) },
  { name: LONG, data: 'long name file', format: 'gnu' },
  { name: `${'p'.repeat(120)}/prefixed.txt`, data: 'prefix', format: 'ustar-prefix' },
]);

test('tar: pax, GNU long names, ustar prefix, dirs left out, unread bodies skipped, any chunk size', async () => {
  for (const size of [1, 7, 512, 513, 4096, ARCHIVE.length]) {
    const got = await collectTar(ARCHIVE, size, (n) => !n.endsWith('a.png'));
    assert.deepEqual(got, [
      { name: 'dump.sql.gz', size: 9, text: 'dump body' },
      { name: 'uploads/default/original/1X/a.png', size: 1300 },
      { name: LONG, size: 14, text: 'long name file' },
      { name: `${'p'.repeat(120)}/prefixed.txt`, size: 6, text: 'prefix' },
    ], `chunk ${size}`);
  }
  assert.equal(looksLikeTar(ARCHIVE), true);
  assert.equal(looksLikeTar(new TextEncoder().encode('COPY public.x'.padEnd(600, ' '))), false);
});

test('tar: half-read bodies are skipped; a damaged header or a cut file is an error', async () => {
  const names: string[] = [];
  for await (const e of readTar(chunked(ARCHIVE, 100))) {
    names.push(e.name);
    await e.body[Symbol.asyncIterator]().next();
  }
  assert.equal(names.length, 4);
  const bad = Uint8Array.from(ARCHIVE);
  bad[0] = 0x41;
  await assert.rejects(collectTar(bad, 512, () => true), /tar/);
  await assert.rejects(collectTar(ARCHIVE.subarray(0, 512 * 4 + 100), 512, () => true), /cut short/);
  await assert.rejects(collectTar(ARCHIVE.subarray(0, 512 * 6 + 100), 512, () => true), /cut short/);
});

test('tar: gunzipIfNeeded passes plain bytes and unpacks gzip', async () => {
  const plain = new TextEncoder().encode('hello there');
  const read = async (src: AsyncIterable<Uint8Array>) => {
    const parts: Uint8Array[] = [];
    for await (const p of gunzipIfNeeded(src)) parts.push(Uint8Array.from(p));
    return Buffer.concat(parts).toString('utf8');
  };
  assert.equal(await read(chunked(plain, 3)), 'hello there');
  assert.equal(await read(chunked(gzipSync(plain), 5)), 'hello there');
});

// ---------------------------------------------------------------- markup

const SHA_A = 'a94a8fe5ccb19ba61c4c0873d391e987982fbbd3';

test('base62: Discourse upload short names round-trip, zero-padded back to 40 hex', () => {
  const b62 = base62FromSha1(SHA_A);
  assert.match(b62, /^[0-9A-Za-z]{26,27}$/);
  assert.equal(sha1FromBase62(b62), SHA_A);
  assert.equal(base62FromSha1('0000000000000000000000000000000000000001'), '1');
  assert.equal(sha1FromBase62('1'), '0000000000000000000000000000000000000001');
  assert.equal(sha1FromBase62('Z'), '000000000000000000000000000000000000003d');
  assert.equal(sha1FromBase62('bad-char'), null);
  assert.equal(sha1FromBase62('z'.repeat(28)), null);
  assert.deepEqual(uploadRef(`upload://${b62}.png`, true, 'x'), { sha1: SHA_A, url: null, inline: true, label: 'x' });
  assert.deepEqual(uploadRef(`/uploads/default/original/1X/${SHA_A}.png`, false, ''), {
    sha1: SHA_A, url: `/uploads/default/original/1X/${SHA_A}.png`, inline: false, label: '',
  });
  assert.deepEqual(uploadRef('https://forum.example/uploads/default/12/ab12cd.png?x=1', true, ''), {
    sha1: null, url: '/uploads/default/12/ab12cd.png', inline: true, label: '',
  });
  assert.equal(uploadRef('https://other.example/a.png', true, ''), null);
});

test('markup: quotes, details, spoilers, polls, code left alone', () => {
  const b62 = base62FromSha1(SHA_A);
  const raw = [
    '[quote="alice, post:1, topic:7, full:true"]',
    'outer line',
    '[quote="bob"]',
    'inner ![shot|690x388](upload://' + b62 + '.png)',
    '[/quote]',
    '[/quote]',
    '',
    '[details="Click me" open]',
    'secret **stuff**',
    '[/details]',
    '',
    'a [spoiler]twist[/spoiler] here',
    '',
    '[poll type=regular]',
    '* yes',
    '* no',
    '[/poll]',
    '',
    '```js',
    '[quote]not a quote[/quote] ![x](upload://abc.png) <b>kept</b>',
    '```',
    'and `[b]inline[/b] <i>` too',
    '#### deep heading',
  ].join('\n');
  const r = convertDiscourseRaw(raw);
  assert.equal(r.text, [
    '> @alice: outer line',
    '>',
    '> > @bob: inner (image: shot)',
    '',
    '**Click me**',
    '',
    'secret **stuff**',
    '',
    'a ||twist|| here',
    '',
    '* yes',
    '* no',
    '',
    '```js',
    '[quote]not a quote[/quote] ![x](upload://abc.png) <b>kept</b>',
    '```',
    'and `[b]inline[/b] <i>` too',
    '### deep heading',
  ].join('\n'));
  assert.deepEqual(r.uploads, [], 'quoted images are named, not attached again');
  assert.equal(r.polls, 1);
});

test('markup: uploads attached, remote images linked, HTML stripped, entities decoded', () => {
  const b62 = base62FromSha1(SHA_A);
  const raw = [
    `look ![cat pic|690x388, 50%](upload://${b62}.jpeg) there`,
    '[report.pdf|attachment](upload://5Rk.pdf) (12 KB)',
    '![remote](https://img.example/r.png) and ![](javascript:alert)',
    '<img src="https://img.example/h.gif" alt="h"> <img src="/uploads/default/original/2X/' + SHA_A + '.png">',
    '<div class="x"><a href="https://ex.example/p">a <b>link</b></a><br>next &amp; <span>more</span></div>',
    '[url=https://ex.example]bb link[/url] [b]bold[/b] [img]https://img.example/bb.png[/img]',
    '@carol :wave: [date=2026-12-24] 1 < 2',
  ].join('\n');
  const r = convertDiscourseRaw(raw);
  assert.equal(r.text, [
    'look  there',
    'report.pdf (12 KB)',
    '[remote](https://img.example/r.png) and',
    '[h](https://img.example/h.gif)',
    '',
    '[a **link**](https://ex.example/p)',
    'next & more',
    '',
    '[bb link](https://ex.example) **bold** https://img.example/bb.png',
    '@carol :wave: [date=2026-12-24] 1 < 2',
  ].join('\n'));
  assert.deepEqual(r.uploads.map((u) => [u.sha1, u.inline, u.label]), [
    [SHA_A, true, 'cat pic'],
    [SHA_A, true, ''],
    [sha1FromBase62('5Rk'), false, 'report.pdf'],
  ]);
  assert.deepEqual(r.remoteImages, ['https://img.example/r.png', 'javascript:alert', 'https://img.example/h.gif', 'https://img.example/bb.png']);
});

test('markup: words Discourse hid in an HTML comment stay hidden, words it showed stay', () => {
  const text = (raw: string) => convertDiscourseRaw(raw).text;
  // In the middle of a sentence an unclosed comment is just words.
  assert.equal(text('before <!-- never closed, still here'), 'before <!-- never closed, still here');
  assert.equal(text('</textarea> hi <!-- still here'), 'hi <!-- still here');
  assert.equal(text('before <!-- gone -->after'), 'before after');
  // In raw HTML it hides the rest of the post.
  for (const start of ['<!--', '   <!--', '> <!--', '- <!--', '<div><!--', '<div>\nmore <!--', '<b>\n<!--', '<details><summary>x</summary> <!--']) {
    assert.ok(!text(`hello\n\n${start} secret\n\nsecret`).includes('secret'), start);
    assert.ok(text(`hello\n\n${start} secret`).startsWith('hello'), start);
  }
  assert.equal(text('hello\n<!-- secret'), 'hello');
});

test('markup: pictures inside an HTML comment are not brought over', () => {
  for (const raw of ['hi <!-- ![x](upload://abc123.png) -->', 'hi\n\n<!--\n![x](upload://abc123.png)', 'hi <!-- ![y](https://x.example/y.png) -->']) {
    const r = convertDiscourseRaw(raw);
    assert.deepEqual([r.text, r.uploads, r.remoteImages], ['hi', [], []], raw);
  }
});
