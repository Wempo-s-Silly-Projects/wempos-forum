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

// Packed threads in lists: which come next, and what their cards show.
import { openLines } from "../../public/js/shared/thread-pack.js";
import { readPackedRow } from "../../public/js/shared/packed-rows.js";
import { db, rows } from "../core/db.js";
import { AUTHOR_COLUMNS_SQL, publicPost } from "../core/shapers.js";
import { packedAttachments } from "./pictures.js";
import { AUTHORLESS, packedThread } from "./read.js";
import { bytesFromHex, hasPackedForums, isPackedPostId, packedForums, rowsWith } from "./store.js";

/** A file of the sitemap is about this many posts, so at most three rows of a list. */
const POSTS_PER_FILE = 2000;
/** Rows of a list (1,000 threads each) one page may open while it skips what doesn't show. */
const MAX_LIST_ROWS = 4;
const ENTRIES_PER_ROW = 1000;
/** The last row of a forum is hardly ever full. */
const SPARE_ROWS = 2;
const MORE_THAN_NEEDED = 5;
const WIDER = 4;

/** A count of replies, minus the ones with somebody unseen on either end: [[level, a, b, n], ...]. */
export const tallySum = (tally, unseen) => tally.reduce((sum, [, a, b, n]) => (unseen.has(a) || unseen.has(b) ? sum : sum + n), 0);

/** Members whose posts must not show at all, on top of the ones this viewer doesn't see. */
export const withErased = async (env, unseen) =>
  new Set([...unseen, ...(await rows(db(env).prepare("SELECT member_id FROM packed_erased"))).map((row) => Number(row.member_id))]);

/** The threads of a scope after a cursor, newest first, a row at a time: [{ id, at }]. */
async function* entriesAfter(env, scope, after) {
  let [at, id] = after ?? [Number.MAX_SAFE_INTEGER, 0];
  for (let row = 0; row < MAX_LIST_ROWS; row += 1) {
    const found = await db(env).prepare(
      "SELECT low_at, low_id, hex(data) AS data FROM packed_lists WHERE scope = ?1 AND (low_at < ?2 OR (low_at = ?2 AND low_id < ?3)) " +
        "AND forum_id IN (SELECT id FROM packed_forums WHERE status = 'open') ORDER BY low_at DESC, low_id DESC LIMIT 1",
    ).bind(scope, at, id).first();
    if (!found) return;
    const { ids, at: times } = await readPackedRow(bytesFromHex(found.data));
    yield ids.map((threadId, index) => ({ id: threadId, at: times[index] }))
      .filter((entry) => entry.at < at || (entry.at === at && entry.id < id));
    [at, id] = [Number(found.low_at), Number(found.low_id)];
  }
}

const MOST_OPEN = 64;
const opened = new Map(); // row -> its open pack, the one used last at the end

/**
 * Opens a row of cards. The front page needs twenty or more of them, and that
 * was most of its work, so the last ones stay open. They go by all of their
 * text, so a row that was written again is a new one. Who may see a card isn't
 * in there: that is asked every time.
 */
async function openCards(hex) {
  const pack = opened.get(hex) ?? await openLines(bytesFromHex(hex));
  opened.delete(hex);
  opened.set(hex, pack);
  if (opened.size > MOST_OPEN) opened.delete(opened.keys().next().value);
  return pack;
}

/** The cards of these threads that are still packed: Map of id to card. */
export async function packedCardsOf(env, ids) {
  if (!ids.length) return new Map();
  const asked = JSON.stringify(ids);
  const [packs, [awake, gone]] = await Promise.all([
    rowsWith(env, "packed_cards", ids, openCards).then((found) => Promise.all(found)),
    db(env).batch([
      db(env).prepare("SELECT root_id AS id FROM packed_awake WHERE root_id IN (SELECT value FROM json_each(?))").bind(asked),
      db(env).prepare("SELECT post_id AS id FROM packed_gone WHERE post_id IN (SELECT value FROM json_each(?))").bind(asked),
    ]).then((results) => results.map((result) => new Set(result.results.map((row) => Number(row.id))))),
  ]);
  const cards = new Map();
  for (const id of ids) {
    if (awake.has(id) || gone.has(id)) continue;
    const line = packs.map((pack) => pack.line(id)).find(Boolean);
    if (line?.first !== id) continue;
    cards.set(id, { id, ...line.value });
  }
  return cards;
}

/**
 * Up to `limit` packed threads for a list, newest first, as rows to merge with
 * the ordinary ones: { id, last_activity_at, board, pinned_at, card }.
 * `after` is [seconds, id]. `hidden` are authors this viewer sees nothing from.
 * `since` leaves out what nobody wrote to after it; only for a list by activity.
 */
export async function packedPage(env, { scope, after, limit, hidden, since = null, onlyUnanswered = false }) {
  if (!limit) return [];
  const unseen = await withErased(env, hidden);
  const page = [];
  // Hardly ever more than one look. When most of them don't show, each look is
  // wider: a few big questions, because a request may only ask 50.
  let step = limit + MORE_THAN_NEEDED;
  for await (const found of entriesAfter(env, scope, after)) {
    const entries = since === null ? found : found.filter(({ at }) => at >= since);
    for (let from = 0; from < entries.length && page.length < limit;) {
      const part = entries.slice(from, from + step);
      from += step;
      step *= WIDER;
      const cards = await packedCardsOf(env, part.map(({ id }) => id));
      for (const card of cards.values()) {
        if (unseen.has(card.author) || (onlyUnanswered && tallySum(card.tally, unseen))) continue;
        page.push({ id: card.id, last_activity_at: card.active, board: card.board, pinned_at: null, card });
      }
    }
    if (page.length >= limit || entries.length < found.length) break;
  }
  return page.slice(0, limit);
}

/**
 * The newest entries of a scope, `most` at the most: [{ id, at }]. Nothing says
 * yet whether they show: `packedCardsOf` leaves out what doesn't, and so must
 * the caller with the cards of members this viewer sees nothing from.
 */
export async function packedEntries(env, scope, most) {
  const entries = [];
  for await (const found of entriesAfter(env, scope, null)) {
    entries.push(...found);
    if (entries.length >= most) break;
  }
  return entries.slice(0, most);
}

/** The newest entries of all packed threads in one question, however many: [{ id, at }]. Like packedEntries, it doesn't say which show. */
export async function newestPackedEntries(env, most) {
  if (!(await hasPackedForums(env))) return [];
  const found = await rows(db(env).prepare(
    "SELECT hex(data) AS data FROM packed_lists WHERE scope = 'all' AND forum_id IN (SELECT id FROM packed_forums WHERE status = 'open') ORDER BY low_at DESC, low_id DESC LIMIT ?",
  ).bind(Math.ceil(most / ENTRIES_PER_ROW) + SPARE_ROWS));
  const entries = [];
  for (const { data } of found) {
    const { ids, at } = await readPackedRow(bytesFromHex(data));
    ids.forEach((id, index) => entries.push({ id, at: at[index] }));
  }
  return entries.sort((a, b) => b.at - a.at || b.id - a.id).slice(0, most);
}

/** Cards as the post lists give them, by id. */
export async function packedPosts(env, cards, hidden) {
  if (!cards.length) return new Map();
  const unseen = await withErased(env, hidden);
  const authors = await rows(db(env).prepare(`SELECT u.id, ${AUTHOR_COLUMNS_SQL} FROM users u WHERE u.id IN (SELECT value FROM json_each(?))`)
    .bind(JSON.stringify([...new Set(cards.map(({ author }) => author))])));
  const byId = new Map(authors.map(({ id, ...columns }) => [Number(id), columns]));
  const pictures = await packedAttachments(env, cards.map(({ id }) => id));
  return new Map(cards.map((card) => [card.id, {
    ...publicPost({
      id: card.id, author_id: card.author, parent_id: null, body: card.body, visibility: "public", created_at: card.at, last_activity_at: card.active,
      edited_at: card.edited || null, board: card.board, locked: card.locked ? 1 : 0,
      ...(byId.get(card.author) ?? { ...AUTHORLESS, author_username: card.name }),
    }, 0),
    attachments: pictures.get(card.id) ?? [], replyCount: tallySum(card.tally, unseen), latestReplies: [],
  }]));
}

/** Replies that are still packed under posts that aren't: Map of id to a number. Only very long threads have any. */
export async function packedReplyCounts(env, ids, hidden) {
  const mine = [];
  for (const id of ids) if (await isPackedPostId(env, id)) mine.push(id);
  if (!mine.length) return new Map();
  const found = await rows(db(env).prepare("SELECT root_id, left_json FROM packed_awake WHERE is_whole = 0 AND root_id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(mine)));
  if (!found.length) return new Map();
  const unseen = await withErased(env, hidden);
  return new Map(found.map((row) => [Number(row.root_id), tallySum(JSON.parse(row.left_json), unseen)]));
}

/** What packedPage finds, as the rows public-posts.js reads. `isCut`: the text is only its start. */
export async function packedRoots(env, wanted) {
  const cards = (await packedPage(env, wanted)).map(({ card }) => card);
  const posts = await packedPosts(env, cards, wanted.hidden);
  return cards.map((card) => ({
    id: card.id, author_id: card.author, parent_id: null, body: card.body, visibility: "public", board: card.board, created_at: card.at,
    edited_at: card.edited || null, last_activity_at: card.active, author_username: posts.get(card.id).author.username,
    replyCount: posts.get(card.id).replyCount, isCut: card.body.endsWith("…"),
  }));
}

/** How many replies a thread that is still packed has for this viewer, or null when it isn't one. */
export async function packedReplyCount(env, id, hidden) {
  const card = await isPackedPostId(env, id) && (await packedCardsOf(env, [id])).get(id);
  return card ? tallySum(card.tally, await withErased(env, hidden)) : null;
}

/** The ids of a packed thread's tags. */
export const packedTagIds = async (env, id) =>
  (await isPackedPostId(env, id) && (await packedCardsOf(env, [id])).get(id)?.tags) || [];

/**
 * The replies below a post that are still packed, and the replies to those:
 * oldest first, `limit` at most, as rows. Whether this viewer may see the post
 * itself has to be checked before. Of a thread longer than four packs it has
 * only the first ones.
 */
export async function packedRepliesBelow(env, id, limit, hidden) {
  const thread = await packedThread(env, id);
  if (!thread) return [];
  const unseen = new Set(hidden);
  const open = new Set([id]);
  const found = [];
  let isBelow = true;
  for (let part = await thread.partWith(id + 1); part && isBelow; part = await thread.partWith(part.posts.at(-1).id + 1)) {
    for (const post of part.posts) {
      if (post.id <= id) continue;
      // Everything below a post comes right after it.
      isBelow = post.parentId >= id;
      if (!isBelow) break;
      const live = thread.live.get(post.id);
      const shows = live ? !live.isHidden && !unseen.has(live.authorId) : thread.isPacked(post) && !unseen.has(post.authorId);
      if (!shows || !open.has(post.parentId)) continue;
      open.add(post.id);
      if (!live) found.push(post);
    }
  }
  found.sort((a, b) => a.createdAt - b.createdAt || a.id - b.id);
  return thread.rows(found.slice(0, limit));
}

/** Every file of old threads the sitemap has: { forumId, page }. Costs nothing: it follows from the ids. */
export const packedSitemapFiles = async (env) => (await packedForums(env)).flatMap(({ id, firstPost, lastPost }) =>
  Array.from({ length: Math.ceil((lastPost - firstPost + 1) / POSTS_PER_FILE) }, (_, index) => ({ forumId: id, page: index + 1 })));

/** The threads in one of those files, oldest first: ids only. `hidden` is what a guest doesn't see. Null: no such file. */
export async function packedSitemapIds(env, { forumId, page }, hidden) {
  const forum = (await packedForums(env)).find(({ id }) => id === forumId);
  const first = forum && forum.firstPost + (page - 1) * POSTS_PER_FILE;
  if (!forum || page < 1 || first > forum.lastPost) return null;
  const last = Math.min(first + POSTS_PER_FILE - 1, forum.lastPost);
  const [lists, awake, gone] = (await db(env).batch([
    // A row starts at its low_id, so the one with `first` in it may start before.
    db(env).prepare(
      "SELECT hex(data) AS data FROM packed_lists WHERE scope = 'new:all' AND low_at = 0 AND low_id <= ?3 AND low_id >= COALESCE((SELECT MAX(low_id) " +
        "FROM packed_lists WHERE scope = 'new:all' AND low_at = 0 AND low_id BETWEEN ?1 AND ?2), ?2)",
    ).bind(forum.firstPost, first, last),
    db(env).prepare("SELECT root_id AS id FROM packed_awake WHERE root_id BETWEEN ? AND ?").bind(first, last),
    db(env).prepare("SELECT post_id AS id FROM packed_gone WHERE post_id BETWEEN ? AND ?").bind(first, last),
  ])).map((result) => result.results);
  const out = new Set([...awake, ...gone].map(({ id }) => Number(id)));
  const listed = await Promise.all(lists.map(({ data }) => readPackedRow(bytesFromHex(data))));
  const ids = listed.flatMap((row) => row.ids).filter((id) => first <= id && id <= last && !out.has(id)).sort((a, b) => a - b);
  // Who wrote a thread is only on its card. Hardly ever is anybody hidden, so hardly ever they are opened.
  const unseen = new Set([...await withErased(env, hidden)].filter((id) => forum.firstMember <= id && id <= forum.lastMember));
  if (!unseen.size) return ids;
  const cards = await packedCardsOf(env, ids);
  return ids.filter((id) => cards.has(id) && !unseen.has(cards.get(id).author));
}

/**
 * How many threads and replies are still packed: { topics, replies }. Counted
 * from what the imports brought, so a banned or erased member's are still in it.
 */
export async function packedTotals(env) {
  const row = await db(env).prepare(
    "SELECT COALESCE(SUM(topics), 0) AS topics, COALESCE(SUM(posts), 0) AS posts FROM (" +
      "SELECT json_extract(summary_json, '$.topics') AS topics, json_extract(summary_json, '$.posts') AS posts FROM packed_forums WHERE status = 'open' UNION ALL " +
      "SELECT -COUNT(*), -SUM(a.posts) FROM packed_awake a JOIN packed_forums f ON f.status = 'open' AND a.root_id BETWEEN f.first_post AND f.last_post)",
  ).first();
  const topics = Math.max(0, Number(row.topics));
  return { topics, replies: Math.max(0, Number(row.posts) - topics) };
}
