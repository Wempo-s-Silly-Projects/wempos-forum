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

// Where packed old forums are (migration 0162): which ids belong to one, and
// getting a row out. Most forums have none, so that is remembered for a minute
// and costs them nothing.
import { db, rows, unlessTableMissing } from "../core/db.js";

const REMEMBER_MS = 60_000;
const known = new WeakMap(); // database -> { until, forums }

/** After an import opens or goes. Other copies of the Worker notice within a minute. */
export const forgetPackedForums = (env) => known.delete(db(env));

/** The open ones, newest first: [{ id, source, engine, firstPost, lastPost, firstMember, lastMember }]. */
export async function packedForums(env) {
  const database = db(env);
  const cached = known.get(database);
  if (cached && cached.until > Date.now()) return cached.forums;
  const found = await unlessTableMissing("packed_forums", rows(database.prepare(
    "SELECT id, source, engine, first_post, last_post, first_member, last_member FROM packed_forums WHERE status = 'open' ORDER BY id DESC LIMIT 100",
  ))) ?? [];
  const forums = found.map((row) => ({
    id: Number(row.id), source: row.source, engine: row.engine, firstPost: Number(row.first_post), lastPost: Number(row.last_post),
    firstMember: Number(row.first_member), lastMember: Number(row.last_member),
  }));
  known.set(database, { until: Date.now() + REMEMBER_MS, forums });
  return forums;
}

export const hasPackedForums = async (env) => (await packedForums(env)).length > 0;
export const isPackedPostId = async (env, id) => (await packedForums(env)).some(({ firstPost, lastPost }) => firstPost <= id && id <= lastPost);
export const isPackedMemberId = async (env, id) => (await packedForums(env)).some(({ firstMember, lastMember }) => firstMember <= id && id <= lastMember);

/** What packed_clean_work (migration 0164) calls the tables. The triggers there use the same numbers. */
export const CLEAN = Object.freeze({ members: 1, secrets: 2, names: 3, threads: 4, cards: 5, lists: 6, pictures: 7 });

/** Puts the rows of `table` that hold these ids on the work list of the job that rewrites packs (clean.js). */
export function toCleanStatement(env, table, ids) {
  if (!RANGE_TABLES.has(`packed_${table}`)) throw new Error("no such packed table");
  return db(env).prepare(
    `INSERT OR IGNORE INTO packed_clean_work (kind, id) SELECT ${CLEAN[table]}, t.first_id FROM json_each(?) ` +
      `JOIN packed_${table} t ON t.first_id = (SELECT MAX(first_id) FROM packed_${table} WHERE first_id <= value) AND t.last_id >= value`,
  ).bind(JSON.stringify(ids));
}

// D1 hands a blob over as a list of numbers, which takes the Worker three times
// as long to read as this (measured in workerd, 2026-12-31).
export function bytesFromHex(hex) {
  if (Uint8Array.fromHex) return Uint8Array.fromHex(hex);
  const bytes = new Uint8Array(hex.length / 2);
  for (let at = 0; at < bytes.length; at += 1) bytes[at] = Number.parseInt(hex.slice(at * 2, at * 2 + 2), 16);
  return bytes;
}

const RANGE_TABLES = new Set(["packed_threads", "packed_cards", "packed_members", "packed_secrets"]);

/** The row of `table` that holds this id: { first, last, bytes }, or null. */
export async function rangeWith(env, table, id) {
  if (!RANGE_TABLES.has(table)) throw new Error("no such packed table");
  const row = await db(env).prepare(
    `SELECT first_id, last_id, hex(data) AS data FROM ${table} WHERE first_id <= ? ORDER BY first_id DESC LIMIT 1`,
  ).bind(id).first();
  return row && Number(row.last_id) >= id ? { first: Number(row.first_id), last: Number(row.last_id), bytes: bytesFromHex(row.data) } : null;
}

/** Just its bytes. */
export const rowWith = async (env, table, id) => (await rangeWith(env, table, id))?.bytes ?? null;

/** The same for many ids: every row that holds one of them. */
export async function rowsWith(env, table, ids) {
  if (!RANGE_TABLES.has(table)) throw new Error("no such packed table");
  if (!ids.length) return [];
  const found = await rows(db(env).prepare(
    `SELECT hex(data) AS data FROM ${table} WHERE first_id IN (SELECT (SELECT MAX(first_id) FROM ${table} WHERE first_id <= value) FROM json_each(?))`,
  ).bind(JSON.stringify(ids)));
  return found.map(({ data }) => bytesFromHex(data));
}
