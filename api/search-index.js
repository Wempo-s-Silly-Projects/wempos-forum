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

// The word index behind the "search" module. It lives in its own database
// (SEARCH_DB, migrations-search/), because D1 can't export a database that
// holds a full-text table.
//
// The index is only a hint. full-search.js checks every hit against the forum
// database before showing it, so a stale row can't reveal anything. Bodies go
// in with their spoilers masked, so a word inside a spoiler never matches.
import { inBackground } from "./core/background.js";
import { db, rows } from "./core/db.js";
import { isModuleOn } from "./core/modules.js";
import { maskSpoilers } from "./core/spoilers.js";
import { publicChainSql } from "./core/visibility.js";
import { openWordsSql, withWords } from "./picture-words.js";

const ROWS_PER_INSERT = 50;
const MAX_IDS = 100;
const REBUILD_STEP = 500;

// A picture's words have no spoilers: "||" in one is just what the screenshot said.
const indexedText = ({ body, picture_words: pictures }) => maskSpoilers(String(body ?? "")) + (pictures ? `\n${pictures}` : "");

/** Statements that add these { id, body, picture_words? } rows. Only for posts everyone may read. */
export function indexInserts(searchDb, posts) {
  const chunks = Array.from({ length: Math.ceil(posts.length / ROWS_PER_INSERT) },
    (_, index) => posts.slice(index * ROWS_PER_INSERT, (index + 1) * ROWS_PER_INSERT));
  return chunks.map((chunk) => searchDb.prepare(
    "INSERT INTO post_search (rowid, body) SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]') FROM json_each(?)",
  ).bind(JSON.stringify(chunk.map((post) => [Number(post.id), indexedText(post)]))));
}

async function reindex(env, ids) {
  const open = await withWords((there) => rows(db(env).prepare(
    `SELECT p.id, p.body, ${openWordsSql("p", there)} AS picture_words FROM json_each(?) j JOIN posts p ON p.id = j.value WHERE ${publicChainSql("p")}`,
  ).bind(JSON.stringify(ids))));
  const searchDb = env.SEARCH_DB;
  await searchDb.batch([
    ...ids.map((id) => searchDb.prepare("DELETE FROM post_search WHERE rowid = ?").bind(id)),
    ...indexInserts(searchDb, open),
  ]);
}

/**
 * Call after a post was written, edited, hidden, shown or removed. Each id is
 * taken out of the index and put back only if everyone may read it now. Runs
 * after the reply and never fails the write.
 */
export function updateSearchIndex(env, request, ctx, postIds) {
  if (!env.SEARCH_DB || !postIds.length) return Promise.resolve(null);
  return inBackground(ctx, "updating the search index", () => indexNow(env, request, postIds));
}

/** The same right away, and it throws when it didn't work. False while search is switched off. */
export async function indexNow(env, request, postIds) {
  if (!env.SEARCH_DB || !(await isModuleOn(env, "search", request))) return false;
  const ids = [...new Set(postIds.map(Number))].filter((id) => Number.isSafeInteger(id) && id > 0);
  for (let at = 0; at < ids.length; at += MAX_IDS) await reindex(env, ids.slice(at, at + MAX_IDS));
  return true;
}

/**
 * One step of rebuilding the whole index: the next posts after `after` are
 * cleared from it and put back if everyone may read them. The last step also
 * clears whatever is above the newest post. Go on from the returned `after`
 * until `done`; doing a step twice is fine.
 */
export async function rebuildIndexStep(forumDb, searchDb, after) {
  const step = await rows(forumDb.prepare(`SELECT id FROM posts WHERE id > ? ORDER BY id LIMIT ${REBUILD_STEP}`).bind(after));
  const last = step.length ? Number(step.at(-1).id) : after;
  const done = step.length < REBUILD_STEP;
  const open = step.length
    ? await withWords((there) => rows(forumDb.prepare(
      `SELECT p.id, p.body, ${openWordsSql("p", there)} AS picture_words FROM posts p WHERE p.id > ? AND p.id <= ? AND ${publicChainSql("p")}`,
    ).bind(after, last)))
    : [];
  await searchDb.batch([
    searchDb.prepare(`DELETE FROM post_search WHERE rowid > ?${done ? "" : " AND rowid <= ?"}`).bind(after, ...(done ? [] : [last])),
    ...indexInserts(searchDb, open),
  ]);
  return { indexed: open.length, after: last, done };
}
