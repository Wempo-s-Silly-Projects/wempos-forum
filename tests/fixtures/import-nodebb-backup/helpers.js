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

// Small NodeBB backups for the tests, in every container the reader takes.
// `forum` is { hash: { key: fields }, zset: { key: [members] }, set: {...},
// list: {...} }; all people and posts in it are made up.
import { gzipSync } from "node:zlib";
import { copyBlock, tarArchive } from "../import-discourse/helpers.js";

const bytesOf = (text) => Buffer.from(String(text));
const le = (width, value) => {
  const out = Buffer.alloc(width);
  if (width === 8) out.writeBigInt64LE(BigInt(value));
  else if (width === 4) out.writeUInt32LE(value >>> 0);
  else out.writeUIntLE(value, 0, width);
  return out;
};

// ---- MongoDB ----

function bsonValue(value) {
  if (typeof value === "string") return [2, Buffer.concat([le(4, bytesOf(value).length + 1), bytesOf(value), le(1, 0)])];
  if (typeof value === "boolean") return [8, le(1, value ? 1 : 0)];
  if (typeof value === "bigint") return [18, le(8, value)];
  if (Number.isInteger(value) && Math.abs(value) < 2 ** 31) return [16, le(4, value)];
  if (typeof value === "number") {
    const double = Buffer.alloc(8);
    double.writeDoubleLE(value);
    return [1, double];
  }
  if (value === null) return [10, Buffer.alloc(0)];
  if (Buffer.isBuffer(value)) return [7, value]; // an object id
  return [Array.isArray(value) ? 4 : 3, bson(value)];
}

export function bson(fields) {
  const body = Buffer.concat(Object.entries(fields).flatMap(([name, value]) => {
    const [type, bytes] = bsonValue(value);
    return [le(1, type), bytesOf(name), le(1, 0), bytes];
  }));
  return Buffer.concat([le(4, body.length + 5), body, le(1, 0)]);
}

export function mongoDocuments({ hash = {}, zset = {}, set = {}, list = {} }) {
  const id = (n) => Buffer.concat([Buffer.alloc(8), le(4, n)]);
  const docs = [
    ...Object.entries(hash).map(([_key, fields]) => ({ _key, ...fields })),
    ...Object.entries(zset).flatMap(([_key, members]) => members.map((value, score) => ({ _key, value, score }))),
    ...Object.entries(set).map(([_key, members]) => ({ _key, members })),
    ...Object.entries(list).map(([_key, array]) => ({ _key, array })),
  ];
  return docs.map((doc, n) => bson({ _id: id(n), ...doc }));
}

const END = le(4, 0xffffffff);
const segment = (db, collection, docs) => [bson({ db, collection, EOF: false, CRC: 0n }), ...docs, END];
const eof = (db, collection) => [bson({ db, collection, EOF: true, CRC: 0n }), END];

/** `mongodump --archive`, collections mixed as its parallel dump mixes them. */
export function mongoArchive(forums) {
  const names = Object.keys(forums);
  const parts = [le(4, 0x8199e26d), bson({ concurrent_collections: 4, version: "0.1", server_version: "7.0.0", tool_version: "100.9.0" })];
  for (const db of names) for (const collection of ["sessions", "objects"]) parts.push(bson({ db, collection, metadata: "{}", size: 0, type: "" }));
  parts.push(END);
  for (const db of names) {
    const docs = mongoDocuments(forums[db]);
    const half = Math.ceil(docs.length / 2);
    parts.push(...segment(db, "objects", docs.slice(0, half)), ...segment(db, "sessions", [bson({ _id: "s", session: "topic:1" })]), ...segment(db, "objects", docs.slice(half)));
    parts.push(...eof(db, "sessions"), ...eof(db, "objects"));
  }
  return Buffer.concat(parts);
}

/** `mongodump` into a folder, packed as a .tar.gz. */
export const mongoFolder = (forum, { gzip = false } = {}) => gzipSync(tarArchive([
  { name: "dump/", data: "", type: "5" },
  { name: "dump/nodebb/objects.metadata.json", data: "{}" },
  { name: `dump/nodebb/objects.bson${gzip ? ".gz" : ""}`, data: gzip ? gzipSync(Buffer.concat(mongoDocuments(forum))) : Buffer.concat(mongoDocuments(forum)) },
  { name: "dump/nodebb/sessions.bson", data: bson({ _id: "s" }) },
]));

// ---- Postgres ----

export const pgDump = ({ hash = {}, zset = {}, set = {} }) => [
  "--\n-- PostgreSQL database dump\n--\n\nSET statement_timeout = 0;\n",
  copyBlock("legacy_hash", ["_key", "data", "type"], Object.entries(hash).map(([key, fields]) => [key, JSON.stringify(fields), "hash"])),
  copyBlock("legacy_set", ["_key", "member", "type"], Object.entries(set).flatMap(([key, members]) => members.map((member) => [key, member, "set"]))),
  copyBlock("legacy_zset", ["_key", "value", "score", "type"], Object.entries(zset).flatMap(([key, members]) => members.map((member, n) => [key, member, n, "zset"]))),
  "--\n-- PostgreSQL database dump complete\n--\n\n",
].join("");

// ---- Redis ----

const be = (width, value) => le(width, value).reverse();
const size = (n) => (n < 64 ? le(1, n) : n < 16384 ? Buffer.from([0x40 | (n >> 8), n & 255]) : Buffer.concat([Buffer.from([0x80]), be(4, n)]));

function redisString(text) {
  const bytes = bytesOf(text);
  if (/^-?\d{1,9}$/.test(text)) {
    const n = Number(text);
    if (n >= -128 && n < 128) return Buffer.from([0xc0, n & 255]);
    if (n >= -32768 && n < 32768) return Buffer.concat([Buffer.from([0xc1]), le(2, n & 0xffff)]);
    return Buffer.concat([Buffer.from([0xc2]), le(4, n)]);
  }
  return Buffer.concat([size(bytes.length), bytes]);
}

/** "aaaa..." as LZF packs it: one letter, then a piece that overlaps itself. */
export const lzfRepeat = (char, count) => Buffer.concat([Buffer.from([0xc3]), size(5), size(count), Buffer.from([0, char.charCodeAt(0), 0xe0, count - 1 - 9, 0])]);

function listpack(values) {
  const entries = values.map((value) => {
    const text = String(value);
    const n = /^-?\d{1,18}$/.test(text) ? BigInt(text) : null;
    let entry;
    if (n !== null && n >= 0 && n < 128) entry = Buffer.from([Number(n)]);
    else if (n !== null && n >= -4096 && n < 4096) entry = Buffer.from([0xc0 | ((Number(n) & 0x1fff) >> 8), Number(n) & 255]);
    else if (n !== null) entry = Buffer.concat([Buffer.from([0xf4]), le(8, n)]);
    else {
      const bytes = bytesOf(text);
      const head = bytes.length < 64 ? Buffer.from([0x80 | bytes.length]) : bytes.length < 4096 ? Buffer.from([0xe0 | (bytes.length >> 8), bytes.length & 255])
        : Buffer.concat([Buffer.from([0xf0]), le(4, bytes.length)]);
      entry = Buffer.concat([head, bytes]);
    }
    return Buffer.concat([entry, Buffer.alloc(entry.length < 128 ? 1 : entry.length < 16384 ? 2 : 3)]);
  });
  const body = Buffer.concat([...entries, Buffer.from([0xff])]);
  return Buffer.concat([le(4, body.length + 6), le(2, values.length), body]);
}

function ziplist(values) {
  let before = 0;
  const entries = values.map((value) => {
    const text = String(value);
    const n = /^-?\d{1,18}$/.test(text) ? BigInt(text) : null;
    const bytes = bytesOf(text);
    let entry;
    if (n !== null && n >= 0 && n <= 12) entry = Buffer.from([0xf1 + Number(n)]);
    else if (n !== null && n >= -128 && n < 128) entry = Buffer.from([0xfe, Number(n) & 255]);
    else if (n !== null && n >= -32768 && n < 32768) entry = Buffer.concat([Buffer.from([0xc0]), le(2, Number(n) & 0xffff)]);
    else if (n !== null) entry = Buffer.concat([Buffer.from([0xe0]), le(8, n)]);
    else if (bytes.length < 64) entry = Buffer.concat([Buffer.from([bytes.length]), bytes]);
    else if (bytes.length < 16384) entry = Buffer.concat([Buffer.from([0x40 | (bytes.length >> 8), bytes.length & 255]), bytes]);
    else entry = Buffer.concat([Buffer.from([0x80]), be(4, bytes.length), bytes]);
    const whole = Buffer.concat([before < 254 ? le(1, before) : Buffer.concat([Buffer.from([254]), le(4, before)]), entry]);
    before = whole.length;
    return whole;
  });
  const body = Buffer.concat([...entries, Buffer.from([0xff])]);
  return Buffer.concat([le(4, body.length + 10), le(4, body.length + 9 - before), le(2, values.length), body]);
}

const blob = (bytes) => Buffer.concat([size(bytes.length), bytes]);
const intset = (members) => Buffer.concat([le(4, 4), le(4, members.length), ...members.map((n) => le(4, Number(n)))]);
const isWhole = (members) => members.every((member) => /^\d{1,9}$/.test(member));

/** One dump.rdb. `packed`: "plain", "ziplist" (Redis 6) or "listpack" (7). */
export function redisDump({ hash = {}, zset = {}, set = {}, list = {} }, { packed = "listpack", version = 11, db = 0 } = {}) {
  const parts = [bytesOf(`REDIS${String(version).padStart(4, "0")}`), Buffer.from([250]), redisString("redis-ver"), redisString("7.2.0"),
    Buffer.from([254]), size(db), Buffer.from([251]), size(9), size(1), Buffer.from([252]), le(8, 1n), Buffer.from([0]), redisString("sess:abc"), redisString("topic:1")];
  const pack = packed === "ziplist" ? ziplist : listpack;
  const key = (type, name) => parts.push(Buffer.from([type]), redisString(name));
  for (const [name, fields] of Object.entries(hash)) {
    const flat = Object.entries(fields).flat().map(String);
    key({ plain: 4, ziplist: 13, listpack: 16 }[packed], name);
    parts.push(...(packed === "plain" ? [size(flat.length / 2), ...flat.map(redisString)] : [blob(pack(flat))]));
  }
  for (const [name, members] of Object.entries(zset)) {
    key({ plain: 5, ziplist: 12, listpack: 17 }[packed], name);
    parts.push(...(packed === "plain" ? [size(members.length), ...members.flatMap((member) => [redisString(member), Buffer.alloc(8)])]
      : [blob(pack(members.flatMap((member, n) => [member, n])))]));
  }
  for (const [name, members] of Object.entries(set)) {
    key(isWhole(members) ? 11 : packed === "listpack" ? 20 : 2, name);
    parts.push(...(isWhole(members) ? [blob(intset(members))] : packed === "listpack" ? [blob(listpack(members))] : [size(members.length), ...members.map(redisString)]));
  }
  for (const [name, values] of Object.entries(list)) {
    key(packed === "listpack" ? 18 : 14, name);
    parts.push(size(1), ...(packed === "listpack" ? [size(2)] : []), blob(pack(values)));
  }
  parts.push(Buffer.from([255]), Buffer.alloc(8));
  return Buffer.concat(parts);
}
