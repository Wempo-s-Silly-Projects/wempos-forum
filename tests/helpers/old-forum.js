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

// Made-up old-forum dumps for the import reader tests, and the checks that
// hold for every reader.
import assert from "node:assert/strict";

const value = (v) => (v === null ? "NULL" : typeof v === "number" ? String(v) : `'${String(v).replace(/\\/g, "\\\\").replace(/'/g, "\\'").replace(/\n/g, "\\n")}'`);

/** CREATE TABLE and INSERT for rows that all have the same columns. */
export function dumpTable(name, rows, columns = Object.keys(rows[0] ?? { id: 0 })) {
  const create = `CREATE TABLE \`${name}\` (\n${columns.map((c) => `  \`${c}\` text`).join(",\n")}\n) ENGINE=MyISAM;\n`;
  return rows.length === 0 ? create : create + insertRows(name, rows, columns);
}

/** Only the INSERT, for a table the dump has already. */
export function insertRows(name, rows, columns = Object.keys(rows[0])) {
  return `INSERT INTO \`${name}\`\n\t(${columns.map((c) => `\`${c}\``).join(", ")})\nVALUES ${rows.map((r) => `(${columns.map((c) => value(r[c])).join(", ")})`).join(",\n\t")};\n`;
}

/** When the made-up backups were read, in unix seconds. */
export const NOW = 1_800_000_000;
export const EARLIER = NOW - 60;
export const LATER = NOW + 60;
/** The names of the members who can still use their old password. */
export const canSignIn = ({ members }) => members.filter((m) => m.passwordHash).map((m) => m.displayName).sort();

export const source = (text, size = 97) => async function* () {
  for (let i = 0; i < text.length; i += size) yield text.slice(i, i + size);
};

/** Reads it all, and checks what must be true of every import. */
export async function readAll(reader, reopen, options = {}) {
  const all = { members: [], places: [], posts: [], missing: [], holes: [], perPage: undefined, addons: undefined };
  const started = new Set();
  const seen = { member: new Set(), place: new Set() };
  for await (const b of reader(reopen, { oldSiteUrl: "https://old.example/forum/", ...options, onAddons: (on) => { all.addons = on; } })) {
    b.members.forEach((m) => seen.member.add(m.sourceId));
    b.places.forEach((p) => seen.place.add(p.sourceId));
    for (const p of b.posts) {
      if (p.topicId === null) {
        assert.ok(p.sourceTopicId, `topic start ${p.sourceId} keeps its old topic id`);
        started.add(p.sourceId);
      } else assert.ok(started.has(p.topicId), `reply ${p.sourceId} before its topic`);
      assert.ok(seen.member.has(p.authorId), `author of ${p.sourceId} sent first`);
      assert.ok(seen.place.has(p.placeId), `place of ${p.sourceId} sent first`);
    }
    for (const key of ["members", "places", "posts", "missing"]) all[key].push(...b[key]);
    all.holes.push(...b.holes ?? []);
    all.perPage ??= b.perPage;
  }
  const lost = all.missing.filter((m) => m.kind === "post");
  const ids = [...all.posts, ...lost].map((p) => p.sourceId);
  assert.equal(new Set(ids).size, ids.length, "no post counted twice");
  return {
    ...all, ids: ids.sort((a, b) => a - b),
    post: (id) => all.posts.find((p) => p.sourceId === id) ?? assert.fail(`post ${id} didn't come`),
    why: (id) => { const m = lost.find((item) => item.sourceId === id) ?? assert.fail(`post ${id} isn't listed`); return [m.reason, m.detail]; },
  };
}
