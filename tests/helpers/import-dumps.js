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

// What the tests of the Vanilla and bbPress readers share: made-up dumps out of
// plain rows, and the promises every reader makes.
import assert from "node:assert/strict";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

setFlagsFromString("--expose-gc");
/** So memory that is only waiting to be cleaned up isn't counted. */
const cleanUp = runInNewContext("gc");

const literal = (value) => {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") return String(value);
  return `'${value.replaceAll("\\", "\\\\").replaceAll("'", "\\'").replaceAll("\n", "\\n")}'`;
};

/** { table: [row, row] } -> SQL, in the order given. */
export function dump(tables) {
  return Object.entries(tables).map(([table, rows]) => {
    const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
    const names = columns.map((name) => `\`${name}\``).join(", ");
    const create = `CREATE TABLE \`${table}\` (\n${(columns.length > 0 ? columns : ["id"]).map((name) => `  \`${name}\` text`).join(",\n")}\n) ENGINE=InnoDB;\n`;
    const real = rows.filter((row) => !row.only_columns);
    if (real.length === 0) return create;
    return `${create}INSERT INTO \`${table}\` (${names}) VALUES\n${real.map((row) => `(${columns.map((name) => literal(row[name])).join(",")})`).join(",\n")};\n`;
  }).join("\n");
}

export const without = (tables, name) => Object.fromEntries(Object.entries(tables).filter(([table]) => table !== name));

export const opener = (text, size = 97) => async function* open() {
  for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size);
};

export async function collect(read, text, options = {}) {
  const batches = [];
  for await (const batch of read(typeof text === "function" ? text : opener(text), options)) batches.push(batch);
  const all = (name) => batches.flatMap((batch) => batch[name]);
  return { batches, posts: all("posts"), missing: all("missing"), members: all("members"), places: all("places") };
}

export const post = (r, id) => {
  const found = r.posts.find((p) => p.sourceId === id);
  assert.ok(found, `post ${id}`);
  return found;
};

export const missingPosts = (r) => Object.fromEntries(r.missing.filter((m) => m.kind === "post").map((m) => [m.sourceId, `${m.reason}: ${m.detail}`]));

/** Each row is one post or one missing item; starts, members and places come
 *  before what needs them. */
export function assertSound(r, ids) {
  const seen = [...r.posts.map((p) => p.sourceId), ...r.missing.filter((m) => m.kind === "post").map((m) => m.sourceId)];
  assert.deepEqual([...seen].sort(), [...ids].sort());
  const sent = { topics: new Set(), members: new Set(), places: new Set() };
  for (const batch of r.batches) {
    batch.members.forEach((m) => sent.members.add(m.sourceId));
    batch.places.forEach((p) => sent.places.add(p.sourceId));
    for (const p of batch.posts) {
      if (p.topicId === null) {
        assert.ok(p.sourceTopicId, `start ${p.sourceId} keeps its topic id`);
        sent.topics.add(p.sourceId);
      } else assert.ok(sent.topics.has(p.topicId), `reply ${p.sourceId} before its topic`);
      assert.ok(sent.members.has(p.authorId), `author of ${p.sourceId}`);
      assert.ok(sent.places.has(p.placeId), `place of ${p.sourceId}`);
    }
  }
}

/** Reads a generated dump without keeping anything; the memory it used at
 *  its highest, in MB, over what was there before. */
export async function streamed(read, chunks, options) {
  cleanUp();
  const before = process.memoryUsage().heapUsed;
  let posts = 0;
  let most = 0;
  let bytes = 0;
  const reopen = async function* open() {
    for (const chunk of chunks()) {
      bytes += chunk.length;
      yield chunk;
    }
  };
  for await (const batch of read(reopen, options)) {
    posts += batch.posts.length;
    if (posts % 5000 < batch.posts.length) {
      cleanUp();
      most = Math.max(most, process.memoryUsage().heapUsed - before);
    }
  }
  return { posts, megabytes: Math.round(most / 1e6), bytes };
}
