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

// An old forum's packs on their way to the shelves, the extra databases of a
// forum with more old posts than one free D1 database holds (migration 0166).
// Reading from a shelf is store.js, rewriting a pack there is clean.js.
//
// A pack first gets its row in the main database, which says which shelf it is
// for, and then goes to that shelf. However often it is sent again, it goes to
// the same one, so no second copy can stay behind when a post is removed. And a
// shelf takes nothing more for an import that was closed there: that happens
// before it opens and before it is taken out.
import { db, rows, unlessTableMissing, wroteRow } from "../core/db.js";
import { databaseHolds, mostDatabaseBytes, sizeAfter } from "../import/budget.js";
import { refuse, refuseState } from "../import/refusals.js";
import { shelfDb, shelfFrom, shelvesIn } from "./store.js";

/**
 * How full a shelf gets. A free D1 database holds 500 MB
 * (https://developers.cloudflare.com/d1/platform/limits/, read 2026-12-31), and
 * a shelf never grows once its import is in. A few uploads can be on their way.
 */
export const SHELF_BYTES = 490_000_000;
const shelfBytes = (env) => databaseHolds(env, SHELF_BYTES, 0.98);
/** Databases a free account can have, the forum's own included. */
const FREE_DATABASES = 10;
/** What else an old forum brings (cards, lists, old addresses, members), next to its packs. */
const SHARE_BESIDES = 0.15;

const boundOnly = (shelves) => shelves.map(([shelf]) => `'0${shelf}'`).join(", ");
/** SQL: a row of packed_threads whose bytes are here, or on a shelf that is bound. */
export const canBeRemovedSql = (env) => `(length(data) <> 1 OR hex(data) IN (${boundOnly(shelvesIn(env))}))`;

/** Free bytes on each shelf: [[number, bytes], ...]. A server that doesn't say how big it is has room. */
async function roomOn(env) {
  return Promise.all(shelvesIn(env).map(async ([shelf, database]) => {
    const asked = await database.prepare("SELECT first_post FROM packed_closed LIMIT 1").all().catch((error) => {
      if (!/no such table/i.test(String(error?.message))) throw error;
      return refuse(409, "import_shelf_empty", `the extra database PACKS_${shelf} has no tables yet. run "pnpm import:shelves 0" where you deploy from, then pick the same file again.`);
    });
    return [shelf, Math.max(0, shelfBytes(env) - (sizeAfter([asked]) || 0))];
  }));
}

/** When a binding is gone while the import still has packs there. */
export const refuseMissingShelf = () => refuse(409, "import_shelf_missing",
  "some of its posts are in an extra database that isn't connected any more. put its PACKS_ binding back in the Wrangler config, deploy, and try again.");
const ownShelf = (env, shelf) => (env[`PACKS_${shelf}`] ? shelfDb(env, shelf) : refuseMissingShelf());

const gigabytes = (bytes) => `${Math.max(0.1, bytes / 1e9).toFixed(1)} GB`;

function refuseRoom(env, bytes, lacking) {
  const more = Math.max(1, Math.ceil(lacking / shelfBytes(env)));
  const databases = more === 1 ? "one more free database" : `${more} more free databases`;
  if (shelvesIn(env).length + more >= FREE_DATABASES) {
    refuse(413, "import_too_big", `the old posts in this backup take ${gigabytes(bytes)}, and that's more than Cloudflare's free databases hold together. it won't fit, sorry :(`);
  }
  refuse(413, "import_needs_databases", `the old posts in this backup take about ${gigabytes(bytes)}, so your forum needs ${databases} for them. ` +
    `run "pnpm import:shelves ${more}" where you deploy from, deploy, and pick the same file again. docs/self-hosting.md has the steps.`);
}

/**
 * Before the first pack is sent: is there room for this many bytes of them?
 * Says how many databases are missing when there isn't. `size` is how big the
 * main database is, or null when nobody says.
 */
export async function checkRoom(env, forum, bytes, size) {
  const shelves = shelvesIn(env);
  if (!shelves.length && !size) return;
  const room = shelves.length ? (await roomOn(env)).reduce((sum, [, free]) => sum + free, 0) : Math.max(0, mostDatabaseBytes(env) - size) / (1 + SHARE_BESIDES);
  if (bytes <= room) return;
  // Carrying on: what came before the break needs no more room.
  const sent = await Promise.all([...shelves.map(([, database]) => database), ...(shelves.length ? [] : [db(env)])].map((database) => database
    .prepare("SELECT COALESCE(SUM(length(data)), 0) AS bytes FROM packed_threads WHERE first_id BETWEEN ? AND ?").bind(forum.first_post, forum.last_post).first()));
  const lacking = bytes - room - sent.reduce((sum, row) => sum + Number(row.bytes), 0);
  // Without a shelf the packs leave the main database, so all of them need room.
  if (lacking > 0) refuseRoom(env, bytes, shelves.length ? lacking : bytes);
}

// data is NOT NULL: a new pack without a shelf that has room fails.
const CLAIM_SQL = "INSERT OR REPLACE INTO packed_threads (first_id, last_id, data) " +
  "SELECT value ->> 0, value ->> 1, COALESCE((SELECT t.data FROM packed_threads t WHERE t.first_id = value ->> 0 AND length(t.data) = 1), unhex(?3)) FROM json_each(?1), packed_forums f " +
  "WHERE f.id = ?2 AND f.status = 'filling' AND value ->> 0 >= f.first_post AND value ->> 0 <= value ->> 1 AND value ->> 1 <= f.last_post RETURNING first_id, hex(data) AS shelf, (SELECT first_post FROM packed_forums WHERE id = ?2) AS first_post";
const PUT_SQL = "INSERT OR REPLACE INTO packed_threads (first_id, last_id, data) SELECT value ->> 0, value ->> 1, unhex(value ->> 2) FROM json_each(?1) " +
  "WHERE value ->> 0 IN (SELECT value FROM json_each(?2)) AND NOT EXISTS (SELECT 1 FROM packed_closed WHERE first_post = ?3)";

/** Takes one piece of packs: [[first id, last id, hex], ...] as text. */
export async function putOnShelves(env, id, text) {
  const pick = (await roomOn(env)).find(([, free]) => free > 0)?.[0];
  const claimed = await rows(db(env).prepare(CLAIM_SQL).bind(text, id, pick ? `0${pick}` : null)).catch((error) => {
    if (!pick && /NOT NULL constraint failed: packed_threads\.data/i.test(String(error?.message))) {
      refuse(413, "import_needs_databases", "the extra databases for old posts are full. run \"pnpm import:shelves 1\" where you deploy from to add a free one, deploy, and pick the same file again.");
    }
    throw error;
  });
  if (!claimed.length) refuseState();
  const byShelf = Map.groupBy(claimed, ({ shelf }) => shelfFrom(shelf));
  for (const [shelf, packs] of byShelf) {
    await ownShelf(env, shelf).prepare(PUT_SQL).bind(text, JSON.stringify(packs.map(({ first_id: first }) => first)), claimed[0].first_post).run();
  }
}

/** Every run of packs in the same place: { shelf (hex, or null), first, last, posts }. */
export const RUNS_SQL = "SELECT shelf, MIN(first_id) AS first, MAX(last_id) AS last, SUM(last_id - first_id + 1) AS posts FROM (" +
  "SELECT *, SUM(is_new) OVER (ORDER BY first_id) AS run FROM (SELECT *, shelf IS NOT LAG(shelf) OVER (ORDER BY first_id) AS is_new FROM (" +
  "SELECT first_id, last_id, CASE length(data) WHEN 1 THEN hex(data) END AS shelf FROM packed_threads WHERE first_id BETWEEN ? AND ?))) GROUP BY run ORDER BY first";

/** Closes the import on every shelf it uses. False when one of them lacks a pack. */
export async function closeShelves(env, forum, runs) {
  const posts = new Map();
  for (const { shelf, posts: count } of runs) if (shelf !== null) posts.set(shelfFrom(shelf), (posts.get(shelfFrom(shelf)) ?? 0) + Number(count));
  for (const [shelf, wanted] of posts) {
    const database = ownShelf(env, shelf);
    const [, { results: [{ is_closed: isClosed }] }] = await database.batch([
      database.prepare("INSERT OR IGNORE INTO packed_closed (first_post) SELECT ?1 WHERE (SELECT SUM(last_id - first_id + 1) FROM packed_threads WHERE first_id BETWEEN ?1 AND ?2) = ?3")
        .bind(forum.first_post, forum.last_post, wanted),
      database.prepare("SELECT EXISTS (SELECT 1 FROM packed_closed WHERE first_post = ?) AS is_closed").bind(forum.first_post),
    ]);
    if (Number(isClosed) !== 1) return false;
  }
  return true;
}

/** Takes up to `most` packs of an import off every shelf, for good. Answers whether there may be more. */
export async function clearShelves(env, forum, most) {
  if (forum.first_post === null) return false;
  // A shelf that never got its tables has nothing to take off.
  const gone = await Promise.all(shelvesIn(env).map(([, database]) => unlessTableMissing("packed_", database.batch([
    database.prepare("INSERT OR IGNORE INTO packed_closed (first_post) VALUES (?)").bind(forum.first_post),
    database.prepare(`DELETE FROM packed_threads WHERE first_id IN (SELECT first_id FROM packed_threads WHERE first_id BETWEEN ? AND ? LIMIT ${most})`).bind(forum.first_post, forum.last_post),
  ]))));
  return gone.some((results) => wroteRow(results?.[1]));
}
