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

// Finds the SQL in whatever file the owner was given: a bare .sql, a .gz, a
// .zip (phpMyAdmin's "zipped", or zipped by hand) or a .tar(.gz) (cPanel).
// Every .sql or .sql.gz inside an archive is read, one after the other: the
// readers pick out the forum's tables by name.
//
// A .zip is only read by its list of files, which sits at the very end, so
// the first look goes through the whole file once and keeps the end of it.
import { bytesToText } from "./sql-dump.js";
import { ByteReader, gunzipIfNeeded, looksLikeTar, peek, prepend, readTar, unpack } from "./tar.js";

const SQL_NAME = /\.sql(?:\.gz)?$/i;
/** macOS zips carry a "._name.sql" twin of each file, which isn't SQL. */
const MAC_TWIN = /(?:^|\/)(?:__MACOSX\/|\._)/;
const isSql = (name) => SQL_NAME.test(name) && !MAC_TWIN.test(name);

const TAR_HEADER = 512;
const ZIP_FILE = 0x04034b50;
const ZIP_LIST_ENTRY = 0x02014b50;
const ZIP_END = 0x06054b50;
const ZIP64_END = 0x06064b50;
const ZIP_END_BYTES = 22;
const ZIP_LIST_ENTRY_BYTES = 46;
const ZIP_FILE_BYTES = 30;
const ZIP64_END_BYTES = 56;
const ZIP64_LOCATOR_BYTES = 20;
const ZIP64_EXTRA = 1;
const UNIX_TIME_EXTRA = 0x5455;
const IN_ZIP64 = 0xffffffff;
const STORED = 0;
const DEFLATED = 8;
/** The end that is kept: room for a list of tens of thousands of files. */
const ZIP_TAIL_BYTES = 8 * 1024 * 1024;
const ZIP_LIST_MAX_BYTES = 256 * 1024 * 1024;

const ZIP_BROKEN = "This .zip file looks damaged or cut short. Unzip it on your computer and pick the .sql file inside.";
const ZIP_LOCKED = "This .zip file has a password. Unzip it on your computer and pick the .sql file inside.";
const ZIP_METHOD = "This .zip file is packed in a way we can't read. Unzip it on your computer and pick the .sql file inside.";
const NO_SQL = "This archive has no .sql file inside. Is it the database backup?";

const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

/** The last bytes of the file, and how long the file is. */
async function readTail(src) {
  let parts = [];
  let held = 0;
  let length = 0;
  for await (const part of src) {
    parts.push(part);
    held += part.length;
    length += part.length;
    let drop = 0;
    while (held - (parts[drop]?.length ?? held) >= ZIP_TAIL_BYTES) held -= parts[drop++]?.length ?? 0;
    if (drop > 0) parts = parts.slice(drop);
  }
  const tail = new Uint8Array(held);
  let at = 0;
  for (const part of parts) {
    tail.set(part, at);
    at += part.length;
  }
  return { tail, length };
}

/** An 8-byte size or place. Bigger than a number can hold is no real file. */
function big(v, at) {
  const n = Number(v.getBigUint64(at, true));
  if (!Number.isSafeInteger(n)) throw new Error(ZIP_BROKEN);
  return n;
}

/** Where the list of files starts, and how many there are. */
function findList(tail, length) {
  const v = view(tail);
  let end = tail.length - ZIP_END_BYTES;
  while (end >= 0 && !(v.getUint32(end, true) === ZIP_END && v.getUint16(end + 20, true) <= tail.length - end - ZIP_END_BYTES)) end -= 1;
  if (end < 0) throw new Error(ZIP_BROKEN);
  const start = length - tail.length;
  const offset = v.getUint32(end + 16, true);
  const count = v.getUint16(end + 10, true);
  if (offset !== IN_ZIP64 && count !== 0xffff) return { at: offset - start, count };
  const wide = end - ZIP64_LOCATOR_BYTES - ZIP64_END_BYTES;
  if (wide < 0 || v.getUint32(wide, true) !== ZIP64_END) throw new Error(ZIP_BROKEN);
  return { at: big(v, wide + 48) - start, count: big(v, wide + 32) };
}

/** Sizes over 4 GB sit in an extra field, only the ones that need it. */
function wideSizes(v, at, end, sizes) {
  for (let i = at; i + 4 <= end; i += 4 + v.getUint16(i + 2, true)) {
    if (v.getUint16(i, true) !== ZIP64_EXTRA) continue;
    let next = i + 4;
    const read = (n) => {
      if (n !== IN_ZIP64) return n;
      next += 8;
      return big(v, next - 8);
    };
    read(sizes.full);
    const size = read(sizes.size);
    return { size, offset: read(sizes.offset) };
  }
  return sizes;
}

const DAY_MS = 86_400_000;

/** When a file was last changed, in unix seconds. The plain field has no time
 *  zone, so it is read as UTC; the extra one is exact. */
function changedAt(v, at, extra, extraEnd) {
  for (let i = extra; i + 9 <= extraEnd; i += 4 + v.getUint16(i + 2, true)) {
    if (v.getUint16(i, true) === UNIX_TIME_EXTRA && (v.getUint8(i + 4) & 1) === 1) return v.getUint32(i + 5, true);
  }
  const time = v.getUint16(at + 12, true);
  const day = v.getUint16(at + 14, true);
  if (day === 0) return null;
  const ms = Date.UTC(1980 + (day >> 9), ((day >> 5) & 15) - 1, day & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2);
  return ms > Date.now() + DAY_MS ? null : ms / 1000;
}

/** Every file in a .zip, from the list at its end. A list too long for the
 *  tail is read again from the start when `reopen` is given. */
export async function zipList(src, reopen) {
  let { tail, length } = await readTail(src);
  const list = findList(tail, length);
  if (list.at < 0 && reopen) {
    const listStart = length - tail.length + list.at;
    if (listStart < 0 || length - listStart > ZIP_LIST_MAX_BYTES) throw new Error(ZIP_BROKEN);
    const again = new ByteReader(reopen());
    try {
      await again.skip(listStart);
      tail = await again.exact(length - listStart);
    } finally {
      await again.close();
    }
    list.at = 0;
  }
  const v = view(tail);
  const files = [];
  let at = list.at;
  for (let i = 0; i < list.count; i += 1) {
    if (at < 0 || at + ZIP_LIST_ENTRY_BYTES > tail.length || v.getUint32(at, true) !== ZIP_LIST_ENTRY) throw new Error(ZIP_BROKEN);
    const extra = at + ZIP_LIST_ENTRY_BYTES + v.getUint16(at + 28, true);
    const extraEnd = extra + v.getUint16(at + 30, true);
    if (extraEnd > tail.length) throw new Error(ZIP_BROKEN);
    files.push({
      name: new TextDecoder("utf-8").decode(tail.subarray(at + ZIP_LIST_ENTRY_BYTES, extra)),
      time: changedAt(v, at, extra, extraEnd),
      method: v.getUint16(at + 10, true), locked: (v.getUint16(at + 8, true) & 1) === 1,
      ...wideSizes(v, extra, extraEnd, { full: v.getUint32(at + 24, true), size: v.getUint32(at + 20, true), offset: v.getUint32(at + 42, true) }),
    });
    at = extraEnd + v.getUint16(at + 32, true);
  }
  return files.sort((a, b) => a.offset - b.offset);
}

async function zipFiles(src) {
  const wanted = (await zipList(src)).filter((f) => isSql(f.name));
  if (wanted.length === 0) throw new Error(NO_SQL);
  if (wanted.some((f) => f.locked)) throw new Error(ZIP_LOCKED);
  if (wanted.some((f) => f.method !== STORED && f.method !== DEFLATED)) throw new Error(ZIP_METHOD);
  return wanted;
}

/** The still packed bytes of each of `files` (from zipList), in their order.
 *  A body only has to be read as far as it is wanted. */
export async function* zipBodies(src, files) {
  const reader = new ByteReader(src);
  let pos = 0;
  const body = async function* (file) {
    if (file.offset !== pos) throw new Error(ZIP_BROKEN);
    const head = await reader.exact(ZIP_FILE_BYTES);
    pos += head.length;
    if (head.length < ZIP_FILE_BYTES || view(head).getUint32(0, true) !== ZIP_FILE) throw new Error(ZIP_BROKEN);
    const names = view(head).getUint16(26, true) + view(head).getUint16(28, true);
    await reader.skip(names);
    pos += names;
    let left = file.size;
    while (left > 0) {
      const part = await reader.some(left);
      if (!part) throw new Error(ZIP_BROKEN);
      left -= part.length;
      pos += part.length;
      yield part;
    }
  };
  try {
    for (const file of files) {
      const gap = Math.max(0, file.offset - pos);
      await reader.skip(gap);
      pos += gap;
      yield { file, body: body(file) };
    }
  } finally {
    await reader.close();
  }
}

async function* zipText(src, files) {
  for await (const { file, body } of zipBodies(src, files)) {
    yield* bytesToText(file.method === DEFLATED ? unpack(body, "deflate-raw") : body);
    yield ENDS_STATEMENT;
  }
}

/** Between two files, so the last statement of one can't run into the next. */
const ENDS_STATEMENT = "\n;\n";

async function* tarText(src) {
  let found = false;
  for await (const entry of readTar(src)) {
    if (!isSql(entry.name)) continue;
    found = true;
    yield* bytesToText(entry.body);
    yield ENDS_STATEMENT;
  }
  if (!found) throw new Error(NO_SQL);
}

/** A backup file -> a function that gives its SQL text, from the start, each
 *  time it is called. */
export function sqlTextOpener(reopen) {
  let files;
  return async function* open() {
    if (files) {
      yield* zipText(reopen(), files);
      return;
    }
    const raw = reopen()[Symbol.asyncIterator]();
    const start = await peek(raw, 4);
    const whole = prepend(start.head, raw);
    if (start.first.length === 4 && view(start.first).getUint32(0, true) === ZIP_FILE) {
      files = await zipFiles(whole);
      yield* zipText(reopen(), files);
      return;
    }
    const plain = gunzipIfNeeded(whole);
    const { head, first } = await peek(plain, TAR_HEADER);
    const rest = prepend(head, plain);
    yield* looksLikeTar(first) ? tarText(rest) : bytesToText(rest);
  };
}
