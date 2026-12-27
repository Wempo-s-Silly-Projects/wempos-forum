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

// v4.0 core leaf: read-time visibility — the single predicate every read
// path consults. No imports: it is pure SQL over forumDb(env).
//
// Nuke rule (v3.0.1): hidden content (a hidden post, or ANY content by an
// actively-banned author) is invisible to everyone EXCEPT staff (the admin
// tier and the owner, in the v3.1 public vocabulary — the author included).
// Normal surfaces (feeds, replies, detail,
// search, history) never carry it (the list SQL binds a no-match bypass
// sentinel); the only in-app door is the desk's hidden-posts page
// (GET /api/admin/hidden). An expired or revoked ban restores content
// without any write ("now" stays SQL-computed and bind-free).
//
// Member blocks (v4.4): a block pair hides post content between the two
// members in BOTH directions — the blockee can't read the blocker's posts
// (or interact with them: reactions/replies gate here too) and the blocker
// doesn't see the blockee's. Staff bypass, like the ban check, so desk
// review never breaks on a member block.
import { forumDb } from "./forum-db.ts";
interface VisibilityRow {
  readonly visibility?: unknown;
  readonly author_id?: unknown;
  readonly parent_id?: unknown;
}

// Constant work (hidden-posts audit): canViewPost always runs exactly ONE
// query, whatever the answer and whatever the reason, so response time can't
// tell a missing id from a hidden post, a banned author, a hidden or banned
// ancestor or a block pair (each D1 query is a network round trip). The query
// fetches the parent and the grandparent with the ban and block facts for all
// three levels; the decision below is the same truth table as before.
interface ChainRow {
  readonly ban0?: unknown;
  readonly block0?: unknown;
  readonly p1_id?: unknown;
  readonly p1_visibility?: unknown;
  readonly p1_parent?: unknown;
  readonly ban1?: unknown;
  readonly block1?: unknown;
  readonly p2_id?: unknown;
  readonly p2_visibility?: unknown;
  readonly ban2?: unknown;
  readonly block2?: unknown;
}

export async function canViewPost(
  env: Env,
  row: VisibilityRow | null | undefined,
  viewer: { readonly id?: unknown; readonly role?: unknown } | null | undefined,
): Promise<boolean> {
  const isStaff = Boolean(viewer && (viewer.role === "owner" || viewer.role === "admin"));
  const viewerId = !isStaff && viewer && viewer.id ? Number(viewer.id) : null;
  const parentId = row && row.parent_id !== null && row.parent_id !== undefined ? Number(row.parent_id) : null;
  const chain = await forumDb(env).prepare(chainSql()).bind(
    row ? Number(row.author_id) : null, parentId, viewerId,
  ).first<ChainRow>();
  if (!row) return false;
  // Same order as the old sequential checks: the row, then each ancestor.
  // Staff bypass visibility, bans and blocks, but a missing ancestor row
  // still fails for everyone.
  const levelOk = (visibility: unknown, banned: unknown, blocked: unknown): boolean =>
    isStaff || (visibility === "public" && !Number(banned) && !Number(blocked));
  if (!levelOk(row.visibility, chain?.ban0, chain?.block0)) return false;
  if (parentId === null) return true;
  if (!chain || chain.p1_id === null || chain.p1_id === undefined) return false;
  if (!levelOk(chain.p1_visibility, chain.ban1, chain.block1)) return false;
  if (chain.p1_parent === null || chain.p1_parent === undefined) return true;
  if (chain.p2_id === null || chain.p2_id === undefined) return false;
  return levelOk(chain.p2_visibility, chain.ban2, chain.block2);
}

// canViewPost for a whole list at once, with the same answer per row, in at
// most four queries whatever the list length (parents, grandparents, active
// bans, block pairs) instead of up to seven per row. Lists that gate in JS
// (deep reply search) use it so a page stays well under the free Workers
// plan's 50 outbound calls once the database is reached over HTTP (Turso).
interface AncestorRow extends VisibilityRow { readonly id?: unknown }

const idList = (values: Iterable<unknown>): number[] =>
  [...new Set([...values].filter((value) => value !== null && value !== undefined).map(Number))];

export async function canViewPosts(
  env: Env,
  rows: readonly (VisibilityRow | null | undefined)[],
  viewer: { readonly id?: unknown; readonly role?: unknown } | null | undefined,
): Promise<boolean[]> {
  const isStaff = Boolean(viewer && (viewer.role === "owner" || viewer.role === "admin"));
  const candidates = rows.map((row) => (row && (row.visibility === "public" || isStaff) ? row : null));
  const db = forumDb(env);
  const posts = new Map<number, AncestorRow>();
  const fetchPosts = async (ids: number[]): Promise<void> => {
    const missing = ids.filter((id) => !posts.has(id));
    if (missing.length === 0) return;
    const result = await db.prepare(
      "SELECT id, author_id, visibility, parent_id FROM posts WHERE id IN (SELECT value FROM json_each(?))",
    ).bind(JSON.stringify(missing)).all<AncestorRow>();
    for (const row of result.results || []) posts.set(Number(row.id), row);
  };
  await fetchPosts(idList(candidates.map((row) => row?.parent_id)));
  await fetchPosts(idList(candidates.map((row) => {
    const parent = row && row.parent_id !== null && row.parent_id !== undefined ? posts.get(Number(row.parent_id)) : undefined;
    return parent?.parent_id;
  })));
  const authors = idList([...candidates.map((row) => row?.author_id), ...[...posts.values()].map((row) => row.author_id)]);
  const banned = new Set<number>();
  if (!isStaff && authors.length > 0) {
    const result = await db.prepare(
      "SELECT DISTINCT b.user_id AS id FROM bans b WHERE b.user_id IN (SELECT value FROM json_each(?)) AND b.revoked_at IS NULL " +
      "AND (b.expires_at IS NULL OR b.expires_at > CAST(strftime('%s','now') AS INTEGER))",
    ).bind(JSON.stringify(authors)).all();
    for (const row of result.results || []) banned.add(Number(row.id));
  }
  const blocked = new Set<number>();
  if (!isStaff && viewer && viewer.id && authors.length > 0) {
    const result = await db.prepare(
      "SELECT blocked_id AS id FROM blocks WHERE blocker_id = ?1 AND blocked_id IN (SELECT value FROM json_each(?2)) " +
      "UNION SELECT blocker_id AS id FROM blocks WHERE blocked_id = ?1 AND blocker_id IN (SELECT value FROM json_each(?2))",
    ).bind(Number(viewer.id), JSON.stringify(authors)).all();
    for (const row of result.results || []) blocked.add(Number(row.id));
  }
  const levelOk = (row: VisibilityRow): boolean =>
    !banned.has(Number(row.author_id)) && !blocked.has(Number(row.author_id));
  return candidates.map((row) => {
    if (!row || !levelOk(row)) return false;
    let ancestorId = row.parent_id;
    for (let depth = 0; ancestorId !== null && ancestorId !== undefined && depth < 2; depth++) {
      const ancestor = posts.get(Number(ancestorId));
      if (!ancestor || (ancestor.visibility !== "public" && !isStaff) || !levelOk(ancestor)) return false;
      ancestorId = ancestor.parent_id;
    }
    return true;
  });
}

// Wave 40 (whole-repo visibility audit): the SQL twins of canViewPost for
// list reads that cannot loop per row. ACTIVE_BAN_SQL(column) is the active-
// ban predicate keyed on any user-id column (expired/revoked bans don't
// count); it binds nothing.
export const ACTIVE_BAN_SQL = (column: string): string =>
  "EXISTS (SELECT 1 FROM bans b WHERE b.user_id = " + column +
  " AND b.revoked_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > " +
  "CAST(strftime('%s','now') AS INTEGER)))";

// canViewPost's one query. Binds ?1 the row's author, ?2 its parent id (or
// NULL), ?3 the non-staff viewer's id (or NULL: no block can match).
const chainBlockSql = (column: string): string =>
  "EXISTS (SELECT 1 FROM blocks bk WHERE (bk.blocker_id = ?3 AND bk.blocked_id = " + column +
  ") OR (bk.blocked_id = ?3 AND bk.blocker_id = " + column + "))";
let chainSqlText = "";
function chainSql(): string {
  if (!chainSqlText) {
    chainSqlText = "SELECT " + ACTIVE_BAN_SQL("?1") + " AS ban0, " + chainBlockSql("?1") + " AS block0, " +
      "p1.id AS p1_id, p1.visibility AS p1_visibility, p1.parent_id AS p1_parent, " +
      ACTIVE_BAN_SQL("p1.author_id") + " AS ban1, " + chainBlockSql("p1.author_id") + " AS block1, " +
      "p2.id AS p2_id, p2.visibility AS p2_visibility, " +
      ACTIVE_BAN_SQL("p2.author_id") + " AS ban2, " + chainBlockSql("p2.author_id") + " AS block2 " +
      "FROM (SELECT 1) AS one LEFT JOIN posts p1 ON p1.id = ?2 LEFT JOIN posts p2 ON p2.id = p1.parent_id";
  }
  return chainSqlText;
}

const viewableLevelSql = (alias: string, viewer = "?"): string =>
  alias + ".visibility = 'public' AND NOT " + ACTIVE_BAN_SQL(alias + ".author_id") +
  " AND NOT EXISTS (SELECT 1 FROM blocks bk WHERE (bk.blocker_id = " + viewer + " AND bk.blocked_id = " +
  alias + ".author_id) OR (bk.blocked_id = " + viewer + " AND bk.blocker_id = " + alias + ".author_id))";

// Wave 5.10: canViewPost for a GUEST as one bind-free predicate on a posts
// alias — the row, its parent and the root each public and by an author with
// no active ban. Public numbers (leaderboard, profile counts) and the
// archive's deletion-time visibility read through it, so a public reply under
// a hidden or banned-author root never counts and never archives as public.
const publicLevelSql = (alias: string): string =>
  alias + ".visibility = 'public' AND NOT " + ACTIVE_BAN_SQL(alias + ".author_id");
export function publicChainSql(alias: string): string {
  return "(" + publicLevelSql(alias) + " AND (" + alias + ".parent_id IS NULL OR EXISTS (SELECT 1 FROM posts pc1 " +
    "WHERE pc1.id = " + alias + ".parent_id AND " + publicLevelSql("pc1") +
    " AND (pc1.parent_id IS NULL OR EXISTS (SELECT 1 FROM posts pc2 WHERE pc2.id = pc1.parent_id AND " +
    publicLevelSql("pc2") + ")))))";
}

// canViewPost for a signed-in NON-STAFF viewer, as one EXISTS over a post id
// expression: the post, its parent and the root are each public, by an
// unbanned author, and not block-paired with the viewer (either direction).
// Binds the viewer id VIEWABLE_POST_BINDS times, in text order. Staff callers
// skip it (their reads bypass, as canViewPost does).
export const VIEWABLE_POST_BINDS = 6;
export function viewablePostSql(idExpr: string): string {
  return viewablePostForViewerSql(idExpr, "?");
}

// The same predicate with the viewer as a column (or "?"), for one query over
// many recipients: push notifications check every recipient's view of the
// post at send time (api/push.ts). Binds nothing when `viewerExpr` is a column.
export function viewablePostForViewerSql(idExpr: string, viewerExpr: string): string {
  return "EXISTS (SELECT 1 FROM posts vp0 WHERE vp0.id = " + idExpr + " AND " + viewableLevelSql("vp0", viewerExpr) +
    " AND (vp0.parent_id IS NULL OR EXISTS (SELECT 1 FROM posts vp1 WHERE vp1.id = vp0.parent_id AND " +
    viewableLevelSql("vp1", viewerExpr) +
    " AND (vp1.parent_id IS NULL OR EXISTS (SELECT 1 FROM posts vp2 WHERE vp2.id = vp1.parent_id AND " +
    viewableLevelSql("vp2", viewerExpr) + ")))))";
}
