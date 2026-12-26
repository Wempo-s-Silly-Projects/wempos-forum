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

// The backup file as the owner has it: .sql, .gz, .zip or .tar(.gz).
import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateRawSync, gzipSync } from 'node:zlib';
import { sqlTextOpener } from '../api/import/forums/archive.ts';

interface Entry { name: string; data: Uint8Array; store?: boolean; locked?: boolean; method?: number; wide?: boolean; streamed?: boolean }

const bytes = (s: string): Uint8Array => new TextEncoder().encode(s);
const MAX32 = 0xffffffff;

/** A .zip made by hand, so its odd corners can be made too. The CRC is left
 *  at 0: the reader doesn't use it. */
function zip(entries: readonly Entry[], more: { comment?: string; wideEnd?: boolean } = {}): Uint8Array {
  const files: Buffer[] = [];
  const list: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name);
    const packed = e.store ? Buffer.from(e.data) : deflateRawSync(e.data);
    const method = e.method ?? (e.store ? 0 : 8);
    const flags = (e.locked ? 1 : 0) | (e.streamed ? 8 : 0);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(flags, 6);
    head.writeUInt16LE(method, 8);
    // Written while streaming: the sizes come after the data instead.
    if (!e.streamed) head.writeUInt32LE(packed.length, 18);
    head.writeUInt16LE(name.length, 26);
    const after = e.streamed ? Buffer.alloc(16) : Buffer.alloc(0);
    if (e.streamed) after.writeUInt32LE(0x08074b50, 0);
    files.push(head, name, packed, after);
    const extra = Buffer.alloc(e.wide ? 28 : 0);
    if (e.wide) {
      extra.writeUInt16LE(1, 0);
      extra.writeUInt16LE(24, 2);
      extra.writeBigUInt64LE(BigInt(e.data.length), 4);
      extra.writeBigUInt64LE(BigInt(packed.length), 12);
      extra.writeBigUInt64LE(BigInt(offset), 20);
    }
    const row = Buffer.alloc(46);
    row.writeUInt32LE(0x02014b50, 0);
    row.writeUInt16LE(flags, 8);
    row.writeUInt16LE(method, 10);
    row.writeUInt32LE(e.wide ? MAX32 : packed.length, 20);
    row.writeUInt32LE(e.wide ? MAX32 : e.data.length, 24);
    row.writeUInt16LE(name.length, 28);
    row.writeUInt16LE(extra.length, 30);
    row.writeUInt32LE(e.wide ? MAX32 : offset, 42);
    list.push(row, name, extra);
    offset += head.length + name.length + packed.length + after.length;
  }
  const listBytes = Buffer.concat(list);
  const wide = Buffer.alloc(more.wideEnd ? 76 : 0);
  if (more.wideEnd) {
    wide.writeUInt32LE(0x06064b50, 0);
    wide.writeBigUInt64LE(BigInt(entries.length), 32);
    wide.writeBigUInt64LE(BigInt(offset), 48);
    wide.writeUInt32LE(0x07064b50, 56);
  }
  const comment = Buffer.from(more.comment ?? '');
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(more.wideEnd ? 0xffff : entries.length, 10);
  end.writeUInt32LE(more.wideEnd ? MAX32 : offset, 16);
  end.writeUInt16LE(comment.length, 20);
  return new Uint8Array(Buffer.concat([...files, listBytes, wide, end, comment]));
}

function tar(entries: readonly Entry[]): Uint8Array {
  return new Uint8Array(Buffer.concat(entries.flatMap((e) => {
    const head = Buffer.alloc(512);
    head.write(e.name, 0);
    head.write(`${e.data.length.toString(8).padStart(11, '0')}\0`, 124);
    head.write('0', 156);
    head.write('ustar\0' + '00', 257);
    head.fill(' ', 148, 156);
    head.write(`${head.reduce((sum, b) => sum + b, 0).toString(8).padStart(6, '0')}\0 `, 148);
    return [head, Buffer.from(e.data), Buffer.alloc((512 - (e.data.length % 512)) % 512)];
  }).concat(Buffer.alloc(1024))));
}

/** Reads the file twice, as the readers do; the text without the ";" lines
 *  put between files. */
async function textOf(file: Uint8Array, size = 61): Promise<string> {
  const open = sqlTextOpener(async function* () {
    for (let i = 0; i < file.length; i += size) yield file.subarray(i, i + size);
  });
  const texts: string[] = [];
  for (let pass = 0; pass < 2; pass += 1) {
    let text = '';
    for await (const part of open()) text += part;
    texts.push(text.replaceAll('\n;\n', '|'));
  }
  assert.equal(texts[0], texts[1], 'the same text each time');
  return texts[0] ?? '';
}

const SQL = 'INSERT INTO t VALUES (1); -- caf\u00e9 '.repeat(20);

test('a bare .sql, a .gz and archives of either give the same text', async () => {
  const data = bytes(SQL);
  assert.equal(await textOf(data), SQL);
  assert.equal(await textOf(gzipSync(data)), SQL);
  for (const entry of [{ data }, { data, store: true }, { data, wide: true }, { data, streamed: true }]) {
    assert.equal(await textOf(zip([{ name: 'backup.sql', ...entry }])), `${SQL}|`);
  }
  assert.equal(await textOf(zip([{ name: 'b.sql.gz', data: gzipSync(data), store: true }])), `${SQL}|`);
  assert.equal(await textOf(tar([{ name: 'mysql/b.sql', data }])), `${SQL}|`);
  assert.equal(await textOf(gzipSync(tar([{ name: 'mysql/b.sql', data }]))), `${SQL}|`);
  assert.equal(await textOf(new Uint8Array()), '');
});

test('every .sql inside is read in order, and nothing else', async () => {
  const entries: Entry[] = [
    { name: 'readme.txt', data: bytes('not sql') }, { name: 'one.sql', data: bytes('one') }, { name: '__MACOSX/._one.sql', data: bytes('mac') },
    { name: '._one.sql', data: bytes('mac') }, { name: 'sub/TWO.SQL', data: bytes('two'), streamed: true }, { name: 'three.sql', data: bytes('three') },
  ];
  assert.equal(await textOf(zip(entries)), 'one|two|three|');
  assert.equal(await textOf(tar(entries)), 'one|two|three|');
  assert.equal(await textOf(zip(entries, { comment: 'made by hand', wideEnd: true })), 'one|two|three|');
});

test("a .zip that can't be read says what to do", async () => {
  const data = bytes(SQL);
  const good = zip([{ name: 'a.sql', data }]);
  await assert.rejects(textOf(zip([{ name: 'a.sql', data, locked: true }])), /has a password/);
  await assert.rejects(textOf(zip([{ name: 'a.sql', data, method: 14 }])), /packed in a way/);
  await assert.rejects(textOf(zip([{ name: 'a.txt', data }])), /no \.sql file/);
  await assert.rejects(textOf(tar([{ name: 'a.txt', data }])), /no \.sql file/);
  await assert.rejects(textOf(good.subarray(0, good.length - 30)), /damaged or cut short/);
  const crooked = (at: number, value: number): Uint8Array => {
    const copy = good.slice();
    new DataView(copy.buffer).setUint32(at, value, true);
    return copy;
  };
  // The list's place, its entry count and the file's place, all pointing off the end.
  await assert.rejects(textOf(crooked(good.length - 6, 0x7fffffff)), /damaged or cut short/);
  await assert.rejects(textOf(crooked(good.length - 12, 0xfffe)), /damaged or cut short/);
  await assert.rejects(textOf(crooked(good.length - 22 - 5 - 4, 0x7fffffff)), /damaged or cut short/);
});
