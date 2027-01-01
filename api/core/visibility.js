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

// Read-time visibility: the one rule every read path asks.
//
// Hidden content (a hidden post, or ANY content by an actively banned author)
// is invisible to everyone except staff (admins and the owner). Normal
// surfaces never carry it; an expired or revoked ban brings content back with
// no write ("now" is worked out in SQL and binds nothing).
//
// Member blocks hide post content between the two members in both
// directions. Staff bypass that too, so desk review never breaks.
import { db } from "./db.js";
import { blockPairSql } from "./blocks.js";
import { isStaffViewer } from "./roles.js";

const NOW_SQL = "CAST(strftime('%s','now') AS INTEGER)";

/** The active-ban predicate on any user id column. Binds nothing. */
export const ACTIVE_BAN_SQL = (column) =>
  `EXISTS (SELECT 1 FROM bans b WHERE b.user_id = ${column} AND b.revoked_at IS NULL ` +
  `AND (b.expires_at IS NULL OR b.expires_at > ${NOW_SQL}))`;

/** Whether one member has an active ban right now. For single-member reads. */
export async function userActivelyBanned(env, userId) {
  const row = await db(env).prepare(`SELECT ${ACTIVE_BAN_SQL("?")} AS banned`).bind(Number(userId)).first();
  return Number(row?.banned) === 1;
}

// The post's own ban and block, its parent and its grandparent, in one row.
// ?1 the author, ?2 the parent's id or null, ?3 the viewer's id, or null when
// no block can count.
const LEVELS_SQL = `SELECT ${ACTIVE_BAN_SQL("?1")} AS banned0, ${blockPairSql("?3", "?1")} AS blocked0, ` +
  [1, 2].map((level) => `p${level}.id AS id${level}, p${level}.visibility AS visibility${level}, p${level}.parent_id AS parent${level}, ` +
    `${ACTIVE_BAN_SQL(`p${level}.author_id`)} AS banned${level}, ${blockPairSql("?3", `p${level}.author_id`)} AS blocked${level}`).join(", ") +
  " FROM (SELECT 1) LEFT JOIN posts p1 ON p1.id = ?2 LEFT JOIN posts p2 ON p2.id = p1.parent_id";

/**
 * Can this viewer read this post? The post and every ancestor up to the root
 * (at most two) must each pass, so a hidden root never leaks through a
 * public reply. Anything nested deeper counts as not viewable.
 *
 * Always one query, whatever the answer and also when there is no row, so how
 * long it takes doesn't tell a hidden post from a missing one. That works only
 * if the caller asks before it looks whether the row is there.
 */
export async function canViewPost(env, row, viewer) {
  const staff = isStaffViewer(viewer);
  const found = await db(env).prepare(LEVELS_SQL)
    .bind(row ? Number(row.author_id) : null, row?.parent_id ?? null, staff ? null : viewer?.id ?? null).first();
  if (!row) return false;
  const passes = (visibility, level) => staff || (visibility === "public" && !found[`banned${level}`] && !found[`blocked${level}`]);
  if (!passes(row.visibility, 0)) return false;
  if ((row.parent_id ?? null) === null) return true;
  if (found.id1 === null || !passes(found.visibility1, 1)) return false;
  if (found.parent1 === null) return true;
  return found.id2 !== null && passes(found.visibility2, 2) && (staff || found.parent2 === null);
}

const idList = (values) => [...new Set([...values].filter((value) => value !== null && value !== undefined).map(Number))];

async function idsMatching(env, sql, ...binds) {
  const result = await db(env).prepare(sql).bind(...binds).all();
  return new Set((result.results || []).map((row) => Number(row.id)));
}

/**
 * canViewPost for a whole list, same answer per row, in at most four queries
 * whatever the length (parents, grandparents, active bans, block pairs), so
 * a page stays under the free plan's 50 calls when the database is reached
 * over HTTP.
 */
export async function canViewPosts(env, list, viewer) {
  const staff = isStaffViewer(viewer);
  const candidates = list.map((row) => (row && (row.visibility === "public" || staff) ? row : null));
  const posts = new Map();
  const fetchPosts = async (ids) => {
    const missing = ids.filter((id) => !posts.has(id));
    if (missing.length === 0) return;
    const result = await db(env).prepare(
      "SELECT id, author_id, visibility, parent_id FROM posts WHERE id IN (SELECT value FROM json_each(?))",
    ).bind(JSON.stringify(missing)).all();
    for (const row of result.results || []) posts.set(Number(row.id), row);
  };
  await fetchPosts(idList(candidates.map((row) => row?.parent_id)));
  await fetchPosts(idList(candidates.map((row) => (row?.parent_id == null ? undefined : posts.get(Number(row.parent_id))?.parent_id))));
  const authors = idList([...candidates.map((row) => row?.author_id), ...[...posts.values()].map((row) => row.author_id)]);
  const asked = JSON.stringify(authors);
  const banned = !staff && authors.length > 0 ? await idsMatching(env,
    "SELECT DISTINCT b.user_id AS id FROM bans b WHERE b.user_id IN (SELECT value FROM json_each(?)) " +
      `AND b.revoked_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > ${NOW_SQL})`, asked) : new Set();
  const blocked = !staff && viewer?.id && authors.length > 0 ? await idsMatching(env,
    "SELECT blocked_id AS id FROM blocks WHERE blocker_id = ?1 AND blocked_id IN (SELECT value FROM json_each(?2)) " +
      "UNION SELECT blocker_id AS id FROM blocks WHERE blocked_id = ?1 AND blocker_id IN (SELECT value FROM json_each(?2))",
    Number(viewer.id), asked) : new Set();
  const levelOk = (row) => !banned.has(Number(row.author_id)) && !blocked.has(Number(row.author_id));
  return candidates.map((row) => {
    if (!row || !levelOk(row)) return false;
    let ancestorId = row.parent_id;
    for (let depth = 0; ancestorId !== null && ancestorId !== undefined && depth < 2; depth += 1) {
      const ancestor = posts.get(Number(ancestorId));
      if (!ancestor || (ancestor.visibility !== "public" && !staff) || !levelOk(ancestor)) return false;
      ancestorId = ancestor.parent_id;
    }
    return staff || (ancestorId ?? null) === null;
  });
}

const publicLevelSql = (alias) => `${alias}.visibility = 'public' AND NOT ${ACTIVE_BAN_SQL(alias + ".author_id")}`;

/**
 * canViewPost for a GUEST as one bind-free predicate on a posts alias: the
 * row, its parent and the root each public and by an author with no active
 * ban. Public numbers (leaderboards, profile counts) read through it. `also`
 * adds a condition to each of those levels.
 */
export function publicChainSql(alias, also = () => "") {
  const level = (at) => publicLevelSql(at) + also(at);
  return `(${level(alias)} AND (${alias}.parent_id IS NULL OR EXISTS (SELECT 1 FROM posts pc1 ` +
    `WHERE pc1.id = ${alias}.parent_id AND ${level("pc1")} ` +
    "AND (pc1.parent_id IS NULL OR EXISTS (SELECT 1 FROM posts pc2 WHERE pc2.id = pc1.parent_id AND " +
    `${level("pc2")} AND pc2.parent_id IS NULL)))))`;
}

const viewableLevelSql = (alias, viewer) =>
  `${publicLevelSql(alias)} AND NOT EXISTS (SELECT 1 FROM blocks bk WHERE (bk.blocker_id = ${viewer} AND bk.blocked_id = ` +
  `${alias}.author_id) OR (bk.blocked_id = ${viewer} AND bk.blocker_id = ${alias}.author_id))`;

// canViewPost for a signed-in NON-STAFF viewer, as one EXISTS over a post id
// expression. Binds the viewer id VIEWABLE_POST_BINDS times, in text order.
// Staff callers skip it. With a column as the viewer it binds nothing.
export const VIEWABLE_POST_BINDS = 6;
export function viewablePostSql(idExpr, viewer = "?") {
  return `EXISTS (SELECT 1 FROM posts vp0 WHERE vp0.id = ${idExpr} AND ${viewableLevelSql("vp0", viewer)} ` +
    "AND (vp0.parent_id IS NULL OR EXISTS (SELECT 1 FROM posts vp1 WHERE vp1.id = vp0.parent_id AND " +
    `${viewableLevelSql("vp1", viewer)} AND (vp1.parent_id IS NULL OR EXISTS (SELECT 1 FROM posts vp2 WHERE vp2.id = vp1.parent_id AND ` +
    `${viewableLevelSql("vp2", viewer)} AND vp2.parent_id IS NULL)))))`;
}

/** canViewPost for any viewer (null: a guest) on a posts alias, as { sql, binds }. */
export function viewableBySql(alias, viewer) {
  if (isStaffViewer(viewer)) return { sql: "1", binds: [] };
  if (!viewer?.id) return { sql: publicChainSql(alias), binds: [] };
  return { sql: viewablePostSql(`${alias}.id`), binds: Array(VIEWABLE_POST_BINDS).fill(Number(viewer.id)) };
}

/**
 * A NOT EXISTS clause that drops posts whose author (alias.author_id, or a
 * bare author_id with no alias) is banned right now. Binds nothing.
 */
export function banFilterSql(alias) {
  const prefix = alias ? alias + "." : "";
  return "NOT EXISTS (SELECT 1 FROM bans b WHERE b.user_id = " + prefix + "author_id " +
    "AND b.revoked_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > " +
    "CAST(strftime('%s','now') AS INTEGER)))";
}
