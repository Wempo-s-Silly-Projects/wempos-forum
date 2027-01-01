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

// A Redis dump.rdb, streaming: strings, hashes, sets and sorted sets, plain or
// in their packed forms (ziplist, listpack, intset). Lists are passed over;
// NodeBB keeps nothing in them that is needed here. It runs in the owner's
// browser and holds one key's packed value at a time.
//
// Formats (RDB 9 to 12), read 2026-12-31:
//   https://github.com/redis/redis/blob/7.4/src/rdb.h and rdb.c
//   https://github.com/redis/redis/blob/7.4/src/listpack.c, ziplist.c, intset.c
//   https://github.com/redis/redis/blob/7.4/src/lzf_d.c
import { CUT_SHORT } from "./bson.js";
import { ByteReader } from "./tar.js";

const DAMAGED = "This Redis backup looks damaged.";
const HEADER_BYTES = 9;
const NEWEST = 12;
/** One value in memory, at most. No post or list of rules comes near. */
const MAX_VALUE = 64 * 1024 * 1024;

const OP = { slotInfo: 244, functions: 245, idle: 248, freq: 249, aux: 250, resize: 251, expireMs: 252, expire: 253, selectDb: 254, end: 255 };
const TYPE = {
  string: 0, list: 1, set: 2, zsetText: 3, hash: 4, zset: 5, listZiplist: 10, setIntset: 11, zsetZiplist: 12, hashZiplist: 13,
  listQuick: 14, hashListpack: 16, zsetListpack: 17, listQuick2: 18, setListpack: 20,
};
const PACKED = new Map([
  [TYPE.setIntset, { read: intset, kind: "set" }], [TYPE.setListpack, { read: listpack, kind: "set" }],
  [TYPE.zsetZiplist, { read: ziplist, kind: "zset" }], [TYPE.zsetListpack, { read: listpack, kind: "zset" }],
  [TYPE.hashZiplist, { read: ziplist, kind: "hash" }], [TYPE.hashListpack, { read: listpack, kind: "hash" }],
]);

const utf8 = new TextDecoder("utf-8");
const viewOf = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

function text(bytes, at, size) {
  if (at + size > bytes.length) throw new Error(DAMAGED);
  return utf8.decode(bytes.subarray(at, at + size));
}

function lzf(input, size) {
  const out = new Uint8Array(size);
  let from = 0;
  let to = 0;
  while (from < input.length) {
    const control = input[from++];
    if (control < 32) {
      const run = control + 1;
      if (from + run > input.length || to + run > size) throw new Error(DAMAGED);
      out.set(input.subarray(from, from + run), to);
      from += run;
      to += run;
      continue;
    }
    let run = control >> 5;
    if (run === 7) run += input[from++] ?? 0;
    run += 2;
    let back = to - ((control & 31) << 8) - (input[from++] ?? 0) - 1;
    if (back < 0 || to + run > size) throw new Error(DAMAGED);
    // One at a time: the piece may overlap what it is writing.
    for (; run > 0; run -= 1) out[to++] = out[back++];
  }
  if (to !== size) throw new Error(DAMAGED);
  return out;
}

function* intset(bytes) {
  const view = viewOf(bytes);
  const width = view.getUint32(0, true);
  const count = view.getUint32(4, true);
  if (![2, 4, 8].includes(width) || 8 + width * count > bytes.length) throw new Error(DAMAGED);
  for (let i = 0, at = 8; i < count; i += 1, at += width) {
    yield String(width === 2 ? view.getInt16(at, true) : width === 4 ? view.getInt32(at, true) : view.getBigInt64(at, true));
  }
}

const int24 = (view, at) => (view.getUint16(at, true) | (view.getInt8(at + 2) << 16));

/** One listpack or ziplist number of these encodings: [bytes, reader]. */
const NUMBERS = {
  int8: [1, (view, at) => view.getInt8(at)], int16: [2, (view, at) => view.getInt16(at, true)], int24: [3, int24],
  int32: [4, (view, at) => view.getInt32(at, true)], int64: [8, (view, at) => view.getBigInt64(at, true)],
};
const LISTPACK_NUMBERS = new Map([[0xf1, NUMBERS.int16], [0xf2, NUMBERS.int24], [0xf3, NUMBERS.int32], [0xf4, NUMBERS.int64]]);
const ZIPLIST_NUMBERS = new Map([[0xc0, NUMBERS.int16], [0xd0, NUMBERS.int32], [0xe0, NUMBERS.int64], [0xf0, NUMBERS.int24], [0xfe, NUMBERS.int8]]);

/** Bytes of the length that follows a listpack entry, for walking back. */
const backLength = (size) => (size < 128 ? 1 : size < 16384 ? 2 : size < 2097152 ? 3 : size < 268435456 ? 4 : 5);

function* listpack(bytes) {
  const view = viewOf(bytes);
  let at = 6;
  while (bytes[at] !== 0xff) {
    const first = view.getUint8(at);
    let head = 1;
    let size = 0;
    let value;
    if (first < 0x80) value = String(first);
    else if (first < 0xc0) size = first & 0x3f;
    else if (first < 0xe0) {
      const raw = ((first & 0x1f) << 8) | view.getUint8(at + 1);
      value = String(raw >= 4096 ? raw - 8192 : raw);
      head = 2;
    } else if (first < 0xf0) {
      size = ((first & 0x0f) << 8) | view.getUint8(at + 1);
      head = 2;
    } else if (first === 0xf0) {
      size = view.getUint32(at + 1, true);
      head = 5;
    } else {
      const number = LISTPACK_NUMBERS.get(first);
      if (!number) throw new Error(DAMAGED);
      value = String(number[1](view, at + 1));
      head = 1 + number[0];
    }
    yield value ?? text(bytes, at + head, size);
    at += head + size + backLength(head + size);
  }
}

function* ziplist(bytes) {
  const view = viewOf(bytes);
  let at = 10;
  while (bytes[at] !== 0xff) {
    at += view.getUint8(at) === 254 ? 5 : 1;
    const first = view.getUint8(at);
    let head = 1;
    let size = 0;
    let value;
    if (first < 0x40) size = first;
    else if (first < 0x80) {
      size = ((first & 0x3f) << 8) | view.getUint8(at + 1);
      head = 2;
    } else if (first === 0x80) {
      size = view.getUint32(at + 1);
      head = 5;
    } else if (first > 0xf0 && first < 0xfe) value = String((first & 0x0f) - 1);
    else {
      const number = ZIPLIST_NUMBERS.get(first);
      if (!number) throw new Error(DAMAGED);
      value = String(number[1](view, at + 1));
      head = 1 + number[0];
    }
    yield value ?? text(bytes, at + head, size);
    at += head + size;
  }
}

/** The names of a packed value: every one of a set, every other of a sorted set. */
function* everyOther(values) {
  let isName = true;
  for (const value of values) {
    if (isName) yield value;
    isName = !isName;
  }
}

function toFields(values) {
  const list = [...values];
  if (list.length % 2 !== 0) throw new Error(DAMAGED);
  return Object.fromEntries(Array.from({ length: list.length / 2 }, (_, i) => [list[2 * i], list[2 * i + 1]]));
}

class RdbReader extends ByteReader {
  async bytes(size) {
    if (size > MAX_VALUE) throw new Error(DAMAGED);
    const got = await this.exact(size);
    if (got.length < size) throw new Error(CUT_SHORT);
    return got;
  }

  async pass(size) {
    if (size <= 0) return;
    if (!Number.isSafeInteger(size)) throw new Error(DAMAGED);
    // The last byte is read, to notice a file that stops inside.
    await this.skip(size - 1);
    await this.bytes(1);
  }

  async byte() {
    if (this.pos < this.chunk.length) return this.chunk[this.pos++];
    return (await this.bytes(1))[0];
  }

  /** { size }, or { encoding } for a string that is written in a special way. */
  async lengthOrEncoding() {
    const first = await this.byte();
    const kind = first >> 6;
    if (kind === 0) return { size: first & 0x3f };
    if (kind === 1) return { size: ((first & 0x3f) << 8) | (await this.byte()) };
    if (kind === 3) return { encoding: first & 0x3f };
    if (first === 0x80) return { size: viewOf(await this.bytes(4)).getUint32(0) };
    if (first !== 0x81) throw new Error(DAMAGED);
    const size = Number(viewOf(await this.bytes(8)).getBigUint64(0));
    if (!Number.isSafeInteger(size)) throw new Error(DAMAGED);
    return { size };
  }

  async length() {
    const { size } = await this.lengthOrEncoding();
    if (size === undefined) throw new Error(DAMAGED);
    return size;
  }

  /** A string's bytes, or a number that was written as one. */
  async raw() {
    const { size, encoding } = await this.lengthOrEncoding();
    if (size !== undefined) return this.bytes(size);
    if (encoding < 3) {
      const [width, read] = [NUMBERS.int8, NUMBERS.int16, NUMBERS.int32][encoding];
      return new TextEncoder().encode(String(read(viewOf(await this.bytes(width)), 0)));
    }
    if (encoding !== 3) throw new Error(DAMAGED);
    const packed = await this.length();
    const full = await this.length();
    if (full > MAX_VALUE) throw new Error(DAMAGED);
    return lzf(await this.bytes(packed), full);
  }

  async string() {
    return utf8.decode(await this.raw());
  }

  async passString() {
    const { size, encoding } = await this.lengthOrEncoding();
    if (size !== undefined) await this.pass(size);
    else if (encoding < 3) await this.pass(2 ** encoding);
    else if (encoding === 3) {
      const packed = await this.length();
      await this.length();
      await this.pass(packed);
    } else throw new Error(DAMAGED);
  }

  /** The score of a sorted set's member, which nobody needs. */
  async passScore(type) {
    if (type === TYPE.zset) return this.pass(8);
    const size = await this.byte(); // 253 to 255: not a number, and the infinities
    return size < 253 ? this.pass(size) : undefined;
  }

  async passValue(type) {
    if (type === TYPE.string || type === TYPE.listZiplist || PACKED.has(type)) return this.passString();
    const count = await this.length();
    for (let i = 0; i < count; i += 1) {
      if (type === TYPE.listQuick2) await this.length();
      await this.passString();
      if (type === TYPE.hash) await this.passString();
      else if (type === TYPE.zset || type === TYPE.zsetText) await this.passScore(type);
    }
    return undefined;
  }

  /** { fields } for a hash, { member } for each one of a set or sorted set. */
  async* values(type) {
    const packed = PACKED.get(type);
    if (packed) {
      const found = packed.read(await this.raw());
      if (packed.kind === "hash") yield { fields: toFields(found) };
      else for (const member of packed.kind === "zset" ? everyOther(found) : found) yield { member };
      return;
    }
    if (type !== TYPE.hash && type !== TYPE.set && type !== TYPE.zset && type !== TYPE.zsetText) {
      await this.passValue(type);
      return;
    }
    const count = await this.length();
    const pairs = [];
    for (let i = 0; i < count; i += 1) {
      const name = await this.string();
      if (type === TYPE.hash) pairs.push([name, await this.string()]);
      else {
        if (type !== TYPE.set) await this.passScore(type);
        yield { member: name };
      }
    }
    if (type === TYPE.hash) yield { fields: Object.fromEntries(pairs) };
  }
}

const KNOWN_TYPES = new Set(Object.values(TYPE));

export const looksLikeRdb = (first) => first.length >= 5 && utf8.decode(first.subarray(0, 5)) === "REDIS";

/** { db, key, fields } and { db, key, member } for the keys `want(key)` says yes to. */
export async function* rdbRecords(src, want) {
  const reader = new RdbReader(src);
  let db = "0";
  try {
    const head = utf8.decode(await reader.bytes(HEADER_BYTES));
    const version = /^REDIS(\d{4})$/.exec(head)?.[1];
    if (version === undefined) throw new Error(DAMAGED);
    if (Number(version) > NEWEST) throw new Error(`This Redis backup is of a newer kind (${Number(version)}) than we can read (${NEWEST}).`);
    for (;;) {
      const op = await reader.byte();
      if (op === OP.end) return;
      if (op === OP.selectDb) db = String(await reader.length());
      else if (op === OP.aux) {
        await reader.passString();
        await reader.passString();
      } else if (op === OP.functions) await reader.passString();
      else if (op === OP.idle) await reader.length();
      else if (op === OP.freq) await reader.pass(1);
      else if (op === OP.expire) await reader.pass(4);
      else if (op === OP.expireMs) await reader.pass(8);
      else if (op === OP.resize || op === OP.slotInfo) for (let i = op === OP.resize ? 2 : 3; i > 0; i -= 1) await reader.length();
      else {
        if (!KNOWN_TYPES.has(op)) throw new Error(`This Redis backup has a kind of value we can't read (${op}).`);
        const key = await reader.string();
        if (want(key)) for await (const value of reader.values(op)) yield { db, key, ...value };
        else await reader.passValue(op);
      }
    }
  } finally {
    await reader.close();
  }
}
