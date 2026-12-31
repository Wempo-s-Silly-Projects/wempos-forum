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

// The "search" module (off by default): word search over posts and replies.
//   GET  /api/search/full?q=&sort=relevant|new&cursor=
//   POST /api/search/backfill { after }   the owner: rebuild the index in steps
// While the module is off, both are 404s before they get here.
//
// SEARCH_DB ranks up to CANDIDATES ids; the forum database then says which of
// them this viewer may read. More batches are read until a page is full, and
// the cursor is the last post shown, only when another readable one follows.
// So matches the viewer can't read never shorten a page, add a cursor or put
// their id in one.
import { readSession, requireAdmin } from "./core/auth.js";
import { db, rows } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { unlistedFilterSql } from "./core/post-flags.js";
import { isStaffViewer } from "./core/roles.js";
import { maskSpoilers, maskedExcerpt } from "./core/spoilers.js";
import { viewableBySql } from "./core/visibility.js";
import { openWordsSql, withWords } from "./picture-words.js";
import { FEED_PAGE_SIZE } from "./posts-feed.js";
import { rebuildIndexStep } from "./search-index.js";

const CANDIDATES = 60;
// A longer run of matches nobody may read ends the results, so one search
// can't read without end.
const MAX_BATCHES = 5;
const MAX_QUERY_CHARS = 100;
const MAX_WORDS = 8;
const MAX_WORD_CHARS = 40;
const EXCERPT_CHARS = 200;
// How much of the text to show before the first word that was found.
const EXCERPT_LEAD = 40;

/**
 * The words to look for: runs of letters, digits and marks in lower case,
 * each once. Nothing else gets through, so a query can't hold quotes or any
 * other full-text syntax.
 */
export function searchWords(text) {
  const runs = text.toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? [];
  return [...new Set(runs.map((run) => Array.from(run).slice(0, MAX_WORD_CHARS).join("")))];
}

// ---- cursors: "<id>" for new, "<score>_<id>" for relevant ----------------------

const MAX_CURSOR_CHARS = 64;
const brokenCursor = () => new HttpError(400, "that page link is broken. go back and try again.");

function readCursor(text, sort) {
  if (!text) return null;
  if (text.length > MAX_CURSOR_CHARS) throw brokenCursor();
  const parts = text.split("_");
  const id = parts.pop();
  const score = parts.join("_");
  if (!/^[1-9][0-9]{0,14}$/.test(id)) throw brokenCursor();
  if (sort === "new") {
    if (parts.length) throw brokenCursor();
    return { id: Number(id) };
  }
  if (!/^-?(?:[0-9]+\.?[0-9]*|\.[0-9]+)(?:e[+-]?[0-9]+)?$/.test(score) || !Number.isFinite(Number(score))) throw brokenCursor();
  return { id: Number(id), score: Number(score) };
}

const cursorFor = ({ id, score }, sort) => (sort === "new" ? String(id) : `${score}_${id}`);

// ---- finding -------------------------------------------------------------------

// A lower bm25 score is a better match.
function rankedIds(env, words, sort, cursor) {
  const orders = {
    new: { after: "m.id < ?", binds: [cursor?.id], by: "m.id DESC" },
    relevant: { after: "(m.score > ? OR (m.score = ? AND m.id < ?))", binds: [cursor?.score, cursor?.score, cursor?.id], by: "m.score, m.id DESC" },
  };
  const { after, binds, by } = orders[sort];
  return rows(env.SEARCH_DB.prepare(
    "WITH m AS MATERIALIZED (SELECT rowid AS id, bm25(post_search) AS score FROM post_search WHERE post_search MATCH ?) " +
      `SELECT m.id, m.score FROM m${cursor ? ` WHERE ${after}` : ""} ORDER BY ${by} LIMIT ${CANDIDATES}`,
  ).bind(words.map((word) => `"${word}"`).join(" "), ...(cursor ? binds : [])));
}

const ROOT_SQL = "COALESCE((SELECT up.parent_id FROM posts up WHERE up.id = p.parent_id), p.parent_id, p.id)";

async function readableRows(env, viewer, ids) {
  // Staff search what everyone sees; hidden posts are for the admin panel.
  const readable = viewableBySql("p", isStaffViewer(viewer) ? null : viewer);
  const found = await withWords((there) => rows(db(env).prepare(
    `SELECT p.id, p.parent_id, p.body, ${openWordsSql("p", there)} AS picture_words, p.board, p.created_at, u.username, ${ROOT_SQL} AS root_id ` +
      "FROM json_each(?) j JOIN posts p ON p.id = j.value JOIN users u ON u.id = p.author_id " +
      `WHERE ${readable.sql}${unlistedFilterSql(ROOT_SQL, viewer)}` +
      // Its picture words changed after it was indexed, so why it matched may be gone.
      (there ? " AND NOT EXISTS (SELECT 1 FROM picture_words_stale s WHERE s.post_id = p.id)" : ""),
  ).bind(JSON.stringify(ids), ...readable.binds)));
  return new Map(found.map((row) => [Number(row.id), row]));
}

// ---- showing -------------------------------------------------------------------

const isLowSurrogate = (code) => code >= 0xdc00 && code <= 0xdfff;

/** A bit of the text around the first word found, spoilers masked first. */
export function searchExcerpt(body, words) {
  const text = maskSpoilers(String(body ?? ""));
  const lower = text.toLowerCase();
  // Lower case can change the length ("İ"), and then positions don't match.
  const hits = lower.length === text.length ? words.map((word) => lower.indexOf(word)).filter((at) => at >= 0) : [];
  const wanted = hits.length ? Math.max(0, Math.min(...hits) - EXCERPT_LEAD) : 0;
  const start = wanted > 0 && isLowSurrogate(text.charCodeAt(wanted)) ? wanted - 1 : wanted;
  return (start > 0 ? "…" : "") + maskedExcerpt(text.slice(start), EXCERPT_CHARS);
}

/** From the post, or from its pictures when only they have the words. */
function excerptOf({ body, picture_words: pictures }, words) {
  const has = (text) => words.some((word) => maskSpoilers(String(text ?? "")).toLowerCase().includes(word));
  return searchExcerpt(!has(body) && has(pictures) ? pictures : body, words);
}

const publicHit = (row, words) => ({
  id: Number(row.id),
  threadId: Number(row.root_id),
  parentId: row.parent_id === null ? null : Number(row.parent_id),
  board: row.board || "general",
  createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
  author: row.username,
  excerpt: excerptOf(row, words),
});

/** The readable matches after the cursor in rank order, one more than a page when there are that many. */
async function readableMatches(env, viewer, terms, sort, cursor) {
  const found = [];
  let from = cursor;
  for (let batch = 0; batch < MAX_BATCHES && found.length <= FEED_PAGE_SIZE; batch += 1) {
    const ranked = await rankedIds(env, terms, sort, from);
    if (!ranked.length) break;
    const readable = await readableRows(env, viewer, ranked.map(({ id }) => Number(id)));
    found.push(...ranked.filter(({ id }) => readable.has(Number(id))).map(({ id, score }) => ({ id: Number(id), score, row: readable.get(Number(id)) })));
    if (ranked.length < CANDIDATES) break;
    from = { id: Number(ranked.at(-1).id), score: Number(ranked.at(-1).score) };
  }
  return found;
}

async function fullSearch(request, env, url) {
  await rateLimit(request, env, "full-search");
  const text = (url.searchParams.get("q") || "").trim();
  if (text.length > MAX_QUERY_CHARS) throw new HttpError(400, `search must be 1–${MAX_QUERY_CHARS} characters long.`);
  const sort = url.searchParams.get("sort") ?? "relevant";
  if (sort !== "relevant" && sort !== "new") throw new HttpError(400, "the sort param must be relevant or new.");
  const cursor = readCursor(url.searchParams.get("cursor"), sort);
  const terms = searchWords(text);
  if (terms.length > MAX_WORDS) throw new HttpError(400, `search with ${MAX_WORDS} words or fewer.`);
  if (!terms.length) return json({ terms, posts: [], nextCursor: null });
  const viewer = (await readSession(request, env))?.user ?? null;
  const found = await readableMatches(env, viewer, terms, sort, cursor);
  const shown = found.slice(0, FEED_PAGE_SIZE);
  return json({
    terms,
    posts: shown.map(({ row }) => publicHit(row, terms)),
    nextCursor: found.length > FEED_PAGE_SIZE ? cursorFor(shown.at(-1), sort) : null,
  });
}

// ---- rebuilding -----------------------------------------------------------------

/** One step of the rebuild; the page repeats it until `done`. */
async function backfill(request, env) {
  const { user } = await requireAdmin(request, env);
  await rateLimit(request, env, "write", String(user.id));
  const { after = 0 } = (await readJson(request)) ?? {};
  if (!Number.isSafeInteger(after) || after < 0) throw new HttpError(400, "the after value must be a whole number.");
  return json(await rebuildIndexStep(db(env), env.SEARCH_DB, after));
}

const ROUTES = Object.freeze({
  "/api/search/full": { method: "GET", answer: fullSearch },
  "/api/search/backfill": { method: "POST", answer: backfill },
});

export function handleFullSearchRoutes(request, env, url, path, method) {
  const route = Object.hasOwn(ROUTES, path) ? ROUTES[path] : null;
  if (!route) return null;
  if (method !== route.method) fail(405, "method_not_supported");
  return route.answer(request, env, url);
}
