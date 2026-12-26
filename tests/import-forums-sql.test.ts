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

// Streaming MySQL dump reader (api/import/forums/sql-dump.ts): escapes,
// comments, multi-row and column-less INSERTs, hex and _binary values,
// statements cut at every byte offset, skipped tables, .gz input.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { bytesToText, rows, type TableRow } from '../api/import/forums/sql-dump.ts';

async function* chunksOf(parts: readonly string[]): AsyncGenerator<string> {
  for (const p of parts) yield p;
}

async function all(parts: readonly string[], want: ReadonlySet<string> | ((t: string) => boolean), created?: string[]): Promise<TableRow[]> {
  const out: TableRow[] = [];
  const opts = created ? { onCreateTable: (t: string) => { created.push(t); } } : {};
  for await (const r of rows(chunksOf(parts), want, opts)) out.push(r);
  return out;
}

const SMALL = [
  '-- MySQL dump\n',
  '/*!40101 SET NAMES utf8mb4 */;\n',
  '# a hash comment; with a semicolon\n',
  'CREATE TABLE IF NOT EXISTS `db`.`t` (\n',
  '  `id` int NOT NULL,\n',
  "  `body` text DEFAULT 'a,b;c',\n",
  "  `kind` enum('x','y') DEFAULT 'x',\n",
  '  `key` int, -- a column called key\n',
  '  PRIMARY KEY (`id`), KEY `k` (`body`(10)), UNIQUE KEY `u` (`kind`)\n',
  ') ENGINE=InnoDB /* trailing */;\n',
  "INSERT INTO `t` VALUES (1,'it\\'s ''ok''; \\\"q\\\" \\\\ \\n\\r\\t\\0\\Z end','y',-7),",
  "(2,_binary 0x68692d686578,'x',1.5e3),(3,NULL,X'4142',b'101');\n",
  'INSERT IGNORE INTO skipme VALUES (1,\'a;b\'),(2,\'c\');\n',
  "REPLACE INTO t (`kind`,`id`) VALUES ('x',4);\n",
].join('');

const EXPECTED: TableRow[] = [
  { table: 't', row: { id: 1, body: "it's 'ok'; \"q\" \\ \n\r\t\0\x1a end", kind: 'y', key: -7 } },
  { table: 't', row: { id: 2, body: 'hi-hex', kind: 'x', key: 1500 } },
  { table: 't', row: { id: 3, body: null, kind: 'AB', key: 5 } },
  { table: 't', row: { kind: 'x', id: 4 } },
];

test('reads a dump in one chunk', async () => {
  const created: string[] = [];
  assert.deepEqual(await all([SMALL], new Set(['t']), created), EXPECTED);
  assert.deepEqual(created, ['t']);
});

test('same rows when the text is cut at every offset', async () => {
  for (let i = 0; i <= SMALL.length; i += 1) {
    const got = await all([SMALL.slice(0, i), SMALL.slice(i)], new Set(['t']));
    assert.deepEqual(got, EXPECTED, `cut at ${i}: ${JSON.stringify(SMALL.slice(Math.max(0, i - 5), i + 5))}`);
  }
});

test('same rows one character at a time, and in uneven pieces', async () => {
  assert.deepEqual(await all([...SMALL], new Set(['t'])), EXPECTED);
  const pieces: string[] = [];
  for (let i = 0, n = 1; i < SMALL.length; i += n, n = (n % 7) + 1) pieces.push(SMALL.slice(i, i + n));
  assert.deepEqual(await all(pieces, new Set(['t'])), EXPECTED);
});

test('tables not asked for are skipped', async () => {
  assert.deepEqual(await all([SMALL], new Set(['other'])), []);
  // Asked for, but the dump never said its columns: refuse rather than guess.
  await assert.rejects(all([SMALL], (t) => t === 'skipme'), /"skipme"/);
});

test('rows of a table with no CREATE TABLE and no column list: clear error', async () => {
  await assert.rejects(all(['INSERT INTO lonely VALUES (1);'], new Set(['lonely'])), /layout/);
});

test('a column list makes CREATE TABLE unnecessary; last statement may lack ";"', async () => {
  const got = await all(["INSERT INTO lonely (a, b) VALUES (1, 'x'), (2, '')"], new Set(['lonely']));
  assert.deepEqual(got, [{ table: 'lonely', row: { a: 1, b: 'x' } }, { table: 'lonely', row: { a: 2, b: '' } }]);
});

test('big integers stay exact as text', async () => {
  const got = await all(['INSERT INTO n (a) VALUES (9007199254740993), (-0.25);'], new Set(['n']));
  assert.deepEqual(got.map((r) => r.row.a), ['9007199254740993', -0.25]);
});

test('bytesToText: plain and gzip, in odd-sized chunks, multi-byte safe', async () => {
  const text = `${SMALL}-- café ☕ 𝄞\n`;
  const raw = new TextEncoder().encode(text);
  const gz = new Uint8Array(gzipSync(raw));
  for (const data of [raw, gz]) {
    async function* bytes(): AsyncGenerator<Uint8Array> {
      for (let i = 0; i < data.length; i += 3) yield data.slice(i, i + 3);
    }
    let out = '';
    for await (const t of bytesToText(bytes())) out += t;
    assert.equal(out, text);
    const got: TableRow[] = [];
    for await (const r of rows(bytesToText(bytes()), new Set(['t']))) got.push(r);
    assert.deepEqual(got, EXPECTED);
  }
});

test('values written as a function call', async () => {
  const one = async (value: string): Promise<unknown> => (await all([`INSERT INTO t (a) VALUES (${value});`], new Set(['t'])))[0]?.row.a;
  assert.equal(await one("UNHEX('436166C3A9')"), 'Caf\u00e9');
  assert.equal(await one("FROM_BASE64('Q2Fmw6k=')"), 'Caf\u00e9');
  assert.equal(await one("CONVERT('x' USING utf8mb4)"), 'x');
  assert.equal(await one("CAST('5' AS SIGNED)"), '5');
  assert.equal(await one('NOW()'), null);
  assert.equal(await one('UNHEX(NULL)'), null);
  await assert.rejects(one("AES_DECRYPT('x', 'y')"), /AES_DECRYPT\(\), which can't be read here/);
});

test('names in "ansi" quotes, and what follows the rows', async () => {
  const got = await all([`CREATE TABLE "t" (\n  "a" int,\n  "b" text\n);\nINSERT INTO "t" ("a", "b") VALUES (1,'x'),(2,'y') ON DUPLICATE KEY UPDATE "b" = VALUES("b");\nINSERT INTO "t" VALUES (3,'z');`], new Set(['t']));
  assert.deepEqual(got.map((r) => [r.row.a, r.row.b]), [[1, 'x'], [2, 'y'], [3, 'z']]);
});
