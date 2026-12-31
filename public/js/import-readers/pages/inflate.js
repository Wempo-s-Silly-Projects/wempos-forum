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

// Unpacks deflate and gzip a piece at a time and knows where the packed data
// ends. The browser's DecompressionStream doesn't, and a .warc.gz is one gzip
// member per saved page: without the ends a single damaged page would take
// everything after it along.
import { ByteReader } from "../tar.js";

/** Something in the file can't be read. `reason` is counted by the caller. */
export class Damaged extends Error {
  constructor(reason = "damaged") {
    super(`This part can't be read (${reason}).`);
    this.reason = reason;
  }
}

const KEEP_MAX_BYTES = 4 * 1024 * 1024;
/** Going back is for a few damaged records. A file with thousands that all claim to go on to the end would never be done. */
const REREAD_MAX_BYTES = 512 * 1024 * 1024;

function join(parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** A ByteReader that can look ahead, find a pattern, and go back to a mark
 *  as long as that isn't too far. */
export class Lookahead extends ByteReader {
  kept = null;
  keptBytes = 0;
  reread = 0;

  async pull() {
    while (!this.done) {
      const next = await this.it.next();
      if (next.done) {
        this.done = true;
        return null;
      }
      if (next.value.length === 0) continue;
      if (this.kept) {
        this.kept.push(next.value);
        this.keptBytes += next.value.length;
        if (this.keptBytes > KEEP_MAX_BYTES) this.kept = null;
      }
      return next.value;
    }
    return null;
  }

  async fill() {
    if (this.pos < this.chunk.length) return true;
    const next = await this.pull();
    if (!next) return false;
    this.chunk = next;
    this.pos = 0;
    return true;
  }

  /** What is buffered, at least `n` bytes of it unless the stream ends. */
  async atLeast(n) {
    while (this.chunk.length - this.pos < n) {
      const next = await this.pull();
      if (!next) break;
      this.chunk = this.pos === this.chunk.length ? next : join([this.chunk.subarray(this.pos), next]);
      this.pos = 0;
    }
    return this.chunk.subarray(this.pos);
  }

  mark() {
    this.kept = [this.chunk.subarray(this.pos)];
    this.keptBytes = this.kept[0].length;
  }

  /** Back to the mark. Stays put when that is too long ago. */
  rewind() {
    if (this.kept) this.reread += this.keptBytes - (this.chunk.length - this.pos);
    if (this.reread > REREAD_MAX_BYTES) this.kept = null;
    if (!this.kept) return;
    // One piece needs no copy: thousands of damaged records would each cost one.
    this.chunk = this.kept.length === 1 ? this.kept[0] : join(this.kept);
    this.pos = 0;
    this.kept = null;
  }

  /** The next line with its newline, at most `max` bytes; null at the end. */
  async line(max = 65_536) {
    const parts = [];
    let got = 0;
    while (got < max && (await this.fill())) {
      const nl = this.chunk.indexOf(10, this.pos);
      const part = await this.some(Math.min(max - got, nl < 0 ? max : nl + 1 - this.pos));
      parts.push(part);
      got += part.length;
      if (part[part.length - 1] === 10) break;
    }
    if (got === 0) return null;
    return parts.length === 1 ? parts[0] : join(parts);
  }

  /** Moves to the next place where `pattern` (bytes) starts. */
  async scan(pattern) {
    for (;;) {
      const b = await this.atLeast(pattern.length);
      const last = b.length - pattern.length;
      for (let i = b.indexOf(pattern[0]); i >= 0 && i <= last; i = b.indexOf(pattern[0], i + 1)) {
        if (pattern.every((x, k) => b[i + k] === x)) {
          this.pos += i;
          return true;
        }
      }
      if (last < 0) {
        this.pos = this.chunk.length;
        return false;
      }
      this.pos += last + 1;
    }
  }

  async *rest() {
    for (;;) {
      const part = await this.some(Infinity);
      if (!part) return;
      yield part;
    }
  }
}

const MAX_CODE_BITS = 15;
const FAST_BITS = 9;
const FAST_SIZE = 1 << FAST_BITS;
const WINDOW = 32_768;
const OUT_BYTES = 65_536;
const MAX_MATCH = 258;
const END_OF_BLOCK = 256;
/** The most a block's own code tables can take, in bytes. */
const TABLES_BYTES = 600;
/** Enough for any one symbol pair with its extra bits. */
const SYMBOL_BYTES = 8;

const LENGTH_BASE = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LENGTH_EXTRA = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
const CODE_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

/** A code table: short codes in one look, long ones by counting. */
function codeTable(lengths) {
  const count = new Uint16Array(MAX_CODE_BITS + 1);
  for (let i = 0; i < lengths.length; i += 1) count[lengths[i]] += 1;
  count[0] = 0;
  const first = new Uint16Array(MAX_CODE_BITS + 2);
  const start = new Uint16Array(MAX_CODE_BITS + 2);
  let left = 1;
  for (let len = 1; len <= MAX_CODE_BITS; len += 1) {
    left = left * 2 - count[len];
    if (left < 0) throw new Damaged();
    start[len + 1] = start[len] + count[len];
    first[len + 1] = (first[len] + count[len]) << 1;
  }
  const symbols = new Uint16Array(lengths.length);
  const fast = new Uint16Array(FAST_SIZE);
  const next = start.slice();
  for (let sym = 0; sym < lengths.length; sym += 1) {
    const len = lengths[sym];
    if (len === 0) continue;
    if (len <= FAST_BITS) {
      const code = first[len] + next[len] - start[len];
      let turned = 0;
      for (let i = 0; i < len; i += 1) if ((code >> i) & 1) turned |= 1 << (len - 1 - i);
      for (let i = turned; i < FAST_SIZE; i += 1 << len) fast[i] = (sym << 4) | len;
    }
    symbols[next[len]] = sym;
    next[len] += 1;
  }
  return { fast, count, symbols };
}

/** (symbol << 4 | code length) for a code the fast table hasn't got. */
function slowCode(table, bits) {
  let code = 0;
  let first = 0;
  let index = 0;
  for (let len = 1; len <= MAX_CODE_BITS; len += 1) {
    code |= (bits >>> (len - 1)) & 1;
    const n = table.count[len];
    if (code - first < n) return (table.symbols[index + code - first] << 4) | len;
    index += n;
    first = (first + n) << 1;
    code <<= 1;
  }
  throw new Damaged();
}

let fixed;
function fixedTables() {
  fixed ??= [
    codeTable(Uint8Array.from({ length: 288 }, (_, i) => (i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8))),
    codeTable(new Uint8Array(30).fill(5)),
  ];
  return fixed;
}

/** Bits out of a Lookahead's buffer. Whole bytes that weren't needed go back. */
class Bits {
  held = 0;
  count = 0;
  constructor(input) {
    this.input = input;
  }

  take(n) {
    const { input } = this;
    while (this.count < n) {
      if (input.pos >= input.chunk.length) throw new Damaged("cut-short");
      this.held |= input.chunk[input.pos++] << this.count;
      this.count += 8;
    }
    const value = this.held & ((1 << n) - 1);
    this.held >>>= n;
    this.count -= n;
    return value;
  }

  symbol(table) {
    const { input } = this;
    while (this.count < MAX_CODE_BITS && input.pos < input.chunk.length) {
      this.held |= input.chunk[input.pos++] << this.count;
      this.count += 8;
    }
    const hit = table.fast[this.held & (FAST_SIZE - 1)] || slowCode(table, this.held);
    const len = hit & 15;
    if (len > this.count) throw new Damaged("cut-short");
    this.held >>>= len;
    this.count -= len;
    return hit >> 4;
  }

  giveBack() {
    this.input.pos -= this.count >> 3;
    this.count &= 7;
    this.held &= (1 << this.count) - 1;
  }
}

function ownTables(bits) {
  const nLit = bits.take(5) + 257;
  const nDist = bits.take(5) + 1;
  const nCode = bits.take(4) + 4;
  if (nLit > 286 || nDist > 30) throw new Damaged();
  const codeLengths = new Uint8Array(19);
  for (let i = 0; i < nCode; i += 1) codeLengths[CODE_ORDER[i]] = bits.take(3);
  const codes = codeTable(codeLengths);
  const lengths = new Uint8Array(nLit + nDist);
  for (let i = 0; i < lengths.length; ) {
    const sym = bits.symbol(codes);
    if (sym < 16) {
      lengths[i++] = sym;
      continue;
    }
    if (sym === 16 && i === 0) throw new Damaged();
    const value = sym === 16 ? lengths[i - 1] : 0;
    const times = sym === 16 ? 3 + bits.take(2) : sym === 17 ? 3 + bits.take(3) : 11 + bits.take(7);
    if (i + times > lengths.length) throw new Damaged();
    lengths.fill(value, i, i + times);
    i += times;
  }
  return [codeTable(lengths.subarray(0, nLit)), codeTable(lengths.subarray(nLit))];
}

/** A room to unpack in, kept for the next one: a crawl has a member per page. */
let spareRoom = null;

/** One raw deflate stream; `input` is left at the first byte after it. What
 *  was unpacked before a fault comes out first, then Damaged is thrown. */
export async function* inflateRaw(input) {
  const bits = new Bits(input);
  const out = spareRoom ?? new Uint8Array(WINDOW + OUT_BYTES + MAX_MATCH);
  spareRoom = null;
  let from = 0;
  let at = 0;
  const takeOut = () => {
    const part = out.slice(from, at);
    if (at >= WINDOW + OUT_BYTES) {
      out.copyWithin(0, at - WINDOW, at);
      at = WINDOW;
    }
    from = at;
    return part;
  };
  /** Runs until the block ends (true), or the room or the input does. */
  const copyCodes = ([litTable, distTable]) => {
    while (at < WINDOW + OUT_BYTES && (input.done || input.chunk.length - input.pos >= SYMBOL_BYTES)) {
      const sym = bits.symbol(litTable);
      if (sym < END_OF_BLOCK) {
        out[at++] = sym;
        continue;
      }
      if (sym === END_OF_BLOCK) return true;
      if (sym > 285) throw new Damaged();
      let length = LENGTH_BASE[sym - 257] + bits.take(LENGTH_EXTRA[sym - 257]);
      const d = bits.symbol(distTable);
      if (d > 29) throw new Damaged();
      const back = DIST_BASE[d] + bits.take(DIST_EXTRA[d]);
      if (back > at) throw new Damaged();
      for (; length > 0; length -= 1, at += 1) out[at] = out[at - back];
    }
    return false;
  };
  try {
    for (let last = 0; last === 0; ) {
      bits.giveBack();
      await input.atLeast(TABLES_BYTES);
      last = bits.take(1);
      const type = bits.take(2);
      if (type === 3) throw new Damaged();
      if (type === 0) {
        bits.take(bits.count & 7);
        const size = bits.take(16);
        if ((bits.take(16) ^ 0xffff) !== size) throw new Damaged();
        bits.giveBack();
        for (let left = size; left > 0; ) {
          const part = await input.some(Math.min(left, WINDOW + OUT_BYTES - at));
          if (!part) throw new Damaged("cut-short");
          out.set(part, at);
          at += part.length;
          left -= part.length;
          if (at >= WINDOW + OUT_BYTES) yield takeOut();
        }
        continue;
      }
      const tables = type === 1 ? fixedTables() : ownTables(bits);
      while (!copyCodes(tables)) {
        if (at >= WINDOW + OUT_BYTES) yield takeOut();
        bits.giveBack();
        await input.atLeast(SYMBOL_BYTES);
      }
      if (at >= WINDOW + OUT_BYTES) yield takeOut();
    }
    bits.giveBack();
  } catch (error) {
    if (at > from) yield takeOut();
    throw error;
  }
  if (at > from) yield takeOut();
  spareRoom = out;
}

let crcTable;
function crc32(crc, bytes) {
  crcTable ??= Uint32Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c;
  });
  let c = crc;
  for (let i = 0; i < bytes.length; i += 1) c = crcTable[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return c;
}

const GZIP_MAGIC = [0x1f, 0x8b, 8];
const GZIP_CRC = 2;
const GZIP_EXTRA = 4;
const GZIP_NAME = 8;
const GZIP_COMMENT = 16;

export const looksLikeGzip = (b) => GZIP_MAGIC.every((x, i) => b[i] === x);

async function* member(input) {
  const head = await input.exact(10);
  if (head.length < 10) throw new Damaged("cut-short");
  const flags = head[3];
  if ((flags & 0xe0) !== 0) throw new Damaged();
  if (flags & GZIP_EXTRA) {
    const size = await input.exact(2);
    await input.skip((size[0] ?? 0) + (size[1] ?? 0) * 256);
  }
  for (const text of [GZIP_NAME, GZIP_COMMENT]) {
    if (flags & text) while (((await input.exact(1))[0] ?? 0) !== 0);
  }
  if (flags & GZIP_CRC) await input.skip(2);
  // The last piece waits for the checksum, so nobody takes a damaged page
  // for a whole one.
  let held = null;
  let crc = 0xffffffff;
  try {
    for await (const part of inflateRaw(input)) {
      if (held) yield held;
      held = part;
      crc = crc32(crc, part);
    }
  } catch (error) {
    if (held) yield held;
    throw error;
  }
  const tail = await input.exact(8);
  if (tail.length < 8) {
    if (held) yield held;
    throw new Damaged("cut-short");
  }
  if (new DataView(tail.buffer, tail.byteOffset, 8).getUint32(0, true) !== ((crc ^ 0xffffffff) >>> 0)) throw new Damaged();
  if (held) yield held;
}

/** All members of a gzip file as one stream. A damaged member makes next()
 *  throw Damaged once; the call after that goes on with the next member. */
export function gunzip(input) {
  let current = null;
  let recovering = false;
  let any = false;
  const step = async () => {
    for (;;) {
      if (!current) {
        const b = await input.atLeast(GZIP_MAGIC.length);
        if (b.length === 0) return { done: true, value: undefined };
        if (!looksLikeGzip(b)) {
          // Zeros after the last member are only padding.
          const padding = any && b[0] === 0;
          if (!(await input.scan(GZIP_MAGIC)) && padding) return { done: true, value: undefined };
          if (padding || recovering) continue;
          recovering = true;
          throw new Damaged();
        }
        input.mark();
        current = member(input);
      }
      try {
        const next = await current.next();
        if (!next.done) return next;
        current = null;
        recovering = false;
        any = true;
      } catch (error) {
        current = null;
        if (!(error instanceof Damaged)) throw error;
        input.rewind();
        await input.skip(1);
        await input.scan(GZIP_MAGIC);
        if (recovering) continue;
        recovering = true;
        throw error;
      }
    }
  };
  return {
    [Symbol.asyncIterator]() {
      return this;
    },
    next: step,
    async return() {
      await input.close();
      return { done: true, value: undefined };
    },
  };
}
