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

// Which packed posts of a saved copy a member may still read, for
// api/offline-visibility.js. It asks for up to 50 threads at once, and 50 packs
// are too much for one request. So packs are only opened where it matters: when
// nobody this member doesn't see is in the thread, all of it is still there.
import { openLines } from "../../public/js/shared/thread-pack.js";
import { db, rows } from "../core/db.js";
import { hiddenAuthors } from "../core/post-cards.js";
import { withErased } from "./lists.js";
import { isReadable, packedThread } from "./read.js";
import { hasPackedForums, isPackedMemberId, isPackedPostId, rowsWith } from "./store.js";

/** How many cards and packs one request opens. The browser asks again for what is left. */
const MOST_CARDS = 12;
const MOST_THREADS = 4;

const NOTHING = Object.freeze([]);

/** Which of these ids are in a thread that is (partly) awake: Map of id to is it whole. */
async function awakeOf(env, ids) {
  const found = await rows(db(env).prepare(
    "SELECT value AS id, a.is_whole FROM json_each(?) JOIN packed_awake a ON a.root_id = (SELECT MAX(root_id) FROM packed_awake WHERE root_id <= value) AND a.last_id >= value",
  ).bind(JSON.stringify(ids)));
  return new Map(found.map(({ id, is_whole: isWhole }) => [Number(id), Number(isWhole) === 1]));
}

/** Is anybody of `unseen` in these threads? Map of id to yes or no, for the first few. */
async function company(env, ids, unseen) {
  const looked = ids.slice(0, MOST_CARDS);
  const packs = await Promise.all((await rowsWith(env, "packed_cards", looked)).map(openLines));
  return new Map(looked.map((id) => {
    const card = packs.map((pack) => pack.line(id)).find(Boolean)?.value;
    return [id, !card || unseen.has(card.author) || card.tally.some(([, a, b]) => unseen.has(a) || unseen.has(b))];
  }));
}

/** The exact answer, out of the pack: the readable ones of these ids that are the post itself or right under it. */
async function readableIn(env, { id, replies }, unseen) {
  const thread = await packedThread(env, id);
  const found = [];
  for (const wanted of thread ? [id, ...replies] : NOTHING) {
    const post = await thread.post(wanted);
    if (post && (wanted === id || post.parentId === id) && await isReadable(thread, post, unseen)) found.push(wanted);
  }
  return found;
}

/**
 * `threads` is [{ id, replies }] as asked, `known` the ids that are in posts:
 * those are not this one's business. Answers { open, later }: a Set of the other
 * ids this member may read, and one of the threads it didn't get to. Where no pack was opened, it takes the browser's word that a reply
 * is under that post: packed posts never move.
 */
export async function packedStillOpen(env, viewer, threads, known) {
  const open = new Set();
  const later = new Set();
  if (!(await hasPackedForums(env))) return { open, later };
  const asked = [];
  for (const { id, replies } of threads) {
    if (!(await isPackedPostId(env, id))) continue;
    const others = replies.filter((reply) => reply > id && !known.has(reply));
    if (!known.has(id) || others.length) asked.push({ id, replies: others });
  }
  if (!asked.length) return { open, later };
  const all = await withErased(env, (await hiddenAuthors(env, viewer)).all);
  const unseen = new Set();
  for (const id of all) if (await isPackedMemberId(env, id)) unseen.add(id);
  const awake = await awakeOf(env, asked.map(({ id }) => id));
  // What woke up whole is in posts, or gone.
  const packed = asked.filter(({ id }) => awake.get(id) !== true);
  const mixed = unseen.size ? await company(env, packed.map(({ id }) => id).filter((id) => !awake.has(id)), unseen) : new Map();
  let room = MOST_THREADS;
  for (const thread of packed) {
    const { id, replies } = thread;
    const isMixed = awake.has(id) || (unseen.size > 0 && mixed.get(id));
    if (isMixed === false) {
      for (const one of [id, ...replies]) open.add(one);
    } else if (isMixed === undefined || room === 0) {
      later.add(id);
    } else {
      room -= 1;
      for (const one of await readableIn(env, thread, unseen)) open.add(one);
    }
  }
  return { open, later };
}
