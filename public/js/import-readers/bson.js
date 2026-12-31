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

// MongoDB backups, streaming: what `mongodump` writes, as one archive file
// (--archive) or as a folder with a .bson file per collection. It runs in the
// owner's browser and holds one document at a time.
//
// Formats, read 2026-12-31:
//   archive: https://github.com/mongodb/mongo-tools/blob/master/common/archive/spec.md
//   BSON:    https://bsonspec.org/spec.html
import { ByteReader } from "./tar.js";

export const CUT_SHORT = "This backup ends in the middle. Was the download or the copy cut short?";
const DAMAGED = "This MongoDB backup looks damaged.";
export const ARCHIVE_MAGIC = 0x8199e26d;
const TERMINATOR = 0xffffffff;
const MIN_DOCUMENT = 5;
/** MongoDB's own limit, 16 MB and a little room (mongo-tools common/db). */
export const MAX_DOCUMENT = 16 * 1024 * 1024 + 16 * 1024;

const DOUBLE = 0x01;
const STRING = 0x02;
const DOCUMENT = 0x03;
const ARRAY = 0x04;
const BINARY = 0x05;
const BOOLEAN = 0x08;
const DATE = 0x09;
const REGEX = 0x0b;
const DB_POINTER = 0x0c;
const CODE = 0x0d;
const SYMBOL = 0x0e;
const CODE_WITH_SCOPE = 0x0f;
const INT32 = 0x10;
const INT64 = 0x12;
/** Types that always take the same room. */
const SIZES = new Map([[DOUBLE, 8], [0x06, 0], [0x07, 12], [BOOLEAN, 1], [DATE, 8], [0x0a, 0], [INT32, 4], [0x11, 8], [INT64, 8], [0x13, 16], [0x7f, 0], [0xff, 0]]);

const utf8 = new TextDecoder("utf-8");

/** Reads the document at `start` of `bytes`, element by element. */
class Document {
  bytes;
  view;
  end;
  start;

  constructor(bytes, start = 0) {
    this.bytes = bytes;
    this.start = start;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.end = start + this.length(start, MIN_DOCUMENT) - 1;
    if (this.end >= bytes.length || bytes[this.end] !== 0) throw new Error(DAMAGED);
  }

  length(at, least) {
    const size = at + 4 <= this.bytes.length ? this.view.getInt32(at, true) : -1;
    if (size < least) throw new Error(DAMAGED);
    return size;
  }

  afterText(at) {
    const nul = this.bytes.indexOf(0, at);
    if (nul === -1 || nul >= this.end) throw new Error(DAMAGED);
    return nul + 1;
  }

  /** How many bytes the value takes. */
  size(type, at) {
    const fixed = SIZES.get(type);
    if (fixed !== undefined) return fixed;
    if (type === STRING || type === CODE || type === SYMBOL) return 4 + this.length(at, 1);
    if (type === DOCUMENT || type === ARRAY) return this.length(at, MIN_DOCUMENT);
    if (type === BINARY) return 5 + this.length(at, 0);
    if (type === CODE_WITH_SCOPE) return this.length(at, 14);
    if (type === DB_POINTER) return 16 + this.length(at, 1);
    if (type === REGEX) return this.afterText(this.afterText(at)) - at;
    throw new Error(DAMAGED);
  }

  *elements() {
    let at = this.start + 4;
    while (at < this.end) {
      const type = this.bytes[at];
      const value = this.afterText(at + 1);
      const next = value + this.size(type, value);
      if (next > this.end) throw new Error(DAMAGED);
      yield { name: utf8.decode(this.bytes.subarray(at + 1, value - 1)), type, at: value };
      at = next;
    }
  }

  /** Text, numbers, true/false and lists of those; anything else is null. */
  value({ type, at }, isInList = false) {
    if (type === STRING) return utf8.decode(this.bytes.subarray(at + 4, at + 3 + this.view.getInt32(at, true)));
    if (type === INT32) return this.view.getInt32(at, true);
    if (type === INT64 || type === DATE) return Number(this.view.getBigInt64(at, true));
    if (type === DOUBLE) return this.view.getFloat64(at, true);
    if (type === BOOLEAN) return this.bytes[at] === 1;
    if (type !== ARRAY || isInList) return null;
    const list = new Document(this.bytes, at);
    return Array.from(list.elements(), (element) => list.value(element, true));
  }

  get(name) {
    for (const element of this.elements()) if (element.name === name) return this.value(element);
    return undefined;
  }

  /** Everything in it, as a plain object. */
  all() {
    return Object.fromEntries(Array.from(this.elements(), (element) => [element.name, this.value(element)]));
  }
}

const sizeAt = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0, true);

/** The next document's bytes, null at a terminator, undefined at the end of the file. */
async function nextDocument(reader, isWanted = true) {
  const head = await reader.exact(4);
  if (head.length === 0) return undefined;
  if (head.length < 4) throw new Error(CUT_SHORT);
  const size = sizeAt(head);
  if (size === TERMINATOR) return null;
  if (size < MIN_DOCUMENT || size > MAX_DOCUMENT) throw new Error(DAMAGED);
  if (!isWanted) {
    // The last byte is read, to notice a file that stops inside.
    await reader.skip(size - 5);
    if ((await reader.exact(1)).length < 1) throw new Error(CUT_SHORT);
    return head;
  }
  const rest = await reader.exact(size - 4);
  if (rest.length < size - 4) throw new Error(CUT_SHORT);
  const bytes = new Uint8Array(size);
  bytes.set(head);
  bytes.set(rest, 4);
  return bytes;
}

/** Every document of a .bson file. */
export async function* bsonDocuments(src) {
  const reader = new ByteReader(src);
  try {
    for (;;) {
      const bytes = await nextDocument(reader);
      if (bytes === undefined) return;
      if (bytes === null) throw new Error(DAMAGED);
      yield new Document(bytes);
    }
  } finally {
    await reader.close();
  }
}

/** { db, doc } for every document of the collections called `collection`. */
export async function* archiveDocuments(src, collection) {
  const reader = new ByteReader(src);
  const open = new Set(); // databases whose collection hasn't ended yet
  try {
    const magic = await reader.exact(4);
    if (magic.length < 4 || sizeAt(magic) !== ARCHIVE_MAGIC) throw new Error(DAMAGED);
    if (!(await nextDocument(reader))) throw new Error(CUT_SHORT);
    for (;;) {
      const bytes = await nextDocument(reader);
      if (bytes === undefined) throw new Error(CUT_SHORT);
      if (bytes === null) break;
      const about = new Document(bytes);
      if (about.get("collection") === collection) open.add(about.get("db"));
    }
    for (;;) {
      const bytes = await nextDocument(reader);
      if (bytes === undefined) break;
      if (bytes === null) throw new Error(DAMAGED);
      const { db, collection: name, EOF } = new Document(bytes).all();
      const isWanted = name === collection;
      if (isWanted && EOF === true) open.delete(db);
      for (;;) {
        const body = await nextDocument(reader, isWanted);
        if (body === undefined) throw new Error(CUT_SHORT);
        if (body === null) break;
        if (isWanted) yield { db, doc: new Document(body) };
      }
    }
    // Each collection says when it is done; one that didn't was cut off.
    if (open.size > 0) throw new Error(CUT_SHORT);
  } finally {
    await reader.close();
  }
}
