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

// What the search index and the saved guest pages read of a packed forum. Both
// go by the rule of the page itself (isReadable in read.js), for a guest. A
// forum that is for members only shows guests nothing at all: that is checked
// in front of the pages (core/login-required.js), not here.
import { openPack } from "../../public/js/shared/thread-pack.js";
import { db, rows } from "../core/db.js";
import { hiddenAuthors } from "../core/post-cards.js";
import { packedPage } from "./lists.js";
import { PackedThread, isReadable, packedState } from "./read.js";
import { packedForums, rangeWith } from "./store.js";

/** How many packs one step walks through. A long thread may open two more for its first post. */
const PACKS_PER_STEP = 3;

const unseenByGuests = async (env) => (await hiddenAuthors(env, null)).all;

/** The ids of the packed threads a guest may list, last written to first. */
export const newestPackedRoots = async (env, limit) =>
  (await packedPage(env, { scope: "all", after: null, limit, hidden: await unseenByGuests(env) })).map(({ id }) => id);

/** What members with an account are called now: Map of id to name. */
async function namesNow(env, ids) {
  const found = await rows(db(env).prepare("SELECT id, username FROM users WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify([...ids])));
  return new Map(found.map(({ id, username }) => [Number(id), username]));
}

/** The readable posts of one pack with an id of `from` or more, `room` at most: { posts, last }, last being the id it got to. */
async function readPack(env, { bytes, last }, { from, room, unseen }) {
  const pack = await openPack(bytes);
  const parts = pack.parts.map(([first]) => pack.part(first)).filter(({ posts }) => posts.at(-1).id >= from);
  if (!parts.length) return { posts: [], last };
  const state = await packedState(env, parts[0].root, parts.at(-1).last);
  const found = [];
  let thread = null;
  for (const part of parts) {
    // The parts of one long thread share what was opened for it.
    if (thread?.root !== part.root) thread = new PackedThread(env, part, pack).useState(state);
    if (thread.isWhole) continue;
    for (const post of part.posts) {
      if (post.id < from || !(await isReadable(thread, post, unseen))) continue;
      found.push({ id: post.id, root: part.root, board: part.board, authorId: post.authorId, authorName: thread.nameOf(post.authorId), at: post.createdAt, text: post.body });
      if (found.length === room) return { posts: found, last: post.id };
    }
  }
  return { posts: found, last };
}

/**
 * Walks every packed post a guest may read, by id, a step at a time:
 * { posts: [{ id, root, board, authorName, at, text }], next }. Start with a
 * cursor of null and go on with `next` until that is null. `at` is in seconds.
 * A step can have fewer than `limit` posts, or none, and still have a next one.
 * Posts that are awake are in the posts table and never here; what a partly
 * awake thread has only in its pack is.
 */
export async function packedPostsAfter(env, cursor, limit) {
  const forums = [...await packedForums(env)].sort((a, b) => a.firstPost - b.firstPost);
  if (!forums.some(({ lastPost }) => lastPost > (cursor ?? 0))) return { posts: [], next: null };
  const unseen = new Set(await unseenByGuests(env));
  const posts = [];
  let done = cursor ?? 0;
  for (let step = 0; step < PACKS_PER_STEP && posts.length < limit; step += 1) {
    const forum = forums.find(({ lastPost }) => lastPost > done);
    if (!forum) break;
    const from = Math.max(done + 1, forum.firstPost);
    const row = await rangeWith(env, "packed_threads", from);
    if (!row) { // that pack was cleaned away
      const next = await db(env).prepare("SELECT MIN(first_id) AS id FROM packed_threads WHERE first_id BETWEEN ? AND ?").bind(from, forum.lastPost).first();
      done = next.id === null ? forum.lastPost : Number(next.id) - 1;
      continue;
    }
    const read = await readPack(env, row, { from, room: limit - posts.length, unseen });
    posts.push(...read.posts);
    done = read.last;
  }
  const names = await namesNow(env, new Set(posts.map(({ authorId }) => authorId)));
  return {
    posts: posts.map(({ authorId, ...post }) => ({ ...post, authorName: names.get(authorId) ?? post.authorName })),
    next: forums.some(({ lastPost }) => lastPost > done) ? done : null,
  };
}
