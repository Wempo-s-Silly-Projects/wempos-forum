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

// Two lists of posts with a page of their own:
//
//   GET /api/top-lists?period=&page=   the most liked (module top-lists)
//       { rows, hasMore, period, page }
//   GET /api/list-filter?q=&page=      "board:help solved:no after:2026-01-01" (module list-filter)
//       { rows, hasMore, ignored, page }
//
// Both show what a guest could open, minus members this viewer has a block
// with. Guests share a cached copy.
import { TOP_PERIODS } from "../public/js/shared/routes.js";
import { viewerBlockFilterSql } from "./core/blocks.js";
import { db, isoTime, nowSeconds, rows } from "./core/db.js";
import { EDGE_TEXT_TTL_SECONDS, edgeCachedJson } from "./core/edge-cache.js";
import { HttpError, json, rateLimit } from "./core/http.js";
import { isModuleOn } from "./core/modules.js";
import { blockBinds, hiddenAuthors, openReplySql, replyCounts } from "./core/post-cards.js";
import { hiddenProfileSql } from "./core/post-flags.js";
import { viewerOrGuest } from "./core/profile-gate.js";
import { isStaffViewer } from "./core/roles.js";
import { maskedExcerpt } from "./core/spoilers.js";
import { packedCardsOf, packedEntries, packedPosts, tallySum, withErased } from "./packed/lists.js";
import { asleepByName, packedThreadsBy } from "./packed/members.js";
import { hasPackedForums } from "./packed/store.js";
import { byActivity } from "./posts-feed.js";
import { solvedSql } from "./solved.js";
import { likesOfSql, publicFaceSql } from "./user-summary.js";

const EXCERPT_CHARS = 200;
const DAY_SECONDS = 86400;
const COLUMNS = "p.id, p.board, p.author_id, u.username, p.body, p.created_at";
const FROM = "FROM posts p JOIN users u ON u.id = p.author_id WHERE p.parent_id IS NULL AND ";

async function rowsOf(env, viewer, shown) {
  const counts = await replyCounts(env, viewer, shown.map((row) => ({ id: Number(row.id), author: { id: Number(row.author_id) } })));
  return shown.map((row) => ({
    id: Number(row.id),
    board: row.board || "general",
    author: row.username,
    excerpt: maskedExcerpt(row.body, EXCERPT_CHARS),
    createdAt: isoTime(row.created_at),
    replies: counts.get(Number(row.id)),
    ...(row.likes === undefined ? {} : { likes: Number(row.likes) }),
  }));
}

const finishPage = async (env, viewer, found, size) => ({ rows: await rowsOf(env, viewer, found.slice(0, size)), hasMore: found.length > size });

function pageFrom(url, last) {
  const raw = url.searchParams.get("page") || "0";
  if (!/^[0-9]{1,3}$/.test(raw) || raw.length > String(last).length || Number(raw) > last) throw new HttpError(400, "that page doesn't exist.");
  return Number(raw);
}

// ---- the most liked -------------------------------------------------------------

const TOP_PAGE_SIZE = 20;
// Only the newest posts of the period are looked at: counting the likes of
// every post would read the whole reactions table.
const CANDIDATES = 300;
const LAST_TOP_PAGE = CANDIDATES / TOP_PAGE_SIZE - 1;
const PERIOD_DAYS = Object.freeze({ day: 1, month: 30, year: 365, all: null });

function readTopList(url) {
  const period = url.searchParams.get("period") || "month";
  if (!TOP_PERIODS.includes(period)) throw new HttpError(400, "that period doesn't exist.");
  const page = pageFrom(url, LAST_TOP_PAGE);
  const days = PERIOD_DAYS[period];
  return {
    cacheKey: `/top-lists/${period}/${page}`,
    async build(env, viewer) {
      const found = await rows(db(env).prepare(
        `SELECT * FROM (SELECT p.*, ${likesOfSql("p")} AS likes FROM (SELECT ${COLUMNS} ${FROM}${publicFaceSql("p")} AND p.created_at >= ?` +
          `${viewerBlockFilterSql(viewer, "p.author_id")} ORDER BY p.id DESC LIMIT ${CANDIDATES}) p) ` +
          `WHERE likes > 0 ORDER BY likes DESC, id DESC LIMIT ${TOP_PAGE_SIZE + 1} OFFSET ${page * TOP_PAGE_SIZE}`,
      ).bind(days === null ? 0 : nowSeconds() - days * DAY_SECONDS, ...blockBinds(viewer)));
      return { ...await finishPage(env, viewer, found, TOP_PAGE_SIZE), period, page };
    },
  };
}

// ---- the filter -----------------------------------------------------------------

const FILTER_PAGE_SIZE = 30;
const LAST_FILTER_PAGE = 100;
const MAX_QUERY_CHARS = 200;
const MAX_WORDS = 8;
const MAX_IGNORED_CHARS = 64;

const matching = (shape, text) => (shape.test(text) ? text.toLowerCase() : null);
const choice = (values, text) => (Object.hasOwn(values, text) ? values[text] : null);

/** "2026-01-31" as the start of that day in UTC, or null when there is no such day. */
function dayStart(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
  const time = Date.parse(text + "T00:00:00Z");
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text) ? time / 1000 : null;
}

// What each word may be, as the value the query needs. null: not a filter.
const WORDS = Object.freeze({
  board: (text) => matching(/^[a-z0-9][a-z0-9-]{0,31}$/, text.toLowerCase()),
  by: (text) => matching(/^[\p{L}\p{N}_.-]{1,32}$/u, text),
  solved: (text) => choice({ yes: true, no: false }, text),
  replies: (text) => choice({ none: "none", some: "some" }, text),
  after: dayStart,
  before: dayStart,
  order: (text) => choice({ new: "new", active: "active" }, text),
});

/** The filters in a query, the last of each kind winning, and the words that aren't one. */
function parseQuery(query) {
  const filter = {};
  const ignored = [];
  for (const word of query.slice(0, MAX_QUERY_CHARS).split(/\s+/).filter(Boolean).slice(0, MAX_WORDS)) {
    const colon = word.indexOf(":");
    const name = word.slice(0, Math.max(colon, 0)).toLowerCase();
    const value = Object.hasOwn(WORDS, name) ? WORDS[name](word.slice(colon + 1)) : null;
    if (value === null) ignored.push(word.slice(0, MAX_IGNORED_CHARS));
    else filter[name] = value;
  }
  return { filter, ignored };
}

/** The member with this name. A hidden profile is like a name nobody has, as in search. */
const memberSql = (viewer, key) => ({
  sql: `u.username_key = ?${isStaffViewer(viewer) ? "" : ` AND (u.id = ? OR NOT ${hiddenProfileSql("u.id")})`}`,
  binds: [key, ...(isStaffViewer(viewer) ? [] : [viewer?.id ?? -1])],
});

/** Each filter as { sql, binds }. "solved" does nothing while that module is off. */
function conditions(viewer, filter, solvedWorks) {
  const hasReplies = `EXISTS (SELECT 1 FROM posts r WHERE r.parent_id = p.id AND ${openReplySql("r", viewer)})`;
  const all = {
    board: { sql: "COALESCE(p.board, 'general') = ?", binds: [filter.board] },
    by: memberSql(viewer, filter.by),
    after: { sql: "p.created_at >= ?", binds: [filter.after] },
    before: { sql: "p.created_at < ?", binds: [filter.before] },
    replies: { sql: `${filter.replies === "none" ? "NOT " : ""}${hasReplies}`, binds: blockBinds(viewer) },
    solved: { sql: `${filter.solved ? "" : "NOT "}${solvedSql("p")}`, binds: [] },
  };
  return Object.keys(all).filter((name) => Object.hasOwn(filter, name) && (name !== "solved" || solvedWorks)).map((name) => all[name]);
}

// ---- the filter, with the threads of an old forum that are still packed
//
// Pages here are numbered, so both halves are put in one order first, as ids
// only, and just this page's cards are opened. One that turns out not to show
// (removed, by somebody unseen, or not what was asked for) leaves the
// page shorter; it never moves the next one.

/** How many of a member's packed threads are known (pack-forum.js keeps the newest). */
const THREADS_BY_MEMBER = 10;

/** The packed threads that may fit, newest first, as [{ id, at }]. None for a filter no list can answer. */
async function packedCandidates(env, viewer, { filter, solvedWorks, most, hidden }) {
  // Nothing in a pack was ever solved here.
  if (solvedWorks && filter.solved) return [];
  if (Object.hasOwn(filter, "by")) {
    const id = (await asleepByName(env, filter.by))?.id ?? (await visibleMember(env, viewer, filter.by));
    return id ? (await packedThreadsBy(env, id, THREADS_BY_MEMBER, hidden)).map((card) => ({ id: card.id, at: card.active })) : [];
  }
  // When a thread was started is only on its card, and there may be a million of those.
  if (Object.hasOwn(filter, "after") || Object.hasOwn(filter, "before")) return [];
  return packedEntries(env, `${filter.order === "active" ? "" : "new:"}${filter.board ? `board:${filter.board}` : "all"}`, most);
}

/** The id of a member with an account here, unless their profile is hidden from this viewer. */
async function visibleMember(env, viewer, key) {
  const { sql, binds } = memberSql(viewer, key);
  return Number((await db(env).prepare(`SELECT u.id FROM users u WHERE ${sql}`).bind(...binds).first())?.id) || null;
}

const fits = (card, { board, after, before, replies }, unseen) => (board === undefined || card.board === board) && (after === undefined || card.at >= after) &&
  (before === undefined || card.at < before) && (replies === undefined || (tallySum(card.tally, unseen) > 0) === (replies === "some"));

/** One page of both: `pick(columns, tail)` asks for the ordinary posts that fit. */
async function mixedPage(env, viewer, { filter, solvedWorks, page, pick }) {
  const first = page * FILTER_PAGE_SIZE;
  const most = first + FILTER_PAGE_SIZE + 1;
  const { all: hidden } = await hiddenAuthors(env, viewer);
  const [live, packed] = await Promise.all([
    pick("p.id, p.last_activity_at", `LIMIT ${most}`),
    packedCandidates(env, viewer, { filter, solvedWorks, most, hidden }),
  ]);
  const order = filter.order === "active" ? byActivity : (a, b) => Number(b.id) - Number(a.id);
  // What woke up is an ordinary post now, and no further down than its old place.
  const awake = new Set(live.map(({ id }) => Number(id)));
  const both = [...live, ...packed.filter(({ id }) => !awake.has(id)).map(({ id, at }) => ({ id, last_activity_at: at, isPacked: true }))].sort(order).slice(first, most);
  const shown = both.slice(0, FILTER_PAGE_SIZE);
  const idsOf = (wanted) => shown.filter(({ isPacked = false }) => isPacked === wanted).map(({ id }) => Number(id));
  const unseen = await withErased(env, hidden);
  const cards = [...(await packedCardsOf(env, idsOf(true))).values()].filter((card) => !unseen.has(card.author) && fits(card, filter, unseen));
  const [old, found] = await Promise.all([
    packedPosts(env, cards, hidden),
    rows(db(env).prepare(`SELECT ${COLUMNS} ${FROM}p.id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify(idsOf(false)))),
  ]);
  const byId = new Map((await rowsOf(env, viewer, found)).map((row) => [row.id, row]));
  for (const card of cards) {
    byId.set(card.id, {
      id: card.id, board: card.board, author: old.get(card.id).author.username, excerpt: maskedExcerpt(card.body, EXCERPT_CHARS),
      createdAt: isoTime(card.at), replies: old.get(card.id).replyCount,
    });
  }
  return { rows: shown.flatMap(({ id }) => byId.get(Number(id)) ?? []), hasMore: both.length > FILTER_PAGE_SIZE };
}

function readFilteredList(url, request) {
  const page = pageFrom(url, LAST_FILTER_PAGE);
  const { filter, ignored } = parseQuery(url.searchParams.get("q") ?? "");
  const sorted = Object.keys(filter).sort().map((name) => [name, filter[name]]);
  return {
    cacheKey: `/list-filter/${page}/${encodeURIComponent(JSON.stringify([sorted, ignored]))}`,
    async build(env, viewer) {
      const solvedWorks = Object.hasOwn(filter, "solved") && await isModuleOn(env, "discourse-solved", request);
      const where = conditions(viewer, filter, solvedWorks);
      const pick = (columns, tail) => rows(db(env).prepare(
        `SELECT ${columns} ${FROM}${publicFaceSql("p")}${where.map(({ sql }) => ` AND ${sql}`).join("")}${viewerBlockFilterSql(viewer, "p.author_id")} ` +
          `ORDER BY ${filter.order === "active" ? "p.last_activity_at DESC, " : ""}p.id DESC ${tail}`,
      ).bind(...where.flatMap(({ binds }) => binds), ...blockBinds(viewer)));
      if (await hasPackedForums(env)) return { ...await mixedPage(env, viewer, { filter, solvedWorks, page, pick }), ignored, page };
      const found = await pick(COLUMNS, `LIMIT ${FILTER_PAGE_SIZE + 1} OFFSET ${page * FILTER_PAGE_SIZE}`);
      return { ...await finishPage(env, viewer, found, FILTER_PAGE_SIZE), ignored, page };
    },
  };
}

const LISTS = Object.freeze({ "/api/top-lists": readTopList, "/api/list-filter": readFilteredList });

export async function handlePostListRoutes(request, env, url, path, method) {
  if (!Object.hasOwn(LISTS, path)) return null;
  if (method !== "GET") throw new HttpError(405, "that doesn't work here.");
  await rateLimit(request, env, "read");
  const list = LISTS[path](url, request);
  const viewer = await viewerOrGuest(request, env);
  return json(viewer
    ? await list.build(env, viewer)
    : await edgeCachedJson(request, env, list.cacheKey, () => list.build(env, null), EDGE_TEXT_TTL_SECONDS));
}
