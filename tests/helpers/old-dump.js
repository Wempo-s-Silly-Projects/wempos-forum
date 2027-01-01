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

// Made-up database dumps for the vBulletin and WoltLab readers, and the
// checks every reader has to pass.
import assert from "node:assert/strict";
import { rows } from "../../public/js/import-readers/sql-dump.js";

const quote = (v) => (v === null ? "NULL" : typeof v === "number" ? String(v) : `'${v.replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n")}'`);

/** CREATE TABLE and one INSERT; rows are objects, a missing column is ''. */
export function table(name, columns, list = []) {
  const names = columns.split(" ");
  for (const row of list) for (const key of Object.keys(row)) assert.ok(names.includes(key), `${name}.${key}`);
  const values = list.map((row) => `(${names.map((c) => quote(row[c] === undefined ? "" : row[c])).join(",")})`);
  return `CREATE TABLE \`${name}\` (\n${names.map((c) => `  \`${c}\` text`).join(",\n")}\n) ENGINE=InnoDB;\n${
    values.length > 0 ? `INSERT INTO \`${name}\` VALUES ${values.join(",\n")};\n` : ""}`;
}

export const source = (text, size = 211) => async function* () {
  for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size);
};

export async function collect(reader, text, options = {}) {
  const batches = [];
  for await (const b of reader(typeof text === "function" ? text : source(text), options)) batches.push(b);
  return {
    batches, posts: batches.flatMap((b) => b.posts), missing: batches.flatMap((b) => b.missing), members: batches.flatMap((b) => b.members), places: batches.flatMap((b) => b.places),
  };
}

/** Every row is one post or one missing post, and nothing comes before what it needs. */
export async function assertWhole(result, text, postTable, without = 0) {
  let count = 0;
  for await (const r of rows(source(text)(), new Set([postTable]))) count += r.table === postTable ? 1 : 0;
  const ids = [...result.posts, ...result.missing.filter((m) => m.kind === "post")].map((p) => p.sourceId);
  assert.equal(ids.length, count - without, "imported + missing posts = rows in the dump");
  assert.equal(new Set(ids).size, ids.length, "no post counted twice");
  const seen = { members: new Set(), places: new Set(), topics: new Set() };
  for (const b of result.batches) {
    b.members.forEach((m) => seen.members.add(m.sourceId));
    b.places.forEach((p) => seen.places.add(p.sourceId));
    for (const p of b.posts) {
      if (p.topicId === null) seen.topics.add(p.sourceId);
      else assert.ok(seen.topics.has(p.topicId), `reply ${p.sourceId} before its topic`);
      assert.equal(p.topicId === null, typeof p.sourceTopicId === "string");
      assert.ok(seen.members.has(p.authorId), `author of ${p.sourceId}`);
      assert.ok(seen.places.has(p.placeId), `place of ${p.sourceId}`);
    }
  }
}

export const byId = (result, id) => {
  const post = result.posts.find((p) => p.sourceId === id);
  assert.ok(post, `post ${id}`);
  return post;
};

/** Post id -> why it stayed behind. */
export const leftOut = (result) => Object.fromEntries(result.missing.filter((m) => m.kind === "post").map((m) => [m.sourceId, m.detail ?? m.reason]));

const EVERY = 5000;

/** Reads a dump that is made up while it is read, and says how much more
 *  memory it held on to at the end than early on. Needs global.gc. */
export async function growthOf(reader, reopen, options) {
  const held = [];
  let posts = 0;
  for await (const batch of reader(reopen, options)) {
    const before = Math.floor(posts / EVERY);
    posts += batch.posts.length;
    if (Math.floor(posts / EVERY) === before) continue;
    globalThis.gc();
    held.push(process.memoryUsage().heapUsed);
  }
  return { posts, grown: Math.max(...held) - held[0] };
}
