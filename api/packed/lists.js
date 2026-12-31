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
import { AUTHORLESS } from "./read.js";
import { bytesFromHex, isPackedPostId, rowsWith } from "./store.js";

/** Rows of a list (1,000 threads each) one page may open while it skips what doesn't show. */
const MAX_LIST_ROWS = 4;
const MORE_THAN_NEEDED = 5;

/** A count of replies, minus the ones with somebody unseen on either end: [[level, a, b, n], ...]. */
export const tallySum = (tally, unseen) => tally.reduce((sum, [, a, b, n]) => (unseen.has(a) || unseen.has(b) ? sum : sum + n), 0);

/** Members whose posts must not show at all, on top of the ones this viewer doesn't see. */
const withErased = async (env, unseen) =>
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

/** The cards of these threads that are still packed: Map of id to card. */
export async function packedCardsOf(env, ids) {
  if (!ids.length) return new Map();
  const asked = JSON.stringify(ids);
  const [packs, [awake, gone]] = await Promise.all([
    rowsWith(env, "packed_cards", ids).then((found) => Promise.all(found.map(openLines))),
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
 */
export async function packedPage(env, { scope, after, limit, hidden, onlyUnanswered = false }) {
  if (!limit) return [];
  const unseen = await withErased(env, hidden);
  const page = [];
  for await (const entries of entriesAfter(env, scope, after)) {
    for (let from = 0; from < entries.length && page.length < limit; from += limit + MORE_THAN_NEEDED) {
      const part = entries.slice(from, from + limit + MORE_THAN_NEEDED);
      const cards = await packedCardsOf(env, part.map(({ id }) => id));
      for (const card of cards.values()) {
        if (unseen.has(card.author) || (onlyUnanswered && tallySum(card.tally, unseen))) continue;
        page.push({ id: card.id, last_activity_at: card.active, board: card.board, pinned_at: null, card });
      }
    }
    if (page.length >= limit) break;
  }
  return page.slice(0, limit);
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
