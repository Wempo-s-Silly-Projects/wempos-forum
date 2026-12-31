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

// Posts the way lists show them: full rows for a page of ids, plus pictures,
// reply counts, the newest replies and the viewer's own marks.
//
// Replies here are only ever the ones anybody could read (public, author not
// banned, no block between them and the viewer), staff included: hidden posts
// are looked at in the admin panel, never in a list.
import { withAttachments } from "../attachments.js";
import { packedReplyCounts } from "../packed/lists.js";
import { withViewerMarks } from "../post-marks.js";
import { viewerBlockFilterSql } from "./blocks.js";
import { db, rows } from "./db.js";
import { POST_SELECT, publicPost } from "./shapers.js";
import { maskedExcerpt } from "./spoilers.js";
import { ACTIVE_BAN_SQL, banFilterSql } from "./visibility.js";

const SNIPPET_CHARS = 80;
const NEWEST_REPLIES = 3;

const IDS_SQL = "(SELECT value FROM json_each(?))";

/** The binds one viewerBlockFilterSql needs: the viewer twice, or nothing. */
export const blockBinds = (viewer) => (viewerBlockFilterSql(viewer, "x") ? [viewer.id, viewer.id] : []);

/** "Anybody could read this reply", over a posts alias. Takes blockBinds(viewer). */
export const openReplySql = (alias, viewer) =>
  `${alias}.visibility = 'public' AND ${banFilterSql(alias)}${viewerBlockFilterSql(viewer, `${alias}.author_id`)}`;

/**
 * Full rows for these ids, in this order. Lists pick their page's ids first
 * and only then come here: sorting whole post rows would build every post on
 * the forum to show twenty.
 */
export async function loadPosts(env, viewer, ids, select = POST_SELECT) {
  if (!ids.length) return [];
  const found = await rows(db(env).prepare(`${select}WHERE p.id IN ${IDS_SQL}`).bind(viewer?.id ?? -1, JSON.stringify(ids)));
  const byId = new Map(found.map((row) => [Number(row.id), row]));
  return ids.map((id) => byId.get(id)).filter(Boolean);
}

// ---- how many replies a card says it has --------------------------------------
//
// Triggers keep a tally per post and pair of authors (migration 0151), and a
// total per post. A card's count is the total minus the rows with an author
// the viewer shouldn't see replies from, so a busy post costs a read or two.

/** What hiddenAuthors asks, for a batch that asks more. hiddenAuthorsFrom reads the answers. */
export function hiddenAuthorStatements(env, viewer) {
  const blocks = blockBinds(viewer);
  return [
    db(env).prepare(`SELECT DISTINCT o.user_id AS id FROM bans o WHERE ${ACTIVE_BAN_SQL("o.user_id")}`),
    ...(blocks.length
      ? [db(env).prepare("SELECT blocked_id AS id FROM blocks WHERE blocker_id = ? UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?").bind(...blocks)]
      : []),
  ];
}

export function hiddenAuthorsFrom([banned, blocked = []]) {
  const blockedIds = new Set(blocked.map(({ id }) => Number(id)));
  return { blockedIds, all: [...new Set([...banned.map(({ id }) => Number(id)), ...blockedIds])] };
}

/** { blockedIds: Set, all: [ids] }: whose replies this viewer never sees in a list or under a post. */
export const hiddenAuthors = async (env, viewer) => hiddenAuthorsFrom(await Promise.all(hiddenAuthorStatements(env, viewer).map((statement) => rows(statement))));

const TALLY_SUM = "SELECT root_id, lvl, SUM(n) AS n FROM";
// Reads each post's whole tally. Binds the posts, then the authors twice.
const HIDDEN_BY_WALK_SQL = `${TALLY_SUM} thread_reply_tally WHERE root_id IN ${IDS_SQL} AND (a_id IN ${IDS_SQL} OR b_id IN ${IDS_SQL}) GROUP BY root_id, lvl`;
// Looks up each author on each post. INDEXED BY because SQLite would walk
// anyway without table statistics. The second half skips what the first found.
// Binds posts, authors, posts, authors, authors.
const HIDDEN_BY_LOOKUP_SQL = `${TALLY_SUM} (` +
  `SELECT root_id, lvl, n FROM thread_reply_tally INDEXED BY idx_thread_reply_tally_a WHERE root_id IN ${IDS_SQL} AND a_id IN ${IDS_SQL} ` +
  `UNION ALL SELECT root_id, lvl, n FROM thread_reply_tally INDEXED BY idx_thread_reply_tally_b WHERE root_id IN ${IDS_SQL} AND b_id IN ${IDS_SQL} AND a_id NOT IN ${IDS_SQL}` +
  ") GROUP BY root_id, lvl";

function hiddenReplies(env, postIds, authorIds, repliesInAll) {
  const posts = JSON.stringify(postIds);
  const authors = JSON.stringify(authorIds);
  const lookups = 2 * postIds.length * authorIds.length;
  return rows(lookups < repliesInAll
    ? db(env).prepare(HIDDEN_BY_LOOKUP_SQL).bind(posts, authors, posts, authors, authors)
    : db(env).prepare(HIDDEN_BY_WALK_SQL).bind(posts, authors, authors));
}

/** Map of post id to its reply count (replies and replies to replies) for this viewer. */
export async function replyCounts(env, viewer, posts) {
  const ids = posts.map(({ id }) => id);
  const [totals, hidden] = await Promise.all([
    rows(db(env).prepare(`SELECT root_id, lvl, n FROM thread_reply_totals WHERE root_id IN ${IDS_SQL}`).bind(JSON.stringify(ids))),
    hiddenAuthors(env, viewer),
  ]);
  const repliesInAll = totals.reduce((sum, { n }) => sum + Number(n), 0);
  const minus = hidden.all.length && repliesInAll ? await hiddenReplies(env, ids, hidden.all, repliesInAll) : [];
  const levelSum = (list, id, level) => list.reduce(
    (sum, row) => (Number(row.root_id) === id && Number(row.lvl) === level ? sum + Number(row.n) : sum), 0,
  );
  const packed = await packedReplyCounts(env, ids, hidden.all);
  return new Map(posts.map(({ id, author }) => {
    const level = (which) => levelSum(totals, id, which) - levelSum(minus, id, which);
    // The author has a block with the viewer: only the second level counts.
    return [id, (hidden.blockedIds.has(author.id) ? 0 : level(1)) + level(2) + (packed.get(id) ?? 0)];
  }));
}

// ---- the newest replies under a card --------------------------------------------

function newestRepliesSql(viewer) {
  return "SELECT r.id, r.parent_id, r.body, r.created_at, r.author_id, u.username, u.avatar_mime, u.avatar_version, " +
    `(SELECT COUNT(*) FROM posts c WHERE c.parent_id = r.id AND ${openReplySql("c", viewer)}) AS replies ` +
    `FROM posts r JOIN users u ON u.id = r.author_id WHERE r.parent_id = ? AND ${openReplySql("r", viewer)} ` +
    `ORDER BY r.created_at DESC, r.id DESC LIMIT ${NEWEST_REPLIES}`;
}

const replyPreview = (row) => ({
  id: Number(row.id),
  authorUsername: row.username,
  avatarUrl: row.avatar_mime ? `/api/avatars/${row.author_id}?v=${row.avatar_version}` : null,
  // Spoilers are masked before the cut, so half a spoiler never shows.
  snippet: maskedExcerpt(typeof row.body === "string" ? row.body : "", SNIPPET_CHARS),
  createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
  subReplyCount: Number(row.replies),
});

// One statement per post, all in one trip: each stops at three replies.
async function newestReplies(env, viewer, ids) {
  const sql = newestRepliesSql(viewer);
  const blocks = blockBinds(viewer);
  const pages = await db(env).batch(ids.map((id) => db(env).prepare(sql).bind(...blocks, id, ...blocks)));
  return new Map(ids.map((id, index) => [id, (pages[index]?.results ?? []).map(replyPreview)]));
}

export async function withReplies(env, viewer, posts) {
  if (!posts.length) return posts;
  const [counts, newest] = await Promise.all([
    replyCounts(env, viewer, posts),
    newestReplies(env, viewer, posts.map(({ id }) => id)),
  ]);
  return posts.map((post) => ({ ...post, replyCount: counts.get(post.id), latestReplies: newest.get(post.id) }));
}

/** Rows of whole posts (never replies) as finished cards. */
export async function postCards(env, viewer, postRows) {
  const posts = postRows.map((row) => publicPost(row, 0));
  return withViewerMarks(env, viewer, await withReplies(env, viewer, await withAttachments(env, viewer, posts)));
}
