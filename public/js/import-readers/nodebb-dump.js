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

// Opens a NodeBB backup, whichever database the forum ran on, as one stream
// of records:
//   { db, key, fields }  an object, such as "topic:12"
//   { db, key, member }  one member of a set or sorted set
// NodeBB keeps everything under such keys, in all three databases:
//   MongoDB   one collection "objects": { _key, ...fields }, { _key, value,
//             score } per sorted set member, { _key, members: [...] }
//   Postgres  tables legacy_hash (_key, data as JSON), legacy_zset (_key,
//             value, score), legacy_set (_key, member)
//   Redis     hashes, sorted sets and sets
// Read 2026-12-31: https://github.com/NodeBB/NodeBB/tree/master/src/database
//
// The file may be a mongodump archive, one .bson, a dump.rdb, a plain pg_dump,
// or a .tar with one of those in it, each of them gzipped or not. A .zip is
// opened when it holds a .sql file.
import { sqlTextOpener } from "./archive.js";
import { ARCHIVE_MAGIC, archiveDocuments, bsonDocuments, CUT_SHORT, MAX_DOCUMENT } from "./bson.js";
import { copyRows } from "./pg-copy.js";
import { looksLikeRdb, rdbRecords } from "./redis-rdb.js";
import { bytesToText } from "./sql-dump.js";
import { gunzipIfNeeded, looksLikeTar, peek, prepend, readTar } from "./tar.js";

const COLLECTION = "objects";
const PEEK_BYTES = 512;
const ZIP_MAGIC = 0x04034b50;
const BACKUP_NAME = /(?:^|\/)(?:objects\.bson|[^/]+\.(?:rdb|sql|archive))(?:\.gz)?$/i;
const MAC_TWIN = /(?:^|\/)(?:__MACOSX\/|\._)/;

const TABLES = new Map([["legacy_hash", null], ["legacy_zset", new Set(["_key", "value"])], ["legacy_set", null]]);
const PG_END = /-- PostgreSQL database (?:cluster )?dump complete/;
const PG_END_CHARS = 4096;

const NOT_NODEBB = "This doesn't look like a NodeBB backup. Pick what mongodump or pg_dump wrote, or Redis's dump.rdb.";
const CUSTOM_PG = "This backup is in pg_dump's own packed format. Make a plain one: pg_dump --format=plain, and try again.";
const NONE_INSIDE = "This archive has no NodeBB database inside (objects.bson, dump.rdb or a .sql file). Is it the database backup?";
const DAMAGED = "This backup looks damaged or cut short. Make or download it again and try once more.";

const plain = (value) => (value === null || value === undefined ? "" : value);

function* fromDocument(db, doc, want) {
  const key = doc.get("_key");
  if (typeof key !== "string" || !want(key)) return;
  const fields = doc.all();
  if (Array.isArray(fields.members)) for (const member of fields.members) yield { db, key, member: String(plain(member)) };
  else if (Object.hasOwn(fields, "value") && Object.hasOwn(fields, "score")) yield { db, key, member: String(plain(fields.value)) };
  else yield { db, key, fields };
}

async function* mongoRecords(documents, want) {
  for await (const { db, doc } of documents) yield* fromDocument(db, doc, want);
}

async function* named(db, documents) {
  for await (const doc of documents) yield { db, doc };
}

async function* postgresRecords(text, want, name) {
  let end = "";
  let hasTables = false;
  async function* watched() {
    for await (const part of text) {
      end = (end + part).slice(-PG_END_CHARS);
      yield part;
    }
  }
  const onTable = (table) => { hasTables ||= table === "legacy_hash"; };
  for await (const { table, row } of copyRows(watched(), TABLES, onTable)) {
    const key = plain(row._key);
    if (!want(key)) continue;
    if (table !== "legacy_hash") {
      yield { db: name, key, member: plain(table === "legacy_zset" ? row.value : row.member) };
      continue;
    }
    // A line cut in half is no JSON.
    const fields = JSON.parse(plain(row.data));
    if (fields !== null && typeof fields === "object") yield { db: name, key, fields };
  }
  if (!hasTables) throw new Error(NOT_NODEBB);
  if (!PG_END.test(end)) throw new Error(CUT_SHORT);
}

const uint32 = (bytes) => (bytes.length >= 4 ? new DataView(bytes.buffer, bytes.byteOffset, 4).getUint32(0, true) : 0);
// Text can't start like this: four letters read as a size are far over the limit.
const looksLikeBson = (first) => first.length > 4 && uint32(first) >= 5 && uint32(first) <= MAX_DOCUMENT && first[4] <= 0x13;

/** One database, by what it starts with, not by its name. */
async function* databaseRecords(src, want, name) {
  const bytes = gunzipIfNeeded(src)[Symbol.asyncIterator]();
  const { head, first } = await peek(bytes, PEEK_BYTES);
  const all = prepend(head, bytes);
  if (uint32(first) === ARCHIVE_MAGIC) yield* mongoRecords(archiveDocuments(all, COLLECTION), want);
  else if (looksLikeRdb(first)) yield* rdbRecords(all, want);
  else if (looksLikeTar(first)) yield* tarRecords(all, want);
  else if (looksLikeBson(first)) yield* mongoRecords(named(name, bsonDocuments(all)), want);
  else if (new TextDecoder().decode(first.subarray(0, 5)) === "PGDMP") throw new Error(CUSTOM_PG);
  else if (first.includes(0)) throw new Error(NOT_NODEBB);
  else yield* postgresRecords(bytesToText(all), want, name);
}

/** Two databases in one archive stay apart by their names. */
async function* tarRecords(src, want) {
  let found = false;
  for await (const entry of readTar(src)) {
    if (entry.name === "toc.dat") throw new Error(CUSTOM_PG); // pg_dump --format=tar
    if (!BACKUP_NAME.test(entry.name) || MAC_TWIN.test(entry.name)) continue;
    found = true;
    for await (const record of databaseRecords(entry.body, want, entry.name)) yield { ...record, db: `${entry.name}:${record.db}` };
  }
  if (!found) throw new Error(NONE_INSIDE);
}

/** The records whose key `want` says yes to. Throws rather than ending early. */
export async function* nodebbRecords(reopen, want) {
  try {
    const raw = reopen()[Symbol.asyncIterator]();
    const { head, first } = await peek(raw, PEEK_BYTES);
    if (uint32(first) === ZIP_MAGIC) {
      await raw.return?.();
      yield* postgresRecords(sqlTextOpener(reopen)(), want, "");
    } else yield* databaseRecords(prepend(head, raw), want, "");
  } catch (cause) {
    // Reading past the end, half a JSON line or half a gzip file.
    if (cause instanceof RangeError || cause instanceof SyntaxError || cause instanceof TypeError) throw new Error(DAMAGED, { cause });
    throw cause;
  }
}
