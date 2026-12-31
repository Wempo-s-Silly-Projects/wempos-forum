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
import { blockBinds, openReplySql, replyCounts } from "./core/post-cards.js";
import { hiddenProfileSql } from "./core/post-flags.js";
import { viewerOrGuest } from "./core/profile-gate.js";
import { isStaffViewer } from "./core/roles.js";
import { maskedExcerpt } from "./core/spoilers.js";
import { solvedSql } from "./solved.js";
import { likesOfSql, publicFaceSql } from "./user-summary.js";

const EXCERPT_CHARS = 200;
const DAY_SECONDS = 86400;
const COLUMNS = "p.id, p.board, p.author_id, u.username, p.body, p.created_at";
const FROM = "FROM posts p JOIN users u ON u.id = p.author_id WHERE p.parent_id IS NULL AND ";

async function finishPage(env, viewer, found, size) {
  const shown = found.slice(0, size);
  const counts = await replyCounts(env, viewer, shown.map((row) => ({ id: Number(row.id), author: { id: Number(row.author_id) } })));
  return {
    rows: shown.map((row) => ({
      id: Number(row.id),
      board: row.board || "general",
      author: row.username,
      excerpt: maskedExcerpt(row.body, EXCERPT_CHARS),
      createdAt: isoTime(row.created_at),
      replies: counts.get(Number(row.id)),
      ...(row.likes === undefined ? {} : { likes: Number(row.likes) }),
    })),
    hasMore: found.length > size,
  };
}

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

/** Each filter as { sql, binds }. "solved" does nothing while that module is off. */
async function conditions(env, request, viewer, filter) {
  const hasReplies = `EXISTS (SELECT 1 FROM posts r WHERE r.parent_id = p.id AND ${openReplySql("r", viewer)})`;
  const all = {
    board: { sql: "COALESCE(p.board, 'general') = ?", binds: [filter.board] },
    // A hidden profile is like a name nobody has, as in search.
    by: {
      sql: `u.username_key = ?${isStaffViewer(viewer) ? "" : ` AND (u.id = ? OR NOT ${hiddenProfileSql("u.id")})`}`,
      binds: [filter.by, ...(isStaffViewer(viewer) ? [] : [viewer?.id ?? -1])],
    },
    after: { sql: "p.created_at >= ?", binds: [filter.after] },
    before: { sql: "p.created_at < ?", binds: [filter.before] },
    replies: { sql: `${filter.replies === "none" ? "NOT " : ""}${hasReplies}`, binds: blockBinds(viewer) },
    solved: { sql: `${filter.solved ? "" : "NOT "}${solvedSql("p")}`, binds: [] },
  };
  const solvedWorks = Object.hasOwn(filter, "solved") && await isModuleOn(env, "discourse-solved", request);
  return Object.keys(all).filter((name) => Object.hasOwn(filter, name) && (name !== "solved" || solvedWorks)).map((name) => all[name]);
}

function readFilteredList(url, request) {
  const page = pageFrom(url, LAST_FILTER_PAGE);
  const { filter, ignored } = parseQuery(url.searchParams.get("q") ?? "");
  const sorted = Object.keys(filter).sort().map((name) => [name, filter[name]]);
  return {
    cacheKey: `/list-filter/${page}/${encodeURIComponent(JSON.stringify([sorted, ignored]))}`,
    async build(env, viewer) {
      const where = await conditions(env, request, viewer, filter);
      const found = await rows(db(env).prepare(
        `SELECT ${COLUMNS} ${FROM}${publicFaceSql("p")}${where.map(({ sql }) => ` AND ${sql}`).join("")}${viewerBlockFilterSql(viewer, "p.author_id")} ` +
          `ORDER BY ${filter.order === "active" ? "p.last_activity_at DESC, " : ""}p.id DESC LIMIT ${FILTER_PAGE_SIZE + 1} OFFSET ${page * FILTER_PAGE_SIZE}`,
      ).bind(...where.flatMap(({ binds }) => binds), ...blockBinds(viewer)));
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
