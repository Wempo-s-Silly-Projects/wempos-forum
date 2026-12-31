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

// The member directory: GET /api/user-directory?order=&period=&page=&name=.
// Lists everyone who isn't banned or a kid account. Unless you're staff,
// hidden profiles and members on either side of a block with you drop out
// (you always see yourself). Counts are the public face only, like the
// summary. The "user-directory" module (off by default) 404s it.
//
// The numbers come from member-counts.js. They're ranked in blocks of ten pages
// that visitors share, and who may be seen is asked again for every visitor.
import { viewerBlockFilterSql } from "./core/blocks.js";
import { db, rows } from "./core/db.js";
import { HttpError, json, rateLimit } from "./core/http.js";
import { NOT_KID_SQL } from "./core/kid-limits.js";
import { hiddenProfileSql } from "./core/post-flags.js";
import { viewerOrGuest } from "./core/profile-gate.js";
import { isStaffViewer } from "./core/roles.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { DID_SOMETHING, PERIOD_SECONDS, TOP_MEMBERS, askMemberCounts } from "./member-counts.js";

const DIRECTORY_PATH = "/api/user-directory";
export const PAGE_SIZE = 50;
const MAX_PAGE = 200;
const PAGES_PER_BLOCK = 10;
const BLOCK_SIZE = PAGE_SIZE * PAGES_PER_BLOCK; // plus one is TOP_MEMBERS
const HOUR = 3600;
const DAY = 24 * HOUR;
const NAME_PATTERN = /^[\p{L}\p{N}_.-]{1,32}$/u;

// What each order sorts by.
const ORDERS = new Map([
  ["likes_received", "likes_received"],
  ["likes_given", "likes_given"],
  ["posts", "threads"],
  ["replies", "replies"],
  ["joined", "(SELECT created_at FROM users WHERE id = uid)"],
]);

/** A clean query: anything unknown falls back to its default, never an error. */
export function parseDirectoryQuery(url) {
  const get = (name) => url.searchParams.get(name) ?? "";
  const page = Number(get("page"));
  const name = get("name").trim().toLowerCase();
  return {
    order: ORDERS.has(get("order")) ? get("order") : "likes_received",
    period: Object.hasOwn(PERIOD_SECONDS, get("period")) ? get("period") : "all",
    page: Number.isSafeInteger(page) && page >= 0 && page <= MAX_PAGE ? page : 0,
    name: NAME_PATTERN.test(name) ? name : "",
  };
}

const STARTS_WITH = "uid IN (SELECT id FROM users WHERE substr(username_key, 1, ?) = ?)";

/** One block of the ranking, for everyone who asks: [{ uid, threads, replies, likes_received, likes_given }]. */
function rankedBlock(request, env, { order, period, name }, block) {
  // Somebody who just joined should be on the first pages of who joined last.
  // A period's list isn't about them, and further back they change nothing.
  const newest = order === "joined" && period === "all" && block === 0 && !name;
  const wanted = [name && STARTS_WITH, period !== "all" && DID_SOMETHING].filter(Boolean);
  return askMemberCounts(request, env, {
    period,
    key: `directory/${order}/${block}/${encodeURIComponent(name)}`,
    top: block === 0 && !name && BLOCK_SIZE < TOP_MEMBERS && (order !== "joined" || newest),
    binds: name ? [[...name].length, name] : [],
    maxAge: newest ? HOUR : DAY,
    sql: (counts) => `SELECT uid, threads, replies, likes_received, likes_given FROM (${counts})${wanted.length ? " WHERE " + wanted.join(" AND ") : ""} ` +
      // One more than a block, to know whether there's another.
      `ORDER BY ${ORDERS.get(order)} DESC, uid LIMIT ${BLOCK_SIZE + 1} OFFSET ${block * BLOCK_SIZE}`,
  });
}

/** Who of these this viewer may see: a map from id to the member's row. */
async function visibleMembers(env, viewer, ids) {
  const hidden = hiddenProfileSql("u.id");
  const blocks = viewerBlockFilterSql(viewer, "u.id");
  const profiles = isStaffViewer(viewer) ? "" : ` AND (u.id = ? OR NOT ${hidden})`;
  const found = await rows(db(env).prepare(
    "SELECT u.id, u.username, u.username_key, u.created_at FROM users u WHERE u.id IN (SELECT value FROM json_each(?)) " +
      `AND u.role IN ('member', 'moderator', 'admin') AND NOT ${ACTIVE_BAN_SQL("u.id")} AND ${NOT_KID_SQL("u")}${profiles}${blocks}`,
  ).bind(JSON.stringify(ids), ...(profiles ? [viewer?.id ?? 0] : []), ...(blocks ? [viewer.id, viewer.id] : [])));
  return new Map(found.map((row) => [Number(row.id), row]));
}

const toMember = ({ numbers, row }) => ({
  id: Number(row.id), username: String(row.username),
  posts: Number(numbers.threads), replies: Number(numbers.replies),
  likesReceived: Number(numbers.likes_received), likesGiven: Number(numbers.likes_given),
  joinedAt: new Date(Number(row.created_at) * 1000).toISOString(),
});

/** The ranking again with the names, for members with the same number. */
function compare(order) {
  const value = ({ numbers, row }) => Number(order === "joined" ? row.created_at : numbers[ORDERS.get(order)]);
  return (a, b) => value(b) - value(a) || (a.row.username_key < b.row.username_key ? -1 : 1);
}

async function readDirectory(request, env, query, viewer) {
  const block = Math.floor(query.page / PAGES_PER_BLOCK);
  const ranked = await rankedBlock(request, env, query, block);
  const inBlock = ranked.slice(0, BLOCK_SIZE);
  const visible = await visibleMembers(env, viewer, inBlock.map(({ uid }) => Number(uid)));
  const members = inBlock.map((numbers) => ({ numbers, row: visible.get(Number(numbers.uid)) }))
    .filter(({ row }) => row).sort(compare(query.order)).map(toMember);
  const start = (query.page % PAGES_PER_BLOCK) * PAGE_SIZE;
  return { ...query, members: members.slice(start, start + PAGE_SIZE), more: members.length > start + PAGE_SIZE || ranked.length > BLOCK_SIZE };
}

export async function handleUserDirectoryRoutes(request, env, url, path, method) {
  if (path !== DIRECTORY_PATH) return null;
  if (method !== "GET") throw new HttpError(405, "that doesn't work here.");
  await rateLimit(request, env, "read");
  const query = parseDirectoryQuery(url);
  const viewer = await viewerOrGuest(request, env);
  return json(await readDirectory(request, env, query, viewer));
}
