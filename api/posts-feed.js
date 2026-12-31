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

// The lists of posts:
//   GET /api/posts?board=&before=&sort=new&unanswered=1   everyone
//   GET /api/posts?mine=1&before=                         your own
//
// Three orders. Usually pinned posts come first and then the latest activity;
// the suggestions board goes by score; "newest" and "mine" go by id. Each has
// its own kind of cursor, so a page never skips or repeats a post that shares
// a time or a score with its neighbour.
import { readSession } from "./core/auth.js";
import { viewerBlockFilterSql } from "./core/blocks.js";
import { SUGGESTIONS_BOARD, SUGGESTION_SCORE_SQL, boardField } from "./core/boards.js";
import { encodeActivityCursor, encodeScoreCursor, parseActivityCursor, parseScoreCursor } from "./core/cursors.js";
import { db, rows } from "./core/db.js";
import { edgeCachedJson, guestQueryKey } from "./core/edge-cache.js";
import { HttpError, fail, json } from "./core/http.js";
import { effectivePinSql } from "./core/pins.js";
import { blockBinds, hiddenAuthors, loadPosts, openReplySql, postCards } from "./core/post-cards.js";
import { unlistedFilterSql } from "./core/post-flags.js";
import { postSelect } from "./core/shapers.js";
import { banFilterSql } from "./core/visibility.js";
import { packedPage, packedPosts } from "./packed/lists.js";
import { hasPackedForums } from "./packed/store.js";

export const FEED_PAGE_SIZE = 20;
// One more than a page, to know whether there is a next one.
const FETCH = FEED_PAGE_SIZE + 1;
const GUEST_PARAMS = Object.freeze(["board", "before", "sort", "unanswered"]);

const NOTHING = Object.freeze({ sql: "", binds: [] });

/** Joins { sql, binds } pieces, so the binds can't drift from their question marks. */
const joined = (...parts) => ({ sql: parts.map(({ sql }) => sql).join(""), binds: parts.flatMap(({ binds }) => binds) });

/** Every post (not reply) this viewer may find in a list, over posts `p`. */
export function listedPosts(viewer) {
  return {
    sql: `p.parent_id IS NULL AND p.visibility = 'public' AND ${banFilterSql("p")}` +
      `${unlistedFilterSql("p.id", viewer)}${viewerBlockFilterSql(viewer, "p.author_id")}`,
    binds: blockBinds(viewer),
  };
}

// No reply this viewer could see; the same rule as the card's reply count, so
// an "unanswered" post always shows 0.
const unanswered = (viewer) => ({
  sql: ` AND NOT EXISTS (SELECT 1 FROM posts r WHERE r.parent_id = p.id AND ${openReplySql("r", viewer)})`,
  binds: blockBinds(viewer),
});

const pick = (env, filter, tail) =>
  rows(db(env).prepare(`SELECT p.id, p.last_activity_at, p.board, p.pinned_at FROM posts p WHERE ${filter.sql}${tail}`).bind(...filter.binds));

const idsOf = (list) => list.map(({ id }) => Number(id));

async function finishPage(env, viewer, ids, cursorFor, select) {
  const found = await loadPosts(env, viewer, ids, select);
  const shown = found.slice(0, FEED_PAGE_SIZE);
  return {
    posts: await postCards(env, viewer, shown),
    // Counted on the ids: a post deleted between the two reads mustn't end the list early.
    nextBefore: ids.length > FEED_PAGE_SIZE && shown.length ? cursorFor(shown.at(-1)) : null,
  };
}

/**
 * Threads of an old forum that are still packed belong in the same list. Both
 * halves come in the list's order, so the page is the first ones of the two.
 * `picked` are ordinary posts, `wanted` is what packedPage takes.
 */
async function finishMixedPage(env, viewer, { pinned = [], picked, wanted, order }, cursorFor, select) {
  const fetch = FETCH - pinned.length;
  if (fetch <= 0 || !(await hasPackedForums(env))) return finishPage(env, viewer, idsOf([...pinned, ...picked]), cursorFor, select);
  const unseen = new Set((await hiddenAuthors(env, viewer)).all);
  const packed = await packedPage(env, { ...wanted, limit: fetch, unseen });
  const all = [...pinned, ...[...picked, ...packed].sort(order).slice(0, fetch)];
  const shown = all.slice(0, FEED_PAGE_SIZE);
  const found = await loadPosts(env, viewer, idsOf(shown.filter(({ card }) => !card)), select);
  const [cards, old] = await Promise.all([postCards(env, viewer, found), packedPosts(env, shown.flatMap(({ card }) => card ?? []), unseen)]);
  const live = new Map(cards.map((card) => [card.id, card]));
  const last = shown.at(-1);
  return {
    posts: shown.flatMap(({ id, card }) => (card ? old.get(id) : live.get(Number(id))) ?? []),
    nextBefore: all.length > FEED_PAGE_SIZE && last ? cursorFor(last.card ? last : found.find((row) => row.id === last.id) ?? last) : null,
  };
}

// Newest activity first, a post without any last (as SQLite sorts it).
const byActivity = (a, b) =>
  ((b.last_activity_at ?? -Infinity) - (a.last_activity_at ?? -Infinity)) || Number(b.id) - Number(a.id);

/**
 * Pinned posts and the rest are two questions, not one sort: the first reads
 * only the few pinned posts, the second walks the activity index and stops
 * when the page is full. A cursor's rank says which half it stopped in (0 is
 * pinned). An old cursor without a rank applies to both halves.
 */
async function activityFeed(env, viewer, base, { board, before, onlyUnanswered }) {
  const pin = effectivePinSql(viewer, { onHome: !board });
  const after = before
    ? { sql: " AND (p.last_activity_at < ? OR (p.last_activity_at = ? AND p.id < ?))", binds: [before.seconds, before.seconds, before.id] }
    : NOTHING;
  // No ORDER BY and no board in this one's SQL: with either, SQLite walks
  // every post looking for a pin instead of using the pinned index.
  const pinned = before?.rank === 1 ? [] : (await pick(env,
    joined(base, { sql: ` AND p.pinned_at IS NOT NULL AND ${pin} IS NOT NULL`, binds: [] }, after), ""))
    .filter((row) => !board || row.board === board).sort(byActivity).slice(0, FETCH);
  const room = FETCH - pinned.length;
  const rest = room > 0 ? await pick(env,
    joined(base, { sql: ` AND ${pin} IS NULL`, binds: [] }, before?.rank === 0 ? NOTHING : after, onBoard(board)),
    ` ORDER BY p.last_activity_at DESC, p.id DESC LIMIT ${room}`) : [];
  const wanted = { scope: board ? `board:${board}` : "all", after: before && before.rank !== 0 ? [before.seconds, before.id] : null, onlyUnanswered };
  return finishMixedPage(env, viewer, { pinned, picked: rest, wanted, order: byActivity }, encodeActivityCursor, postSelect(pin));
}

const onBoard = (board) => (board ? { sql: " AND p.board = ?", binds: [board] } : NOTHING);

async function scoreFeed(env, viewer, base, { board, before }) {
  const after = before
    ? { sql: ` AND (${SUGGESTION_SCORE_SQL} < ? OR (${SUGGESTION_SCORE_SQL} = ? AND p.id < ?))`, binds: [before.score, before.score, before.id] }
    : NOTHING;
  const picked = await pick(env, joined(base, after, onBoard(board)), ` ORDER BY ${SUGGESTION_SCORE_SQL} DESC, p.id DESC LIMIT ${FETCH}`);
  return finishPage(env, viewer, idsOf(picked), encodeScoreCursor);
}

const only = (sql, value) => (value === null ? NOTHING : { sql: ` AND ${sql}`, binds: [value] });

// Newest first, by id or (for search's "new") by date. A search term must be
// in lower case already; SQLite's lower() only knows A to Z.
async function newestFeed(env, viewer, base, { board, before, authorId, term, since, byDate, onlyUnanswered }) {
  const filter = joined(base, only("p.id < ?", before), only("p.author_id = ?", authorId), onBoard(board),
    only("instr(lower(p.body), ?) > 0", term), only("p.created_at >= ?", since));
  const picked = await pick(env, filter, ` ORDER BY ${byDate ? "p.created_at DESC, " : ""}p.id DESC LIMIT ${FETCH}`);
  if (authorId !== null || term !== null || since !== null || byDate) return finishPage(env, viewer, idsOf(picked), (row) => Number(row.id));
  const wanted = { scope: board ? `new:board:${board}` : "new:all", after: before === null ? null : [0, before], onlyUnanswered };
  return finishMixedPage(env, viewer, { picked, wanted, order: (a, b) => Number(b.id) - Number(a.id) }, (row) => Number(row.id));
}

const FEEDS = Object.freeze({ activity: activityFeed, score: scoreFeed, newest: newestFeed });

const EVERYTHING = Object.freeze({ onlyUnanswered: false, board: null, before: null, authorId: null, term: null, since: null, byDate: false });

/** One page of posts: { posts, nextBefore }. */
export function listPosts(env, viewer, { order, ...wanted }) {
  const query = { ...EVERYTHING, ...wanted };
  const base = joined(listedPosts(viewer), query.onlyUnanswered ? unanswered(viewer) : NOTHING);
  return FEEDS[order](env, viewer, base, query);
}

// ---- the route ----------------------------------------------------------------

function yesOrNo(params, name) {
  const raw = params.get(name);
  if (raw !== null && raw !== "0" && raw !== "1") throw new HttpError(400, `the ${name} param must be 0 or 1.`);
  return raw === "1";
}

const CURSOR_PARSERS = Object.freeze({
  activity: parseActivityCursor,
  score: parseScoreCursor,
  newest: (raw) => (/^[0-9]{1,15}$/.test(raw) ? Number(raw) : null),
});

function readCursor(params, order) {
  const raw = params.get("before");
  if (raw === null) return null;
  return CURSOR_PARSERS[order](raw) ?? fail(400, "invalid_cursor");
}

// What the query string asks for. Everything odd is refused before the
// database hears about it.
function readFeedQuery(params, viewer) {
  const board = params.get("board") ? boardField(params.get("board")) : null;
  const mine = yesOrNo(params, "mine");
  if (mine && !viewer) throw new HttpError(401, "sign in to see your posts.");
  const onlyUnanswered = yesOrNo(params, "unanswered");
  const sort = params.get("sort");
  if (sort !== null && sort !== "new") throw new HttpError(400, "the sort param must be new.");
  if (mine) {
    if (onlyUnanswered || sort) throw new HttpError(400, "my posts has no sort or unanswered filter.");
    // Whose posts comes from the session, never from the link.
    return { order: "newest", before: readCursor(params, "newest"), authorId: viewer.id };
  }
  const suggestions = board === SUGGESTIONS_BOARD;
  if (suggestions && sort) throw new HttpError(400, "the newest sort isn't available on Suggestions.");
  const order = suggestions ? "score" : (sort && "newest") || "activity";
  return { order, board, onlyUnanswered, before: readCursor(params, order) };
}

async function feed(request, env, url) {
  const viewer = (await readSession(request, env))?.user ?? null;
  const query = readFeedQuery(url.searchParams, viewer);
  const build = () => listPosts(env, viewer, query);
  // Guests all see the same page, so they share one copy for a minute.
  return json(await (viewer
    ? build()
    : edgeCachedJson(request, env, guestQueryKey("/api/posts", url.searchParams, GUEST_PARAMS), build)));
}

export function handlePostFeedRoutes(request, env, url, path, method) {
  return path === "/api/posts" && method === "GET" ? feed(request, env, url) : null;
}
