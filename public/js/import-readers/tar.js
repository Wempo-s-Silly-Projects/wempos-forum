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

// Streaming tar reader (ustar, pax and GNU long names) for the Discourse
// backup, which is a .tar.gz holding dump.sql.gz and the uploads folder.
// It runs in the owner's browser on a file that can be many GB, so it holds
// one 512-byte header at a time and hands each file's body out as a stream.
//
// Only standard web APIs (DecompressionStream, ReadableStream): no Node.
//
// Rules for callers: read (or ignore) an entry's body before asking for the
// next entry. Whatever is left unread is skipped then; the old body stops
// giving bytes once the next entry is asked for.

                           
                                                         
               
                            
               
                          
                                  
 

const BLOCK = 512;
const GZIP_MAGIC_0 = 0x1f;
const GZIP_MAGIC_1 = 0x8b;
/** A pax or GNU long-name header bigger than this isn't a real backup. */
const MAX_META_BYTES = 1 << 20;

const CUT_SHORT = 'This tar file ends in the middle of a file. Was the download cut short?';
const TYPE_FILE = new Set(['0', '\0', '7']);
const TYPE_GNU_LONGNAME = 'L';
const TYPE_PAX = 'x';
const TYPE_PAX_GLOBAL = 'g';

/** Pulls exact byte counts out of a chunk stream. */
export class ByteReader {
                   it                           ;
          chunk             = new Uint8Array(0);
          pos = 0;
          done = false;

  constructor(src                           ) {
    this.it = src[Symbol.asyncIterator]();
  }

          async fill()                   {
    while (this.pos >= this.chunk.length) {
      if (this.done) return false;
      const next = await this.it.next();
      if (next.done) {
        this.done = true;
        return false;
      }
      this.chunk = next.value;
      this.pos = 0;
    }
    return true;
  }

  /** Up to `max` bytes (fewer only at the end), as views of the input. */
  async some(max        )                             {
    if (max <= 0 || !(await this.fill())) return null;
    const end = Math.min(this.chunk.length, this.pos + max);
    const part = this.chunk.subarray(this.pos, end);
    this.pos = end;
    return part;
  }

  /** Exactly `n` bytes, or fewer if the stream ends first. */
  async exact(n        )                      {
    const out = new Uint8Array(n);
    let got = 0;
    while (got < n) {
      const part = await this.some(n - got);
      if (!part) return out.subarray(0, got);
      out.set(part, got);
      got += part.length;
    }
    return out;
  }

  async skip(n        )                {
    let left = n;
    while (left > 0) {
      const part = await this.some(left);
      if (!part) return;
      left -= part.length;
    }
  }

  async close()                {
    await this.it.return?.();
  }
}

function cString(b            , start        , len        )         {
  const field = b.subarray(start, start + len);
  const nul = field.indexOf(0);
  return new TextDecoder('utf-8').decode(nul === -1 ? field : field.subarray(0, nul));
}

/** Octal number field, or GNU base-256 when the top bit is set. */
function numberField(b            , start        , len        )         {
  const first = b[start] ?? 0;
  if ((first & 0x80) !== 0) {
    let n = first & 0x7f;
    for (let i = start + 1; i < start + len; i++) n = n * 256 + (b[i] ?? 0);
    return n;
  }
  const t = cString(b, start, len).trim();
  if (t === '') return 0;
  if (!/^[0-7]+$/.test(t)) throw new Error('This tar file looks damaged (a size is not a number).');
  return parseInt(t, 8);
}

function checksumOk(b            )          {
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 0x20 : (b[i] ?? 0);
  const stored = cString(b, 148, 8).trim();
  return stored !== '' && /^[0-7]+$/.test(stored) && parseInt(stored, 8) === sum;
}

function isZeroBlock(b            )          {
  for (const x of b) if (x !== 0) return false;
  return true;
}

/** True when `b` (at least 512 bytes) starts with a tar header. */
export function looksLikeTar(b            )          {
  return b.length >= BLOCK && checksumOk(b.subarray(0, BLOCK));
}

function cleanName(name        )         {
  return name.replace(/^(\.\/)+/, '').replace(/^\/+/, '');
}

/** pax records: "<len> key=value\n" repeated. */
function paxRecords(bytes            )                      {
  const text = new TextDecoder('utf-8').decode(bytes);
  const out = new Map                ();
  let i = 0;
  while (i < text.length) {
    const sp = text.indexOf(' ', i);
    if (sp === -1) break;
    const len = Number(text.slice(i, sp));
    if (!Number.isInteger(len) || len <= 0) break;
    // len counts bytes; records here are ASCII keys and UTF-8 paths, so
    // read up to the newline instead of trusting the count for slicing.
    const nl = text.indexOf('\n', sp);
    if (nl === -1) break;
    const rec = text.slice(sp + 1, nl);
    const eq = rec.indexOf('=');
    if (eq > 0) out.set(rec.slice(0, eq), rec.slice(eq + 1));
    i = nl + 1;
  }
  return out;
}

function padding(size        )         {
  return (BLOCK - (size % BLOCK)) % BLOCK;
}

async function readMeta(r            , size        )                      {
  if (size > MAX_META_BYTES) throw new Error('This tar file looks damaged (a header is too big).');
  const bytes = await r.exact(size);
  await r.skip(padding(size));
  return bytes;
}

/** Every regular file in a tar stream, in archive order. */
export async function* readTar(src                           )                           {
  const r = new ByteReader(src);
  let longName                = null;
  let paxPath                = null;
  let paxSize                = null;
  try {
    for (;;) {
      const header = await r.exact(BLOCK);
      if (header.length === 0 || isZeroBlock(header)) return;
      if (header.length < BLOCK) throw new Error(CUT_SHORT);
      if (!checksumOk(header)) throw new Error("This doesn't look like a tar backup (bad header).");
      const type = String.fromCharCode(header[156] ?? 0);
      let size = numberField(header, 124, 12);
      if (type === TYPE_GNU_LONGNAME) {
        longName = cString(await readMeta(r, size), 0, size);
        continue;
      }
      if (type === TYPE_PAX || type === TYPE_PAX_GLOBAL) {
        const rec = paxRecords(await readMeta(r, size));
        if (type === TYPE_PAX) {
          paxPath = rec.get('path') ?? null;
          const s = rec.get('size');
          paxSize = s !== undefined && /^\d+$/.test(s) ? Number(s) : null;
        }
        continue;
      }
      if (paxSize !== null) size = paxSize;
      const ustar = cString(header, 257, 6) === 'ustar';
      const prefix = ustar ? cString(header, 345, 155) : '';
      const plain = cString(header, 0, 100);
      const name = cleanName(paxPath ?? longName ?? (prefix !== '' ? `${prefix}/${plain}` : plain));
      longName = null;
      paxPath = null;
      paxSize = null;
      if (!TYPE_FILE.has(type)) {
        await r.skip(size + padding(size));
        continue;
      }
      let left = size;
      let live = true;
      const body                            = {
        async *[Symbol.asyncIterator]() {
          while (live && left > 0) {
            const part = await r.some(left);
            if (!part) throw new Error(CUT_SHORT);
            left -= part.length;
            yield part;
          }
        },
      };
      yield { name, size, body };
      live = false;
      await r.skip(left + padding(size));
    }
  } finally {
    await r.close();
  }
}

/** A gzip or raw deflate stream, unpacked. */
export async function* unpack(src                           , format                        )                             {
  const it = src[Symbol.asyncIterator]();
  const source = new ReadableStream            ({
    async pull(controller) {
      const next = await it.next();
      if (next.done) controller.close();
      else controller.enqueue(next.value);
    },
    async cancel() {
      await it.return?.();
    },
  });
  const reader = source.pipeThrough(new DecompressionStream(format)).getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

/** Gunzips the stream when it starts with the gzip magic, else passes it on. */
export async function* gunzipIfNeeded(src                           )                             {
  const it = src[Symbol.asyncIterator]();
  const { head, first } = await peek(it, 2);
  const all = prepend(head, it);
  yield* first[0] === GZIP_MAGIC_0 && first[1] === GZIP_MAGIC_1 ? unpack(all, 'gzip') : all;
}

/** The first `size` bytes (fewer if the stream is shorter), and the chunks
 *  they came in, for prepend(). */
export async function peek(it                           , size        )                                                     {
  const head               = [];
  const first = new Uint8Array(size);
  let got = 0;
  while (got < size) {
    const next = await it.next();
    if (next.done) break;
    head.push(next.value);
    const part = next.value.subarray(0, size - got);
    first.set(part, got);
    got += part.length;
  }
  return { head, first: first.subarray(0, got) };
}

/** Puts already-read bytes back in front of the rest of a stream. */
export async function* prepend(head                       , rest                           )                             {
  try {
    for (const h of head) if (h.length > 0) yield h;
    for (;;) {
      const n = await rest.next();
      if (n.done) return;
      yield n.value;
    }
  } finally {
    await rest.return?.();
  }
}
