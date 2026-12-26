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

// The thread view's reads (GET /api/posts/<id>), in as few statements as the
// answer allows (free-plan cost work, 2026-12-26). Before, a thread cost one
// statement per direct reply (its sub-reply count) plus about fifteen more:
// 110 on a 120-reply thread. Now:
//   1. the post row, with everything canViewPost asks about (the author's
//      active ban, a block pair with the viewer, and up to two ancestors with
//      theirs), the viewer's flags (subscribed, bookmarked, muted) and
//      whether a poll rides it;
//   2. the direct replies, each with its sub-reply count, and the parent's
//      body bound once instead of looked up per reply;
//   3. the attachments of the post and its replies (one per 100 ids: D1
//      takes at most 100 bound values);
//   4. the poll, only when there is one.
// Every rule is the one the old reads applied (canViewPost, listReplies,
// attachSubReplyCounts, subscriberFlagForViewer, bookmarkFlagForViewer,
// threadMuteFlagForViewer, pollPayload): the responses are byte-for-byte the
// same (scripts/cost/compare.ts, tests/post-detail-budget.test.ts).
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { attachmentRowsForView } from "./attachments.ts";
import { deadlinePassed } from "./polls.ts";
import { nowSeconds } from "./core/crypto.ts";
import { POST_SELECT, publicPost } from "./core/shapers.ts";
import { viewerBlockFilterSql } from "./core/blocks.ts";
import { ACTIVE_BAN_SQL } from "./core/visibility.ts";

type Viewer = { readonly id?: unknown; readonly role?: unknown } | null | undefined;
type Row = Readonly<Record<string, unknown>>;

const SELECT_PREFIX = "SELECT ";
// POST_SELECT's only bind is the viewer's reaction, after parent_body; the
// splices below rely on that, so a change to POST_SELECT fails loudly here.
const PARENT_BODY_SQL = "(SELECT parent.body FROM posts parent WHERE parent.id = p.parent_id) AS parent_body";
if (!POST_SELECT.startsWith(SELECT_PREFIX) || !POST_SELECT.includes(PARENT_BODY_SQL) ||
  POST_SELECT.split("?").length !== 2 || POST_SELECT.indexOf("?") < POST_SELECT.indexOf(PARENT_BODY_SQL)) {
  throw new Error("api/post-detail.ts: POST_SELECT changed shape; update the detail splices");
}
const POST_COLUMNS = POST_SELECT.slice(SELECT_PREFIX.length);
// The attachments lookup binds one value per id; D1 allows 100 per statement.
export const D1_MAX_BINDS = 100;

const staffViewer = (viewer: Viewer): boolean => Boolean(viewer && (viewer.role === "owner" || viewer.role === "admin"));
const isTrue = (value: unknown): boolean => Number(value) === 1;
const isNil = (value: unknown): boolean => value === null || value === undefined;

// blockPairExists for one column: either direction, viewer bound twice.
const pairSql = (column: string): string => "EXISTS (SELECT 1 FROM blocks WHERE (blocker_id = ? AND blocked_id = " +
  column + ") OR (blocker_id = " + column + " AND blocked_id = ?))";

const DETAIL_SQL = SELECT_PREFIX +
  ACTIVE_BAN_SQL("p.author_id") + " AS vis_banned0, " + pairSql("p.author_id") + " AS vis_pair0, " +
  "a1.id AS vis_a1_id, a1.visibility AS vis_a1_visibility, a1.parent_id AS vis_a1_parent, " +
  ACTIVE_BAN_SQL("a1.author_id") + " AS vis_banned1, " + pairSql("a1.author_id") + " AS vis_pair1, " +
  "a2.id AS vis_a2_id, a2.visibility AS vis_a2_visibility, " +
  ACTIVE_BAN_SQL("a2.author_id") + " AS vis_banned2, " + pairSql("a2.author_id") + " AS vis_pair2, " +
  "EXISTS (SELECT 1 FROM thread_subscriptions WHERE user_id = ? AND post_id = p.id) AS viewer_subscribed, " +
  "EXISTS (SELECT 1 FROM bookmarks WHERE user_id = ? AND post_id = p.id) AS viewer_bookmarked, " +
  "EXISTS (SELECT 1 FROM thread_mutes WHERE user_id = ? AND post_id = p.id) AS viewer_muted, " +
  "EXISTS (SELECT 1 FROM polls WHERE post_id = p.id) AS has_poll, " +
  POST_COLUMNS +
  "LEFT JOIN posts a1 ON a1.id = p.parent_id LEFT JOIN posts a2 ON a2.id = a1.parent_id " +
  "WHERE p.id = ? LIMIT 1";

// postById plus the columns above, in one statement.
export async function detailRowById(env: Pick<Env, "FORUM_DB">, postId: number, viewer: Viewer): Promise<Record<string, unknown> | null> {
  const viewerId = viewer ? viewer.id : null;
  const pairId = viewer && viewer.id ? Number(viewer.id) : -1;
  const flagId = viewerId === null || viewerId === undefined ? -1 : Number(viewerId);
  const row = await forumDb(env).prepare(DETAIL_SQL).bind(
    pairId, pairId, pairId, pairId, pairId, pairId,
    flagId, flagId, flagId,
    viewerId || -1, postId,
  ).first();
  return row || null;
}

// canViewPost, answered from detailRowById's columns: hidden, banned or
// blocked (either way) for non-staff, at the post and each of up to two
// ancestors; a missing ancestor hides the post for everyone.
export function canViewDetailRow(row: Row | null, viewer: Viewer): boolean {
  if (!row) return false;
  const isStaff = staffViewer(viewer);
  const checksBlocks = !isStaff && Boolean(viewer && viewer.id);
  const levelOk = (visibility: unknown, banned: unknown, pair: unknown) =>
    (visibility === "public" || isStaff) && (isStaff || !isTrue(banned)) && !(checksBlocks && isTrue(pair));
  if (!levelOk(row.visibility, row.vis_banned0, row.vis_pair0)) return false;
  if (isNil(row.parent_id)) return true;
  if (isNil(row.vis_a1_id) || !levelOk(row.vis_a1_visibility, row.vis_banned1, row.vis_pair1)) return false;
  if (isNil(row.vis_a1_parent)) return true;
  return !isNil(row.vis_a2_id) && levelOk(row.vis_a2_visibility, row.vis_banned2, row.vis_pair2);
}

// The viewer's flags, as viewerFlags read them: subscribed (roots, members),
// bookmarked (members; absent for guests), muted (roots, members).
export function detailFlags(row: Row, viewer: Viewer) {
  const viewerId = viewer ? viewer.id : null;
  const isRoot = !row.parent_id;
  return {
    subscribed: Boolean(viewerId) && isRoot && isTrue(row.viewer_subscribed),
    viewerBookmarked: viewerId !== null && viewerId !== undefined ? isTrue(row.viewer_bookmarked) : undefined,
    viewerMuted: viewerId !== null && viewerId !== undefined && isRoot ? isTrue(row.viewer_muted) : undefined,
  };
}

// attachSubReplyCounts' count, as a column of the replies query.
function subReplyCountSql(showAll: boolean, viewer: Viewer): string {
  if (showAll) return "(SELECT COUNT(*) FROM posts c WHERE c.parent_id = p.id) AS sub_reply_count";
  return "(SELECT COUNT(*) FROM posts c WHERE c.parent_id = p.id AND ((c.visibility = 'public' AND NOT " +
    ACTIVE_BAN_SQL("c.author_id") + ") OR c.author_id = ?)" + viewerBlockFilterSql(viewer, "c.author_id") +
    ") AS sub_reply_count";
}

async function attachmentsFor(db: ForumDb, ids: readonly number[], viewer: Viewer) {
  const merged = new Map<unknown, Record<string, unknown>[]>();
  for (let start = 0; start < ids.length; start += D1_MAX_BINDS) {
    const part = await attachmentRowsForView(db, ids.slice(start, start + D1_MAX_BINDS), viewer);
    for (const [id, rows] of part) merged.set(id, rows);
  }
  return merged;
}

// listReplies (first page, newest 100 shown oldest first) + its attachments
// lookup with the detail post folded in + attachSubReplyCounts, in one
// replies statement. Nuke rule (v3.0.1) as in listReplies: the author bypass
// binds -1 for every viewer.
export async function detailReplies(env: Env, row: Row, viewer: Viewer, showAll: boolean, detailDepth: number) {
  const viewerId = viewer ? viewer.id : null;
  const postId = Number(row.id);
  const blockFilter = showAll ? "" : viewerBlockFilterSql(viewer, "p.author_id");
  const blockBinds = blockFilter ? [viewerId, viewerId] : [];
  const visibilityFilter = showAll ? "" : "AND ((p.visibility = 'public' AND NOT " + ACTIVE_BAN_SQL("p.author_id") + ") OR p.author_id = ?) ";
  const sql = SELECT_PREFIX + subReplyCountSql(showAll, viewer) + ", " +
    POST_COLUMNS.replace(PARENT_BODY_SQL, "? AS parent_body") +
    "WHERE p.parent_id = ? " + visibilityFilter + blockFilter + "ORDER BY p.id DESC LIMIT 101";
  const values: unknown[] = [
    ...(showAll ? [] : [-1, ...blockBinds]),
    row.body ?? null, viewerId || -1, postId,
    ...(showAll ? [] : [-1]), ...blockBinds,
  ];
  const db = forumDb(env);
  const rows = ((await db.prepare(sql).bind(...values).all()).results || []) as Row[];
  const hasMore = rows.length > 100;
  const shown = rows.slice(0, 100);
  const nextBefore = hasMore && shown.length ? Number(shown[shown.length - 1]?.id) : null;
  const subCounts = new Map(shown.map((reply) => [Number(reply.id), Number(reply.sub_reply_count || 0)]));
  const replies = shown.map((reply) => publicPost(reply, detailDepth + 1)).reverse();
  const attachments = await attachmentsFor(db, [...new Set([...replies.map((reply) => reply.id), postId])], viewer);
  return {
    replies: replies.map((reply) => ({
      ...reply,
      attachments: attachments.get(reply.id) || [],
      subReplyCount: subCounts.get(reply.id) ?? 0,
    })),
    nextBefore,
    attachments,
  };
}

// pollPayload in one statement: the poll, its deadline, the viewer's own
// vote and every option's count (banned voters never count).
const POLL_DETAIL_SQL = "SELECT p.question, p.closed_at, " +
  "(SELECT d.closes_at FROM poll_deadlines d WHERE d.post_id = p.post_id LIMIT 1) AS closes_at, " +
  "(SELECT v.option_id FROM poll_votes v WHERE v.poll_id = p.id AND v.user_id = ?) AS viewer_option, " +
  "o.id AS option_id, o.label, " +
  "(SELECT COUNT(*) FROM poll_votes v WHERE v.option_id = o.id AND NOT " + ACTIVE_BAN_SQL("v.user_id") + ") AS vote_count " +
  "FROM polls p LEFT JOIN poll_options o ON o.poll_id = p.id WHERE p.post_id = ? ORDER BY o.position ASC";

export async function detailPoll(env: Env, postId: number, viewerId: unknown, canManage: boolean) {
  const { results = [] } = await forumDb(env).prepare(POLL_DETAIL_SQL)
    .bind(isNil(viewerId) ? null : viewerId, postId).all<Record<string, unknown>>();
  const first = results[0];
  if (!first) return null;
  const options = results.filter((row) => !isNil(row.option_id)).map((row) => ({
    id: Number(row.option_id),
    label: row.label,
    count: Number(row.vote_count || 0),
  }));
  const closesAt = isNil(first.closes_at) ? null : Number(first.closes_at);
  return {
    question: first.question,
    options,
    totalVotes: options.reduce((sum, option) => sum + option.count, 0),
    viewerOption: isNil(viewerId) || isNil(first.viewer_option) ? null : Number(first.viewer_option),
    closed: !isNil(first.closed_at) || deadlinePassed(closesAt, nowSeconds()),
    closesAt: closesAt === null ? null : new Date(closesAt * 1000).toISOString(),
    canManage: Boolean(canManage),
  };
}
