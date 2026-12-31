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
//
// The packs of a very big one are in extra databases, "shelves" (migration 0166).
// Which ids are where is remembered with the rest, so a thread is one question
// either way.
import { db, rows, unlessTableMissing } from "../core/db.js";

const REMEMBER_MS = 60_000;
const known = new WeakMap(); // database -> { until, forums }

/** After an import opens or goes. Other copies of the Worker notice within a minute. */
export const forgetPackedForums = (env) => known.delete(db(env));

/** The open ones, newest first: [{ id, source, engine, firstPost, lastPost, firstMember, lastMember, shelves: [[first, last, shelf], ...] }]. */
export async function packedForums(env) {
  const database = db(env);
  const cached = known.get(database);
  if (cached && cached.until > Date.now()) return cached.forums;
  const found = await unlessTableMissing("packed_forums", rows(database.prepare(
    "SELECT id, source, engine, first_post, last_post, first_member, last_member, shelves_json FROM packed_forums WHERE status = 'open' ORDER BY id DESC LIMIT 100",
  ))) ?? [];
  const forums = found.map((row) => ({
    id: Number(row.id), source: row.source, engine: row.engine, firstPost: Number(row.first_post), lastPost: Number(row.last_post),
    firstMember: Number(row.first_member), lastMember: Number(row.last_member),
    shelves: JSON.parse(row.shelves_json),
  }));
  known.set(database, { until: Date.now() + REMEMBER_MS, forums });
  return forums;
}

export const hasPackedForums = async (env) => (await packedForums(env)).length > 0;
export const isPackedPostId = async (env, id) => (await packedForums(env)).some(({ firstPost, lastPost }) => firstPost <= id && id <= lastPost);
export const isPackedMemberId = async (env, id) => (await packedForums(env)).some(({ firstMember, lastMember }) => firstMember <= id && id <= lastMember);

const MOST_SHELVES = 9;

/** The shelves this forum has: [[number, database], ...]. */
export const shelvesIn = (env) => Array.from({ length: MOST_SHELVES }, (_, index) => index + 1).flatMap((shelf) => (env[`PACKS_${shelf}`] ? [[shelf, env[`PACKS_${shelf}`]]] : []));

export function shelfDb(env, shelf) {
  const database = env[`PACKS_${shelf}`];
  if (!database) throw new Error(`old posts are in the database PACKS_${shelf}, and it isn't bound any more. put it back in the Wrangler config`);
  return database;
}

/** The shelf's number in packed_threads of the main database, or null when the pack itself is there. */
export const shelfFrom = (hex) => (hex?.length === 2 ? Number.parseInt(hex, 16) : null);

async function shelfOf(env, id) {
  for (const { firstPost, lastPost, shelves } of await packedForums(env)) {
    if (firstPost <= id && id <= lastPost) return shelves.find(([first, last]) => first <= id && id <= last)?.[2] ?? null;
  }
  return null;
}

/** The database that has this id's row of `table`. Only threads are ever on a shelf. */
async function databaseOf(env, table, id) {
  const shelf = table === "packed_threads" ? await shelfOf(env, id) : null;
  return shelf === null ? db(env) : shelfDb(env, shelf);
}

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
  const read = (database) => database.prepare(
    `SELECT first_id, last_id, hex(data) AS data FROM ${table} WHERE first_id <= ? ORDER BY first_id DESC LIMIT 1`,
  ).bind(id).first();
  const found = await read(await databaseOf(env, table, id));
  // An import that opened less than a minute ago may not be in the map yet.
  const shelf = shelfFrom(found?.data);
  const row = shelf === null ? found : await read(shelfDb(env, shelf));
  return row && Number(row.last_id) >= id ? { first: Number(row.first_id), last: Number(row.last_id), bytes: bytesFromHex(row.data) } : null;
}

/** Just its bytes. */
export const rowWith = async (env, table, id) => (await rangeWith(env, table, id))?.bytes ?? null;

/** The same for many ids: every row that holds one of them, opened by `open`. */
export async function rowsWith(env, table, ids, open = bytesFromHex) {
  if (!RANGE_TABLES.has(table)) throw new Error("no such packed table");
  const read = async (database, wanted) => (await rows(database.prepare(
    `SELECT first_id, hex(data) AS data FROM ${table} WHERE first_id IN (SELECT (SELECT MAX(first_id) FROM ${table} WHERE first_id <= value) FROM json_each(?))`,
  ).bind(JSON.stringify(wanted))));
  const byDatabase = new Map();
  for (const id of ids) {
    const database = await databaseOf(env, table, id);
    byDatabase.set(database, [...(byDatabase.get(database) ?? []), id]);
  }
  const found = [];
  for (const [database, wanted] of byDatabase) {
    for (const row of await read(database, wanted)) {
      const shelf = shelfFrom(row.data);
      found.push(...(shelf === null ? [row] : await read(shelfDb(env, shelf), [row.first_id])));
    }
  }
  return found.map(({ data }) => open(data));
}
