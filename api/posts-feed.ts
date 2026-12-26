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

// v4.0 plan 2, Task 3: the read side of the posts surface — feed queries,
// detail reads, reply pagination, and the row decorators every reader stacks.
// Moved verbatim from api/posts.ts (see the plan's move list); the write
// routes and the composer stay in posts.mjs.
//
// Module seam (the only one with replies.mjs, Task 4): replies.mjs consumes
// { withReplyMetadata, attachSubReplyCounts, listReplies, banFilterSql }
// — listReplies lives HERE (not replies.mjs as the plan first sketched: its
// body is pure read decoration — POST_SELECT/banFilter/publicPost/
// attachmentRowsForView — and hosting it in the reply-write module would
// need a second, reversed seam; resolved at implementation, recorded in the
// plan-2 ledger). This keeps the posts-feed → replies edge one-directional.
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { attachPostNotices } from "./post-notices.ts";
import { edgeCachedJson, guestQueryKey } from "./core/edge-cache.ts";
import { isFirstScreenRead } from "./core/first-screen-read.ts";
import { attachmentRowsForView } from "./attachments.ts";
import { bookmarkFlagForViewer, withBookmarkFlags } from "./bookmarks.ts";
import { subscriberFlagForViewer, withSubscriptionFlags } from "./subscriptions.ts";
import { threadMuteFlagForViewer } from "./thread-mutes.ts";
import { pollPayload } from "./polls.ts";
import {
  SUGGESTION_SCORE_SQL,
  SUGGESTIONS_BOARD,
  boardField,
} from "./boards.ts";
import {
  encodeActivityCursor,
  encodeScoreCursor,
  parseActivityCursor,
  parseScoreCursor,
  type ActivityCursor,
  type ScoreCursor,
} from "./core/db.ts";
import { readSession } from "./core/auth.ts";
import { HttpError, json } from "./core/http.ts";
import { POST_SELECT, postById, publicPost, VIEW_INCREMENT_SQL } from "./core/shapers.ts";
import { viewerBlockFilterSql } from "./core/blocks.ts";
import { canViewPost } from "./core/visibility.ts";
import { FEED_PAGE_SIZE } from "../constants.ts";
import { maskedExcerpt } from "./core/spoilers.ts";
import { unlistedFilterSql } from "./core/unlisted.ts";
import { effectivePinnedSql, withEffectivePin } from "./core/pin-options.ts";
import { scheduleAutoUnpin } from "./pin-options.ts";

export { POST_SELECT };

type Viewer = { readonly id?: unknown; readonly role?: unknown } | null | undefined;
type Row = Readonly<Record<string, unknown>>;
type FeedOptions = {
  readonly before?: ActivityCursor | ScoreCursor | number | null;
  readonly board?: string | null;
  readonly byActivity?: boolean;
  readonly unanswered?: boolean;
  readonly authorId?: number;
  readonly searchTerm?: string;
  readonly sinceSeconds?: number | null;
  readonly sortNew?: boolean;
};

// Attachments metadata rides one batched lookup per page: every serialized
// post gains an `attachments` array (possibly empty, never null/absent) whose
// viewer filtering (author/mod-only pending visibility) lives in
// attachmentRowsForView. This helper never widens a page's visibility SQL —
// it decorates rows only after the cursor/visibility SELECTs come back.
export async function withAttachments<T extends { readonly id?: unknown }>(db: ForumDb, viewer: Viewer, posts: T[]) {
  if (!posts.length) return posts;
  const map = await attachmentRowsForView(db, posts.map((post) => post.id), viewer);
  return posts.map((post) => ({ ...post, attachments: map.get(post.id) || [] }));
}

// Feed thread presentation (v2.3): every serialized root post gains
// `replyCount` (ALL comments in the thread — level-1 replies plus sub-replies)
// and `latestReplies` (up to 3 most recent level-1 replies). Reply data rides
// TWO batched read-only queries per page, exactly like the attachments
// metadata: the feed's cursor/visibility SELECTs never change, and these
// helpers decorate rows only after they return.
export const REPLY_SNIPPET_MAX = 80;

export function replySnippet(body: unknown): string {
  // Wave 17: masked BEFORE the cut, so a spoiler split by it never shows.
  return maskedExcerpt(typeof body === "string" ? body : "", REPLY_SNIPPET_MAX);
}

// One query for every root on the page. Level-1 replies join their root
// directly (r.parent_id = root); sub-replies join through their level-1 parent
// (l1.parent_id = root). Viewer visibility mirrors listReplies +
// attachSubReplyCounts' member clause ((public AND not banned), or the
// viewer's own reply), and
// the level-2 rows additionally require a viewable level-1 parent — the
// remaining canViewPost ancestor (the root) is guaranteed public by the feed's
// own WHERE. Admin viewers (showAll) drop the member clauses, like everywhere
// else counts run. Block pairs (v4.4) hide the pair's rows from the counts the
// same way banFilterSql hides banned ones.
//
// Wave 29 (perf): the pre-v4.34 form filtered `l1.parent_id IS NULL OR
// l1.parent_id IN (ids)`, so its level-1 arm joined EVERY level-1 reply in
// the table and grouped them all (6.2-7.8 ms at 20k posts). The two arms now
// run separately, each scoped to the page's ids through the parent_id
// indexes, and UNION ALL back together. The split is on l1.parent_id IS NULL,
// so the arms are disjoint and the counts for the page's ids are identical
// (tests/wave29-feed-rollup.test.ts diffs old vs new over a seeded volume).
// Bind order: see replyCountsBinds.
export function replyCountsSql(ids: readonly unknown[], showAll: boolean, viewer: Viewer = null): string {
  const placeholders = ids.map(() => "?").join(", ");
  const replyClause = showAll ? "" :
    " AND ((r.visibility = 'public' AND " + banFilterSql("r") + ") OR r.author_id = ?)";
  const parentClause = showAll ? "" :
    " AND ((l1.visibility = 'public' AND " + banFilterSql("l1") + ") OR l1.author_id = ?)";
  const blockClause = showAll ? "" :
    viewerBlockFilterSql(viewer, "r.author_id") + viewerBlockFilterSql(viewer, "l1.author_id");
  const levelOne = "SELECT r.parent_id AS thread_root " +
    "FROM posts r JOIN posts l1 ON l1.id = r.parent_id " +
    "WHERE r.parent_id IN (" + placeholders + ") AND l1.parent_id IS NULL" +
    replyClause + blockClause;
  const levelTwo = "SELECT l1.parent_id AS thread_root " +
    "FROM posts l1 JOIN posts r ON r.parent_id = l1.id " +
    "WHERE l1.parent_id IN (" + placeholders + ")" +
    replyClause + parentClause + blockClause;
  return "SELECT thread_root, COUNT(*) AS reply_count FROM (" +
    levelOne + " UNION ALL " + levelTwo + ") GROUP BY thread_root";
}

// Binds for replyCountsSql, in SQL text order per arm: the ids, the member
// bypass slot(s), then the block pair binds (r, then l1). The bypass binds -1
// (nuke rule, see withReplyMetadata); blockBinds is [] or [viewerId, viewerId].
export function replyCountsBinds(ids: readonly unknown[], showAll: boolean, blockBinds: readonly unknown[]): unknown[] {
  if (showAll) return [...ids, ...ids];
  return [
    ...ids, -1, ...blockBinds, ...blockBinds,
    ...ids, -1, -1, ...blockBinds, ...blockBinds,
  ];
}

// Per root, at most the 3 most recent level-1 replies, ranked in SQL. Each row
// also carries its sub-reply count with the same visibility semantics the
// replies page exposes — INCLUDING the block pair filter (v4.4), matching
// attachSubReplyCounts on the detail page. Bind order follows SQL text order
// for members: sub-count viewer id, sub-count block binds, then the root ids,
// then the level-1 viewer id, then the level-1 block pair binds last.
export function latestRepliesSql(ids: readonly unknown[], showAll: boolean, viewer: Viewer = null): string {
  const placeholders = ids.map(() => "?").join(", ");
  const subBlockClause = showAll ? "" : viewerBlockFilterSql(viewer, "c.author_id");
  const subCountSelect = "(SELECT COUNT(*) FROM posts c WHERE c.parent_id = r.id" +
    (showAll
      ? ") AS sub_reply_count"
      : " AND ((c.visibility = 'public' AND " + banFilterSql("c") + ") OR c.author_id = ?)" +
        subBlockClause + ") AS sub_reply_count");
  const blockClause = showAll ? "" : viewerBlockFilterSql(viewer, "r.author_id");
  const memberClause = showAll
    ? ""
    : " AND ((r.visibility = 'public' AND " + banFilterSql("r") + ") OR r.author_id = ?)" + blockClause;
  return "SELECT * FROM (" +
    "SELECT r.id, r.parent_id AS thread_root, r.body, r.created_at, r.author_id, " +
    "u.username AS author_username, u.avatar_mime AS author_avatar_mime, " +
    "u.avatar_version AS author_avatar_version, " + subCountSelect + ", " +
    "ROW_NUMBER() OVER (PARTITION BY r.parent_id ORDER BY r.created_at DESC, r.id DESC) AS rn " +
    "FROM posts r JOIN users u ON u.id = r.author_id " +
    "WHERE r.parent_id IN (" + placeholders + ")" + memberClause +
    ") WHERE rn <= 3 ORDER BY thread_root ASC, rn ASC";
}

// One root's newest 3 visible level-1 replies (free-plan cost work,
// 2026-12-26). latestRepliesSql ranks EVERY level-1 reply of the page's
// roots with a window function before keeping 3 each; this walks
// idx_posts_parent_created newest-first per root and stops at 3 visible
// rows. Same filter (latestRepliesSql's member clause), same order (created_at
// DESC, id DESC), same sub-reply count. The page's roots go out as one D1
// batch (one subrequest); bind order per statement follows latestRepliesSql.
export function latestRepliesForRootSql(showAll: boolean, viewer: Viewer = null): string {
  const subBlockClause = showAll ? "" : viewerBlockFilterSql(viewer, "c.author_id");
  const subCountSelect = "(SELECT COUNT(*) FROM posts c WHERE c.parent_id = r.id" +
    (showAll
      ? ") AS sub_reply_count"
      : " AND ((c.visibility = 'public' AND " + banFilterSql("c") + ") OR c.author_id = ?)" +
        subBlockClause + ") AS sub_reply_count");
  const blockClause = showAll ? "" : viewerBlockFilterSql(viewer, "r.author_id");
  const memberClause = showAll
    ? ""
    : " AND ((r.visibility = 'public' AND " + banFilterSql("r") + ") OR r.author_id = ?)" + blockClause;
  return "SELECT r.id, r.parent_id AS thread_root, r.body, r.created_at, r.author_id, " +
    "u.username AS author_username, u.avatar_mime AS author_avatar_mime, " +
    "u.avatar_version AS author_avatar_version, " + subCountSelect + " " +
    "FROM posts r JOIN users u ON u.id = r.author_id " +
    "WHERE r.parent_id = ?" + memberClause +
    " ORDER BY r.created_at DESC, r.id DESC LIMIT 3";
}

// Feed-card reply counts from the stored tallies (migration 0151), with
// replyCountsSql's exact rule (free-plan cost work, 2026-12-26). The rule:
// a level-1 reply counts when public and its author is neither actively
// banned nor in a block pair with the viewer (and the root's author is not
// in a block pair either); a level-2 reply counts when it and its level-1
// parent are both public and neither author is banned or in a block pair.
// The tally rows are keyed by those authors, so: count = stored total minus
// the rows of excluded authors (banned or block pair), and only those rows
// are read. Staff get no block bypass here beyond what viewerBlockFilterSql
// gives (none for counts' bans; staff skip blocks, as everywhere).
// replyCountsSql stays as the reference the tests compare against.
export const ACTIVE_BAN_IDS_SQL = "SELECT b.user_id AS id FROM bans b WHERE b.revoked_at IS NULL " +
  "AND (b.expires_at IS NULL OR b.expires_at > CAST(strftime('%s','now') AS INTEGER))";
const BLOCK_PAIR_IDS_SQL = "SELECT blocked_id AS id FROM blocks WHERE blocker_id = ? " +
  "UNION SELECT blocker_id AS id FROM blocks WHERE blocked_id = ?";

const intList = (values: Iterable<number>): string => {
  const out: string[] = [];
  for (const value of values) {
    if (!Number.isSafeInteger(value)) throw new Error("expected an integer id, got " + String(value));
    out.push(String(value));
  }
  return out.join(", ");
};

export async function tallyReplyCounts(
  db: ForumDb, viewer: Viewer, ids: readonly number[], rootAuthors: ReadonlyMap<number, number>,
): Promise<Map<number, number>> {
  const counts = new Map<number, number>();
  if (!ids.length) return counts;
  const blocksApply = Boolean(viewerBlockFilterSql(viewer, "x"));
  const viewerId = viewer ? Number(viewer.id) : null;
  const statements = [
    db.prepare("SELECT root_id, lvl, n FROM thread_reply_totals WHERE root_id IN (" + intList(ids) + ")"),
    db.prepare(ACTIVE_BAN_IDS_SQL),
    ...(blocksApply ? [db.prepare(BLOCK_PAIR_IDS_SQL).bind(viewerId, viewerId)] : []),
  ];
  const [totals, bans, pairs] = await db.batch(statements);
  const blockPairs = new Set(((pairs?.results || []) as Row[]).map((row) => Number(row.id)));
  const excluded = new Set([...((bans?.results || []) as Row[]).map((row) => Number(row.id)), ...blockPairs]);
  const byRoot = new Map<number, { 1: number; 2: number }>();
  const slot = (root: number) => {
    let entry = byRoot.get(root);
    if (!entry) { entry = { 1: 0, 2: 0 }; byRoot.set(root, entry); }
    return entry;
  };
  for (const row of (totals?.results || []) as Row[]) slot(Number(row.root_id))[Number(row.lvl) === 1 ? 1 : 2] += Number(row.n || 0);
  if (excluded.size) {
    const roots = intList(ids);
    const authors = intList(excluded);
    // Two ways to find the excluded authors' rows, picked by cost. Probing
    // the (root_id, a_id) / (root_id, b_id) indexes costs about one read per
    // root x author x index; walking each root's tally through the primary
    // key costs about one read per tally row, which the totals bound from
    // above. INDEXED BY is needed for the probe: without ANALYZE stats
    // SQLite picks the primary-key walk. In the probe form the second branch
    // skips rows the first already counted, so UNION ALL never double-counts.
    let tallyRows = 0;
    for (const entry of byRoot.values()) tallyRows += entry[1] + entry[2];
    const probeReads = 2 * ids.length * excluded.size;
    const sql = probeReads < tallyRows
      ? "SELECT root_id, lvl, SUM(n) AS n FROM (" +
        "SELECT root_id, lvl, n FROM thread_reply_tally INDEXED BY idx_thread_reply_tally_a " +
        "WHERE root_id IN (" + roots + ") AND a_id IN (" + authors + ") " +
        "UNION ALL SELECT root_id, lvl, n FROM thread_reply_tally INDEXED BY idx_thread_reply_tally_b " +
        "WHERE root_id IN (" + roots + ") AND b_id IN (" + authors + ") AND a_id NOT IN (" + authors + ")" +
        ") GROUP BY root_id, lvl"
      : "SELECT root_id, lvl, SUM(n) AS n FROM thread_reply_tally WHERE root_id IN (" + roots + ") " +
        "AND (a_id IN (" + authors + ") OR b_id IN (" + authors + ")) GROUP BY root_id, lvl";
    const result = await db.prepare(sql).all();
    for (const row of (result.results || []) as Row[]) slot(Number(row.root_id))[Number(row.lvl) === 1 ? 1 : 2] -= Number(row.n || 0);
  }
  for (const [root, entry] of byRoot) {
    const author = rootAuthors.get(root);
    const levelOne = author !== undefined && blockPairs.has(author) ? 0 : entry[1];
    counts.set(root, levelOne + entry[2]);
  }
  return counts;
}

export async function withReplyMetadata<T extends { readonly id?: unknown }>(db: ForumDb, viewer: Viewer, posts: T[]) {
  if (!posts.length) return posts;
  const ids = [...new Set(posts.map((post) => Number(post.id)))];
  // Nuke rule (v3.0.1): reply metadata never counts hidden/banned content —
  // not even for admins. The member clause's `OR author_id = ?` bypass slots
  // bind -1 (never a real author id), so the clause reduces to "public and
  // unbanned only".
  const showAll = false;
  const viewerId = viewer ? Number(viewer.id) : null;
  // Blocks (v4.4): the pair's rows drop out of the counts and preview
  // snippets too — mirroring the ban filter, not leaking through decoration.
  const blockBinds = viewerBlockFilterSql(viewer, "r.author_id")
    ? [viewerId, viewerId] : [];
  // Block binds appear TWICE per statement (sub-count's c.author_id filter,
  // then the level-1 r.author_id filter), first set right after the
  // sub-count's viewer bind per SQL text order.
  const latestSql = latestRepliesForRootSql(showAll, viewer);
  const latestStatements = ids.map((id) => db.prepare(latestSql)
    .bind(...(showAll ? [id] : [-1, ...blockBinds, id, -1, ...blockBinds])));
  const rootAuthors = new Map<number, number>();
  for (const post of posts) {
    const author = (post as { readonly author?: { readonly id?: unknown } }).author;
    if (author && author.id !== undefined) rootAuthors.set(Number(post.id), Number(author.id));
  }
  const [replyCounts, latestResults] = await Promise.all([
    tallyReplyCounts(db, viewer, ids, rootAuthors),
    db.batch(latestStatements),
  ]);
  const latestByRoot = new Map<number, unknown[]>();
  for (const result of latestResults) {
    for (const row of (result.results || []) as Row[]) {
      const threadRoot = Number(row.thread_root);
      const rows = latestByRoot.get(threadRoot) || [];
      rows.push({
        id: Number(row.id),
        authorUsername: row.author_username,
        // Same avatar-URL convention as publicPost's author fields.
        avatarUrl: row.author_avatar_mime
          ? "/api/avatars/" + row.author_id + "?v=" + row.author_avatar_version
          : null,
        snippet: replySnippet(row.body),
        createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
        subReplyCount: Number(row.sub_reply_count || 0),
      });
      latestByRoot.set(threadRoot, rows);
    }
  }
  return posts.map((post) => ({
    ...post,
    replyCount: replyCounts.get(Number(post.id)) || 0,
    latestReplies: latestByRoot.get(Number(post.id)) || [],
  }));
}

// Active-ban read filter (v2.4.1): an ACTIVE ban — never revoked, and either
// permanent or not yet expired — hides the author's content at read time. "Now"
// is computed in SQL (bind-free, CAST(strftime('%s','now') AS INTEGER)), so no
// read path's bind order changes and a lapse or revocation restores content
// without any write. Callers exempt the author via their existing `OR
// <alias>.author_id = ?` arms; visibility semantics mirror hidden posts.
export function banFilterSql(alias: string): string {
  const prefix = alias ? alias + "." : "";
  return "NOT EXISTS (SELECT 1 FROM bans b WHERE b.user_id = " + prefix + "author_id " +
    "AND b.revoked_at IS NULL AND (b.expires_at IS NULL OR b.expires_at > " +
    "CAST(strftime('%s','now') AS INTEGER)))";
}

// Unanswered filter (wave 33): a root with no reply the viewer could see.
// "Answered" uses the card's replyCount semantics (withReplyMetadata's nuke
// rule): a level-1 reply counts only when public, its author has no active
// ban, and it is not from a block pair with the viewer — so a thread whose
// only replies come from someone you blocked reads unanswered for you, and
// its card shows 0. Level 2 needs no arm: a sub-reply under an invisible
// level-1 parent is invisible too. Binds: the viewer block pair, or none.
export function unansweredSql(viewer: Viewer): string {
  return "AND NOT EXISTS (SELECT 1 FROM posts r WHERE r.parent_id = p.id " +
    "AND r.visibility = 'public' AND " + banFilterSql("r") +
    viewerBlockFilterSql(viewer, "r.author_id") + ") ";
}

// Two-phase feed reads (free-plan cost work, 2026-12-26). Every feed order
// here sorts on something no index covers once POST_SELECT's columns ride
// along (the effective pin, the suggestion score, created_at), so the one-
// query form made SQLite build the WHOLE post row — author, reaction counts,
// lock, slow mode, unlisted flag — for every public root before it could
// sort and keep 20: thousands of rows read per page, growing with every
// thread ever posted. Now phase 1 picks the page's ids with the SAME WHERE
// and ORDER BY but selecting only the id, and phase 2 builds full rows for
// those ids alone. Same filters, same order, same page; only the work moves.
async function loadPostsInOrder(env: Env, viewer: Viewer, select: string, ids: readonly number[]): Promise<Row[]> {
  if (!ids.length) return [];
  const sql = select + "WHERE p.id IN (" + ids.map(() => "?").join(", ") + ")";
  const result = await forumDb(env).prepare(sql).bind(viewer ? viewer.id || -1 : -1, ...ids).all();
  const byId = new Map<number, Row>();
  for (const row of (result.results || []) as Row[]) byId.set(Number(row.id), row);
  // A row can't vanish between the phases inside one request in practice;
  // if one did (deleted mid-request), it is simply left out.
  return ids.map((id) => byId.get(id)).filter((row): row is Row => row !== undefined);
}

async function pickIds(env: Env, sql: string, values: readonly unknown[]): Promise<number[]> {
  const result = await forumDb(env).prepare(sql).bind(...values).all();
  return ((result.results || []) as Row[]).map((row) => Number(row.id));
}

async function pickActivityRows(env: Env, sql: string, values: readonly unknown[]): Promise<Row[]> {
  const result = await forumDb(env).prepare(sql).bind(...values).all();
  return (result.results || []);
}

// ORDER BY last_activity_at DESC, id DESC, as SQLite does it: a NULL
// last_activity_at sorts below every number.
function sortByActivity(rows: readonly Row[]): number[] {
  const at = (row: Row) => (row.last_activity_at === null || row.last_activity_at === undefined ? null : Number(row.last_activity_at));
  return [...rows].sort((a, b) => {
    const x = at(a);
    const y = at(b);
    if (x !== y) {
      if (x === null) return 1;
      if (y === null) return -1;
      return y - x;
    }
    return Number(b.id) - Number(a.id);
  }).map((row) => Number(row.id));
}

export async function listRootPosts(env: Env, viewer: Viewer, options: FeedOptions = {}) {
  const viewerId = viewer ? viewer.id : null;
  // Pin options (A4): the activity feed sorts, pages and shows the
  // effective pin (lapsed, board-only on home, or unpinned for this viewer
  // reads as unpinned); with the module off it is plain p.pinned_at.
  const pinned = effectivePinnedSql(viewer, !options.board);
  const select = options.byActivity ? withEffectivePin(POST_SELECT, pinned) : POST_SELECT;
  // Phase 1 selects ids only, so POST_SELECT's leading viewer bind is not in
  // `values`; loadPostsInOrder binds it for phase 2.
  let sql = "SELECT p.id FROM posts p WHERE p.parent_id IS NULL AND p.visibility = 'public' AND " +
    banFilterSql("p") + unlistedFilterSql("p.id", viewer) + " ";
  const values: unknown[] = [];
  // Blocks (v4.4): both directions drop from every list — the pairs hide
  // from each other's feeds.
  const rootBlockClause = viewerBlockFilterSql(viewer, "p.author_id");
  if (rootBlockClause) {
    sql += rootBlockClause;
    values.push(viewerId, viewerId);
  }
  if (options.unanswered) {
    sql += unansweredSql(viewer);
    if (viewerBlockFilterSql(viewer, "r.author_id")) values.push(viewerId, viewerId);
  }
  if (options.byActivity) {
    // Feed order: effectively pinned roots first, then most recently bumped
    // conversation first, id as the tiebreaker. Pagination walks the
    // composite key (pinned rank, last_activity_at, id) so a shared
    // timestamp cannot skip or duplicate rows.
    //
    // The pinned rank is split into two queries instead of being sorted on:
    // section A holds the effectively pinned roots (few; found through
    // idx_posts_pinned), section B every other root, walked newest-bump-first
    // down idx_posts_activity until the page is full. A then B is exactly
    // ORDER BY (pinned IS NULL) ASC, last_activity_at DESC, id DESC.
    const cursor = options.before as ActivityCursor | null | undefined;
    const keyset = "AND (p.last_activity_at < ? OR (p.last_activity_at = ? AND p.id < ?)) ";
    const keysetValues = cursor ? [cursor.seconds, cursor.seconds, cursor.id] : [];
    // Categories (v3.1): a board param scopes the activity feed to that
    // category's roots. No board param is the Recent activity homepage.
    const boardSql = options.board ? "AND p.board = ? " : "";
    const boardValues = options.board ? [options.board] : [];
    const order = "ORDER BY p.last_activity_at DESC, p.id DESC LIMIT ";
    // Legacy 2-part cursor (rank undefined, from an already-open tab): the
    // keyset applies to both sections. Rank 0: the keyset applies to the
    // pinned section and every unpinned row follows. Rank 1: past the pins.
    const legacy = Boolean(cursor) && cursor?.rank === undefined;
    const wantPinned = !cursor || legacy || cursor.rank === 0;
    const pinnedKeyset = cursor && (legacy || cursor.rank === 0);
    const unpinnedKeyset = cursor && (legacy || cursor.rank === 1);
    // The pinned section has no ORDER BY in SQL on purpose: with one, the
    // planner walks the activity index testing every root for a pin; without
    // one it reads only pinned roots through idx_posts_root_pinned. The few
    // rows are then put in the exact SQL order here (NULLs last under DESC).
    const pinnedIds = wantPinned
      ? sortByActivity((await pickActivityRows(env,
        sql.replace("SELECT p.id FROM", "SELECT p.id, p.last_activity_at, p.board FROM") +
          "AND p.pinned_at IS NOT NULL AND " + pinned + " IS NOT NULL " +
          (pinnedKeyset ? keyset : ""),
        [...values, ...(pinnedKeyset ? keysetValues : [])]))
        // The board test runs here, not in SQL, for the same planner reason.
        .filter((row) => !options.board || row.board === options.board)).slice(0, FEED_PAGE_SIZE + 1)
      : [];
    const room = FEED_PAGE_SIZE + 1 - pinnedIds.length;
    const unpinnedIds = room > 0
      ? await pickIds(env,
        sql + "AND " + pinned + " IS NULL " + (unpinnedKeyset ? keyset : "") + boardSql + order + room,
        [...values, ...(unpinnedKeyset ? keysetValues : []), ...boardValues])
      : [];
    const rows = await loadPostsInOrder(env, viewer, select, [...pinnedIds, ...unpinnedIds]);
    const hasMore = rows.length > FEED_PAGE_SIZE;
    const shown = rows.slice(0, FEED_PAGE_SIZE);
    const last = shown.length ? shown[shown.length - 1] : null;
    return {
      // Root queries only (parent_id IS NULL): every shown row is a level-0 root.
      posts: await withSubscriptionFlags(forumDb(env), viewer, await withBookmarkFlags(forumDb(env), viewer, await withReplyMetadata(forumDb(env), viewer,
        await withAttachments(forumDb(env), viewer, shown.map((row) => publicPost(row, 0)))))),
      nextBefore: hasMore && last
        ? encodeActivityCursor(last)
        : null,
    };
  }
  if (options.board === SUGGESTIONS_BOARD) {
    // Suggestions feed (v2.4.1): most-upvoted first. The sort key is the net
    // reaction score; the id is the tiebreak, and the pagination cursor walks
    // the composite (score, id) keyset in the established activity-feed style
    // (both keys DESC, `score_id` cursor), so a shared score can neither skip
    // nor repeat a row. Score instability while paginating is accepted on
    // owner instruction. Zero-reaction threads stay visible: they all tie at
    // score 0 and order newest-first, exactly like the general feed's tiebreak.
    const cursor = options.before as ScoreCursor | null | undefined;
    if (cursor) {
      sql += "AND (" + SUGGESTION_SCORE_SQL + " < ? OR (" + SUGGESTION_SCORE_SQL +
        " = ? AND p.id < ?)) ";
      values.push(cursor.score, cursor.score, cursor.id);
    }
    sql += "AND p.board = 'suggestions' ORDER BY " + SUGGESTION_SCORE_SQL +
      " DESC, p.id DESC LIMIT " + (FEED_PAGE_SIZE + 1);
    const rows = await loadPostsInOrder(env, viewer, select, await pickIds(env, sql, values));
    const hasMore = rows.length > FEED_PAGE_SIZE;
    const shown = rows.slice(0, FEED_PAGE_SIZE);
    const last = shown.length ? shown[shown.length - 1] : null;
    return {
      // The suggestions feed rides the same decorator path as the activity
      // feed (root queries only, publicPost level 0), so replyCount,
      // latestReplies, attachments, and publicLevel annotate every card
      // unchanged — the board filter never touches the decoration SQL.
      posts: await withSubscriptionFlags(forumDb(env), viewer, await withBookmarkFlags(forumDb(env), viewer, await withReplyMetadata(forumDb(env), viewer,
        await withAttachments(forumDb(env), viewer, shown.map((row) => publicPost(row, 0)))))),
      // The cursor's score half comes from the row's own like/dislike counts —
      // the identical tally the ORDER BY expression computes, so the emitted
      // cursor always sorts exactly where the row was shown.
      nextBefore: hasMore && last
        ? encodeScoreCursor(last)
        : null,
    };
  }
  if (options.before !== null && options.before !== undefined) {
    sql += "AND p.id < ? ";
    values.push(options.before);
  }
  if (options.authorId) {
    sql += "AND p.author_id = ? ";
    values.push(options.authorId);
  }
  // Newest sort (wave 33): the same id-keyset walk, scoped to a board when
  // the category page asks — pins and bumps play no part in this order.
  if (options.board) {
    sql += "AND p.board = ? ";
    values.push(options.board);
  }
  if (options.searchTerm) {
    sql += "AND instr(lower(p.body), ?) > 0 ";
    values.push(options.searchTerm);
  }
  // Search filters (wave 5.36): a bound created_at cutoff, and the Newest
  // sort (created_at, id as the tiebreak). Both absent = the classic order.
  if (options.sinceSeconds !== null && options.sinceSeconds !== undefined) {
    sql += "AND p.created_at >= ? ";
    values.push(options.sinceSeconds);
  }
  sql += "ORDER BY " + (options.sortNew ? "p.created_at DESC, " : "") + "p.id DESC LIMIT " + (FEED_PAGE_SIZE + 1);
  const rows = await loadPostsInOrder(env, viewer, select, await pickIds(env, sql, values));
  const hasMore = rows.length > FEED_PAGE_SIZE;
  const shown = rows.slice(0, FEED_PAGE_SIZE).map((row) => publicPost(row, 0));
  const posts = await withSubscriptionFlags(forumDb(env), viewer, await withBookmarkFlags(forumDb(env), viewer, await withReplyMetadata(forumDb(env), viewer,
    await withAttachments(forumDb(env), viewer, shown))));
  return { posts, nextBefore: hasMore && shown.length ? shown[shown.length - 1]?.id : null };
}

export async function listReplies(env: Env, postId: unknown, viewer: { readonly id?: unknown; readonly role?: unknown } | null | undefined, showAll = false, before: number | null = null,
  childPublicLevel?: unknown, extraAttachmentIds: unknown = null) {
  const viewerId = viewer ? viewer.id : null;
  const visibilityFilter = showAll
    ? ""
    : "AND ((p.visibility = 'public' AND " + banFilterSql("p") + ") OR p.author_id = ?) ";
  const blockFilter = showAll ? "" : viewerBlockFilterSql(viewer, "p.author_id");
  const cursorFilter = before === null ? "" : "AND p.id < ? ";
  const sql = POST_SELECT + "WHERE p.parent_id = ? " + cursorFilter +
    visibilityFilter + blockFilter + "ORDER BY p.id DESC LIMIT 101";
  const values: unknown[] = [viewerId || -1, postId];
  if (before !== null) values.push(before);
  // Nuke rule (v3.0.1): the author bypass binds -1 (never a real author id),
  // so the member clause reduces to "public and unbanned" for every viewer.
  if (!showAll) values.push(-1);
  if (blockFilter) values.push(viewerId, viewerId);
  const result = await forumDb(env).prepare(sql).bind(...values).all();
  const rows = result.results || [];
  const hasMore = rows.length > 100;
  const shown = rows.slice(0, 100);
  const nextBefore = hasMore && shown.length ? Number(shown[shown.length - 1]?.id) : null;
  // Children of a known-depth target are target depth + 1 (root children are
  // level-1 replies, level-1 children are level-2 replies). When the caller
  // does not pass a level the field is omitted, keeping clients conservative.
  const replies = shown.map((row) => publicPost(row, childPublicLevel)).reverse();
  // ONE attachments lookup covers the whole reply page; callers may fold extra
  // ids in (the detail read folds its parent post in), so a detail response
  // pays exactly one attachments query for the post and all of its replies.
  const attachmentIdSet = new Set(replies.map((reply) => reply.id));
  if (extraAttachmentIds !== null && extraAttachmentIds !== undefined) {
    for (const id of extraAttachmentIds as Iterable<unknown>) attachmentIdSet.add(Number(id));
  }
  const attachments = await attachmentRowsForView(
    forumDb(env),
    [...attachmentIdSet],
    viewer,
  );
  return {
    replies: replies.map((reply) => ({ ...reply, attachments: attachments.get(reply.id) || [] })),
    nextBefore,
    attachments,
  };
}

// The only query params the guest feed reads (mine=1 needs a session).
const GUEST_FEED_PARAMS = ["board", "before", "sort", "unanswered"] as const;

export async function handlePostFeedRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path === "/api/posts" && method === "GET") {
    const session = await readSession(request, env);
    // Board param (categories v3.1): absent = the Recent activity homepage
    // (every category mixed, 10 at a time); a whitelisted slug scopes the
    // feed to that category. Unknown values hit boardField's whitelist 400
    // before any database work; suggestions keeps its score-sorted branch.
    const boardRaw = url.searchParams.get("board");
    const board = boardRaw !== null && boardRaw !== "" ? boardField(boardRaw) : null;
    const isSuggestions = board === SUGGESTIONS_BOARD;
    const beforeRaw = url.searchParams.get("before");
    // My posts (v2.5): decided BEFORE cursor parsing — the authorId branch
    // paginates a bare id (profile-route convention), not a composite cursor.
    const mineRaw = url.searchParams.get("mine");
    if (mineRaw !== null && !/^[01]$/.test(mineRaw)) {
      throw new HttpError(400, "the mine param must be 0 or 1.");
    }
    const mineOnly = mineRaw === "1";
    if (mineOnly && !(session && session.user)) {
      throw new HttpError(401, "sign in to see your posts.");
    }
    // Feed discovery (wave 33): `unanswered=0|1` filters any public feed;
    // `sort=new` orders by creation on a bare-id cursor. Suggestions has its
    // own board order and My posts its own shape, so those pairings 400.
    const discovery = readDiscoveryParams(url.searchParams, { mineOnly, isSuggestions });
    let before: ActivityCursor | ScoreCursor | number | null = null;
    if (mineOnly || discovery.sortNew) {
      if (beforeRaw !== null) {
        if (!/^[0-9]{1,15}$/.test(beforeRaw)) throw new HttpError(400, "that page link is broken. go back and try again.");
        before = Number(beforeRaw);
      }
    } else if (beforeRaw !== null) {
      if (isSuggestions) {
        before = parseScoreCursor(beforeRaw);
        if (!before) throw new HttpError(400, "that page link is broken. go back and try again.");
      } else {
        before = parseActivityCursor(beforeRaw);
        if (!before) throw new HttpError(400, "that page link is broken. go back and try again.");
      }
    }
    // My posts (v2.5): `mine=1` filters the feed to the SESSION's own roots —
    // identity comes from the session only, never a spoofable param. Guests
    // asking for a private view are refused before any database work.
    const viewer = session && session.user ? session.user : null;
    const buildFeed = () => listRootPosts(
      env, viewer,
      mineOnly
        ? { before, authorId: Number(session?.user?.id) }
        : {
          before,
          ...(board ? { board } : {}),
          // Suggestions take their own vote-score branch (wave 34 fix: the
          // activity flag used to win, so the score sort never ran and the
          // score cursor reached the activity keyset).
          ...(discovery.sortNew || isSuggestions ? {} : { byActivity: true }),
          ...(discovery.unanswered ? { unanswered: true } : {}),
        },
    );
    // Guests (and agents) share one cached page per query string for 60 s;
    // members always build their own (blocks, own private posts, admin view).
    const feed = viewer
      ? await buildFeed()
      : await edgeCachedJson(request, env, guestQueryKey("/api/posts", url.searchParams, GUEST_FEED_PARAMS), buildFeed);
    return json(feed);
  }
  return null;
}

// Validates the wave-33 discovery params; throws 400 before any database work.
function readDiscoveryParams(params: URLSearchParams, { mineOnly, isSuggestions }: { mineOnly: boolean; isSuggestions: boolean }) {
  const unansweredRaw = params.get("unanswered");
  if (unansweredRaw !== null && !/^[01]$/.test(unansweredRaw)) {
    throw new HttpError(400, "the unanswered param must be 0 or 1.");
  }
  const sortRaw = params.get("sort");
  if (sortRaw !== null && sortRaw !== "new") {
    throw new HttpError(400, "the sort param must be new.");
  }
  const unanswered = unansweredRaw === "1";
  const sortNew = sortRaw === "new";
  if (mineOnly && (unanswered || sortNew)) {
    throw new HttpError(400, "my posts has no sort or unanswered filter.");
  }
  if (isSuggestions && sortNew) {
    throw new HttpError(400, "the newest sort isn't available on Suggestions.");
  }
  return { unanswered, sortNew };
}

// Per-reply sub-reply counts go out as ONE D1 batch (one subrequest) — a
// per-reply query loop can exceed the Workers subrequest cap on busy roots.
// Viewer visibility mirrors listReplies: admins see every child, everyone else
// counts only public or their own. Results map back by statement order.
export async function attachSubReplyCounts<T extends { readonly id?: unknown }>(
  env: Env, replies: T[], { showAll, viewerId, viewer = null }: { showAll: boolean; viewerId: unknown; viewer?: { readonly id?: unknown; readonly role?: unknown } | null | undefined },
) {
  if (!replies.length) return replies;
  const blockFilter = showAll ? "" : viewerBlockFilterSql(viewer, "author_id");
  const countSql = "SELECT COUNT(*) AS sub_reply_count FROM posts WHERE parent_id = ?" +
    (showAll ? "" : " AND ((visibility = 'public' AND " + banFilterSql("") + ") OR author_id = ?)" + blockFilter);
  const countResults = await forumDb(env).batch(
    replies.map((reply) => forumDb(env).prepare(countSql)
      .bind(...(showAll
        ? [reply.id]
        : blockFilter ? [reply.id, -1, viewerId, viewerId] : [reply.id, -1]))),
  );
  return replies.map((reply, index) => {
    const result = countResults[index];
    const countRow = result && result.results
      ? (result.results[0] as Row | undefined)
      : null;
    return {
      ...reply,
      subReplyCount: countRow ? Number(countRow.sub_reply_count || 0) : 0,
    };
  });
}

// View counter (v2.4.3, raw impressions): every non-author detail read is one
// view. Best-effort and detached: handed to ctx.waitUntil when the worker gave
// one; a failure is logged, never thrown into the read.
function scheduleViewIncrement(env: Env, ctx: ExecutionContext | null | undefined, postId: number): void {
  const task = Promise.resolve()
    .then(() => forumDb(env).prepare(VIEW_INCREMENT_SQL).bind(postId).first())
    .catch((error) => console.error("Post view count increment failed (the read itself succeeded):", error));
  try {
    ctx?.waitUntil?.(task);
  } catch (error) {
    console.error("Post view count increment could not be scheduled:", error);
  }
}

// The detail's direct replies with their sub-reply counts. The detail post's
// id folds into the replies page's single attachments lookup, so the whole
// detail read pays one attachments query; the counts use the same batched
// pattern as the replies page (attachSubReplyCounts).
async function repliesWithCounts(env: Env, row: Row, viewer: Viewer, showAll: boolean, detailDepth: number) {
  const viewerId = viewer ? viewer.id : null;
  const replyPage = await listReplies(env, Number(row.id), viewer, showAll, null,
    detailDepth + 1, [Number(row.id)]);
  const replies = await attachSubReplyCounts(env, replyPage.replies, { showAll, viewerId, viewer });
  return { ...replyPage, replies };
}

// The viewer's per-thread flags, read concurrently. Thread subscriptions (C1):
// root-only dimension, replies read false without a query. Bookmarks (C4):
// members only (guests carry no field). Thread mutes (v5.46.0): a member's
// own state on a ROOT, one PK probe. Polls (C3): the poll rides the ROOT's
// detail read; results are always visible, the viewer's own option for members.
async function viewerFlags(env: Env, row: Row, viewer: Viewer) {
  const viewerId = viewer ? viewer.id : null;
  const postId = Number(row.id);
  const isRoot = !row.parent_id;
  const canManagePoll = Boolean(viewer && (viewer.id === Number(row.author_id) ||
    viewer.role === "owner" || viewer.role === "admin"));
  const [subscribed, viewerBookmarked, viewerMuted, poll] = await Promise.all([
    subscriberFlagForViewer(forumDb(env), viewerId, row),
    viewerId !== null ? bookmarkFlagForViewer(forumDb(env), viewerId, postId) : undefined,
    viewerId !== null && isRoot ? threadMuteFlagForViewer(forumDb(env), viewerId, postId) : undefined,
    isRoot ? pollPayload(forumDb(env), postId, viewerId, canManagePoll) : null,
  ]);
  return { subscribed, viewerBookmarked, viewerMuted, poll };
}

// Everything in a detail read after the post row itself, as plain JSON so a
// guest's copy can sit in the edge cache. `post` is only read (its id, author
// and date feed the notice check); the notice comes back as a field.
interface DetailTail {
  replies: unknown[];
  repliesNextBefore: number | null;
  attachments: unknown[];
  subscribed: unknown;
  viewerBookmarked?: unknown;
  viewerMuted?: unknown;
  poll?: unknown;
  notice?: unknown;
}

async function detailTail(
  env: Env, row: Row, viewer: Viewer, showAll: boolean, detailDepth: number,
  post: Readonly<Record<string, unknown>>,
): Promise<DetailTail> {
  // Perf: the replies page and the viewer flags are independent reads, so
  // they are issued together.
  const [replyPage, flags] = await Promise.all([
    repliesWithCounts(env, row, viewer, showAll, detailDepth),
    viewerFlags(env, row, viewer),
  ]);
  // Post notices (A9): the post and its replies, one bounded read. A copy of
  // the post takes the notice so the caller's object is left alone.
  const postCopy: Record<string, unknown> = { ...post };
  await attachPostNotices(env, viewer, [postCopy, ...(replyPage.replies || [])] as never[]);
  return {
    replies: replyPage.replies,
    repliesNextBefore: replyPage.nextBefore,
    attachments: replyPage.attachments.get(Number(row.id)) || [],
    subscribed: flags.subscribed,
    ...(flags.viewerBookmarked !== undefined ? { viewerBookmarked: flags.viewerBookmarked } : {}),
    ...(flags.viewerMuted !== undefined ? { viewerMuted: flags.viewerMuted } : {}),
    ...(flags.poll ? { poll: flags.poll } : {}),
    ...(postCopy.notice ? { notice: postCopy.notice } : {}),
  };
}

export async function handlePostDetailRoute(request: Request, env: Env, url: URL, path: string, method: string, ctx: ExecutionContext) {
  const postMatch = path.match(/^\/api\/posts\/([0-9]+)$/);
  if (postMatch && method === "GET") {
    const postId = Number(postMatch[1]);
    if (!Number.isSafeInteger(postId) || postId < 1) throw new HttpError(404, "couldn't find that post.");
    const session = await readSession(request, env);
    const viewer = session && session.user ? session.user : null;
    const viewerId = viewer ? viewer.id : null;
    const showAll = Boolean(viewer && viewer.role === "owner");
    const row = await postById(env, postId, viewerId);
    if (!row || !(await canViewPost(env, row, viewer))) throw new HttpError(404, "couldn't find that post.");
    // View counter (v2.4.3, raw impressions): every non-author detail read is
    // one view. RETURNING keeps the payload's count fresh; a failed/0-change
    // increment (post deleted mid-request) just keeps the stale read value.
    // Perf: the UPDATE runs on waitUntil, off the response path; the payload
    // counts this view itself (what RETURNING used to hand back).
    // The first screen's read for the HTML (api/first-screen.ts) counts no
    // view and unpins nothing: the client's own read right after does both.
    const isOwnView = viewer && viewer.id === Number(row.author_id);
    const firstScreen = isFirstScreenRead(request);
    if (!isOwnView && !firstScreen) {
      scheduleViewIncrement(env, ctx, postId);
      row.view_count = Number(row.view_count || 0) + 1;
    }
    if (!firstScreen) void scheduleAutoUnpin(env, ctx, request, row, viewer);
    // Depth annotation: this post is a root when parent_id is null, else a
    // level-1 reply; its direct replies are one level deeper.
    const detailDepth = row.parent_id ? 1 : 0;
    const post: Record<string, unknown> & ReturnType<typeof publicPost> = publicPost(row, detailDepth);
    // Guests share one cached tail per post (60 s, per colo): replies,
    // counts, poll and notices are the D1-heavy part. The post row, the
    // can-view check and the view counter above stay live on every request,
    // so a hidden or deleted root is gone for guests at once. Members never
    // touch the cache (their tail carries bookmark/mute flags).
    const tail = viewer
      ? await detailTail(env, row, viewer, showAll, detailDepth, post)
      : await edgeCachedJson(request, env, "/api/posts/" + postId + "/tail",
        () => detailTail(env, row, null, false, detailDepth, post));
    post.replies = tail.replies;
    post.repliesNextBefore = tail.repliesNextBefore;
    post.attachments = tail.attachments;
    post.subscribed = tail.subscribed;
    if (tail.viewerBookmarked !== undefined) post.viewerBookmarked = tail.viewerBookmarked;
    if (tail.viewerMuted !== undefined) post.viewerMuted = tail.viewerMuted;
    if (tail.poll) post.poll = tail.poll;
    if (tail.notice) post.notice = tail.notice;
    return json(post);
  }
  return null;
}
