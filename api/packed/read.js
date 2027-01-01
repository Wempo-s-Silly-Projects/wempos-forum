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

// Reading a thread that is still in its pack.
//
// Everything comes out in the shape POST_SELECT gives, so a page can't tell a
// packed post from an ordinary one. The same rules hold as for those
// (core/visibility.js): a post shows only when it and everything above it is
// there, and nobody banned or blocked wrote any of it. The pack itself knows
// none of that, so it is asked here, on every read.
//
// A very long thread can be partly awake (wake.js): then `posts` has some of
// it, and what it says about a post always wins.
import { openLines, openPack } from "../../public/js/shared/thread-pack.js";
import { db } from "../core/db.js";
import { hiddenAuthors, hiddenAuthorsFrom, hiddenAuthorStatements } from "../core/post-cards.js";
import { isStaffViewer } from "../core/roles.js";
import { AUTHOR_COLUMNS_SQL } from "../core/shapers.js";
import { viewableBySql } from "../core/visibility.js";
import { bytesFromHex, isPackedPostId, rowsWith, rowWith } from "./store.js";

/** How many packs one request may open for a page of replies. The page is shorter then, never wrong. */
const MAX_PACKS = 4;

/** What a post shows of an old member without an account here yet. */
export const AUTHORLESS = Object.freeze({
  author_avatar_mime: null, author_avatar_updated_at: null, author_avatar_version: null, author_flair: null, author_accent: "",
  author_role: "member", author_is_new: 0, author_early_v2: 0, author_cakeday: 0,
});

/** The questions packedState asks, for a batch that asks more. stateFrom reads the answers. */
function stateStatements(env, first, last) {
  const database = db(env);
  return [
    database.prepare("SELECT root_id, is_whole, left_json FROM packed_awake WHERE root_id BETWEEN ? AND ?").bind(first, last),
    database.prepare("SELECT id, author_id, visibility FROM posts WHERE id BETWEEN ? AND ?").bind(first, last),
    database.prepare("SELECT post_id FROM packed_gone WHERE post_id BETWEEN ? AND ?").bind(first, last),
    database.prepare("SELECT member_id FROM packed_erased"),
  ];
}

const stateFrom = ([awake, live, gone, erased]) => ({
  awake: new Map(awake.map((row) => [Number(row.root_id), { isWhole: Number(row.is_whole) === 1, left: row.left_json }])),
  live: new Map(live.map((row) => [Number(row.id), { authorId: Number(row.author_id), isHidden: row.visibility !== "public" }])),
  gone: new Set(gone.map((row) => Number(row.post_id))),
  erased: new Set(erased.map((row) => Number(row.member_id))),
});

/** What the database says about the posts from `first` to `last`: which threads are awake, which posts are in it or gone, and whose must not show. */
export const packedState = async (env, first, last) =>
  stateFrom((await db(env).batch(stateStatements(env, first, last))).map((result) => result.results ?? []));

/** One thread, opened a pack at a time. */
export class PackedThread {
  #env;
  #packs = [];
  #parts = new Map(); // first id of a part -> the part
  #rootAlone = null;

  constructor(env, part, pack) {
    this.#env = env;
    this.root = part.root;
    this.last = part.last;
    this.board = part.board;
    this.tags = part.tags;
    this.isLocked = part.locked;
    this.active = part.active;
    this.#keep(part, pack);
  }

  static async open(env, id) {
    const bytes = await rowWith(env, "packed_threads", id);
    const pack = bytes && await openPack(bytes);
    const part = pack?.part(id);
    return part ? new PackedThread(env, part, pack) : null;
  }

  /** The thread with this post, out of packs that are open already. */
  static among(env, packs, id) {
    const pack = packs.find((open) => open.parts.some(([first, last]) => first <= id && id <= last));
    const part = pack?.part(id);
    if (!part) return null;
    const thread = new PackedThread(env, part, pack);
    for (const other of packs) if (other !== pack && other.parts.some(([first, last]) => part.root <= last && first <= part.last)) thread.#packs.push(other);
    return thread;
  }

  /** Is this post in a pack that is open already? */
  holds(id) {
    return this.root <= id && id <= this.last && this.#packs.some((pack) => pack.parts.some(([first, last]) => first <= id && id <= last));
  }

  #keep(part, pack) {
    if (!this.#packs.includes(pack)) this.#packs.push(pack);
    this.#parts.set(part.posts[0].id, part);
  }

  /** The part with this post, or null when it would take too many packs. */
  async partWith(id) {
    if (id < this.root || id > this.last) return null;
    for (const part of this.#parts.values()) if (part.posts[0].id <= id && id <= part.posts.at(-1).id) return part;
    for (const pack of this.#packs) {
      const part = pack.part(id);
      if (part) { this.#keep(part, pack); return part; }
    }
    if (this.#packs.length >= MAX_PACKS) return null;
    const bytes = await rowWith(this.#env, "packed_threads", id);
    const pack = bytes && await openPack(bytes);
    const part = pack?.part(id);
    if (part) this.#keep(part, pack);
    return part ?? null;
  }

  /** Whose the first post is, without opening its pack: enough to tell who may see what is under it. */
  knowsRoot(authorId) {
    if (authorId !== undefined) this.#rootAlone = { id: this.root, parentId: null, authorId, body: "" };
  }

  async post(id) {
    if (id === this.root && this.#rootAlone) return this.#rootAlone;
    return (await this.partWith(id))?.posts.find((post) => post.id === id) ?? null;
  }

  nameOf(authorId) {
    for (const part of this.#parts.values()) if (part.names[authorId]) return part.names[authorId];
    return "former_member";
  }

  /** What a post says, for the replies under it. One that is awake may have left the pack. */
  async bodyOf(id) {
    const post = await this.post(id);
    if (post?.body !== null) return post?.body;
    return (await db(this.#env).prepare("SELECT body FROM posts WHERE id = ?").bind(id).first())?.body;
  }

  /** Takes what packedState says about these ids, or about more. */
  useState({ awake, live, gone, erased }) {
    this.isWhole = awake.get(this.root)?.isWhole === true;
    this.left = awake.get(this.root)?.left ?? null;
    Object.assign(this, { live, gone, erased });
    return this;
  }

  /** Is it still the pack that has this post? */
  isPacked(post) {
    return post.body !== null && !this.live.has(post.id) && !this.gone.has(post.id) && !this.erased.has(post.authorId);
  }

  /** Rows for these posts, as POST_SELECT would give them. */
  async rows(posts, parentBody = "") {
    if (!posts.length) return [];
    const authors = await db(this.#env).prepare(`SELECT u.id, ${AUTHOR_COLUMNS_SQL} FROM users u WHERE u.id IN (SELECT value FROM json_each(?))`)
      .bind(JSON.stringify([...new Set(posts.map(({ authorId }) => authorId))])).all();
    const byId = new Map(authors.results.map(({ id, ...columns }) => [Number(id), columns]));
    return posts.map((post) => ({
      id: post.id, author_id: post.authorId, parent_id: post.parentId, body: post.body, visibility: "public", created_at: post.createdAt,
      last_activity_at: post.id === this.root ? this.active : post.createdAt, edited_at: post.editedAt, board: this.board, view_count: 0, pinned_at: null,
      ...(byId.get(post.authorId) ?? { ...AUTHORLESS, author_username: this.nameOf(post.authorId) }),
      suggestion_status: null, slow_mode_seconds: null, locked: this.isLocked && post.id === this.root ? 1 : 0, unlisted: 0, featured_link: null,
      parent_body: post.parentId ? parentBody : null, like_count: 0, dislike_count: 0, viewer_reaction: null,
      picture_ids: post.pictures,
    }));
  }
}

/** The thread this id is in, while (some of) it is still packed. Null for every other post. */
export async function packedThread(env, id) {
  if (!(await isPackedPostId(env, id))) return null;
  const thread = await PackedThread.open(env, id);
  if (!thread) return null;
  thread.useState(await packedState(env, thread.root, thread.last));
  return thread.isWhole ? null : thread;
}

/** Whom this viewer sees nothing from. Staff see everyone's posts. */
export const unseenBy = async (env, viewer) => (isStaffViewer(viewer) ? new Set() : new Set((await hiddenAuthors(env, viewer)).all));

/** Is everything above this post there, and open to this viewer? */
export async function hasOpenParents(thread, post, unseen, seesHidden) {
  for (let id = post.parentId; id !== null;) {
    const live = thread.live.get(id);
    const parent = await thread.post(id);
    if (!parent || (!live && !thread.isPacked(parent)) || (live?.isHidden && !seesHidden) || unseen.has(live?.authorId ?? parent.authorId)) return false;
    id = parent.parentId;
  }
  return true;
}

/** May somebody who sees nothing from `unseen` read this post out of its pack? */
export const isReadable = async (thread, post, unseen, seesHidden = false) =>
  thread.isPacked(post) && !unseen.has(post.authorId) && hasOpenParents(thread, post, unseen, seesHidden);

/** One packed post as a row, or null when it isn't there for this viewer. */
export async function packedPost(env, id, viewer) {
  const thread = await packedThread(env, id);
  const post = await thread?.post(id);
  if (!post || !(await isReadable(thread, post, await unseenBy(env, viewer), isStaffViewer(viewer)))) return null;
  const [row] = await thread.rows([post], post.parentId ? await thread.bodyOf(post.parentId) : undefined);
  return row;
}

const CARD_SQL = "SELECT hex(data) AS data FROM packed_cards WHERE first_id <= ? AND last_id >= ? ORDER BY first_id DESC LIMIT 1";

/**
 * For old links (links.js): of each group { ids, root? } the first post this
 * viewer may see, as { root, id, pictures } or null. With `root`, the ids are
 * places in that topic, and the topic itself is the last one tried.
 *
 * It takes two trips to the database, whatever is found: the packs, then
 * everything about who may see them. (The post above one deep in a long topic
 * can be in yet another pack. That is one more.)
 */
export async function firstOpenPosts(env, groups, viewer) {
  const database = db(env);
  const wanted = [...new Set(groups.flatMap(({ ids, root }) => [ids[0], root ?? ids[0]]))];
  const packs = await Promise.all((await rowsWith(env, "packed_threads", wanted)).map(openPack));
  const threads = groups.map(({ ids, root }) => {
    const thread = PackedThread.among(env, packs, ids[0]);
    return root === undefined || thread?.root === root ? thread : PackedThread.among(env, packs, root);
  });
  const viewable = viewableBySql("p", viewer);
  const statements = [
    database.prepare(`SELECT p.id, COALESCE(q.parent_id, p.parent_id, p.id) AS root FROM posts p LEFT JOIN posts q ON q.id = p.parent_id WHERE p.id IN (SELECT value FROM json_each(?)) AND ${viewable.sql}`)
      .bind(JSON.stringify(groups.flatMap(({ ids, root }) => [...ids, ...(root === undefined ? [] : [root])])), ...viewable.binds),
    ...hiddenAuthorStatements(env, viewer),
  ];
  const ownFrom = statements.length;
  // A reply far down a long topic is in another pack than the post at the top. Its card says whose that is.
  for (const thread of threads) if (thread) statements.push(...stateStatements(env, thread.root, thread.last), database.prepare(CARD_SQL).bind(thread.root, thread.root));
  const answers = (await database.batch(statements)).map((result) => result.results ?? []);
  const seesAll = isStaffViewer(viewer);
  const unseen = new Set(seesAll ? [] : hiddenAuthorsFrom(answers.slice(1, ownFrom)).all);
  const awake = new Map(answers[0].map(({ id, root }) => [Number(id), Number(root)]));
  const found = [];
  let at = ownFrom;
  for (const [index, { ids, root }] of groups.entries()) {
    const thread = threads[index];
    if (thread) {
      const [card] = answers[at + 4];
      thread.useState(stateFrom(answers.slice(at, at + 4)));
      if (card && !thread.holds(thread.root)) thread.knowsRoot((await openLines(bytesFromHex(card.data))).line(thread.root)?.value.author);
      at += 5;
    }
    found.push(await firstOpen(thread, root === undefined ? ids : [...ids, ...(thread ? [thread.last] : []), root], { root, awake, unseen, seesAll }));
  }
  return found;
}

async function firstOpen(thread, ids, { root, awake, unseen, seesAll }) {
  for (const id of ids) {
    const post = thread?.holds(id) ? await thread.post(id) : null;
    // An awake post is judged by its own row, everything above it included.
    if (awake.has(id) && (root ?? awake.get(id)) === awake.get(id)) return { root: awake.get(id), id, pictures: post?.pictures ?? [] };
    if (post && !thread.isWhole && thread.isPacked(post) && !unseen.has(post.authorId) && await hasOpenParents(thread, post, unseen, seesAll)) return { root: thread.root, id, pictures: post.pictures };
  }
  return null;
}

/**
 * The packed replies right under a post, newest first: { rows, counts, next }.
 * `counts` is how many packed replies each of a page's replies has. `next` is
 * set when it had to stop before the page was full.
 */
export async function packedReplies(env, viewer, parentId, { before = null, limit, seeAll = false }) {
  const thread = await packedThread(env, parentId);
  if (!thread) return { rows: [], counts: new Map(), next: null };
  const unseen = seeAll ? new Set() : new Set((await hiddenAuthors(env, viewer)).all);
  const shows = (post) => thread.isPacked(post) && !unseen.has(post.authorId);
  const found = [];
  const counts = new Map();
  let end = Math.min(thread.last, before === null ? Infinity : before - 1);
  if (parentId !== thread.root) end = Math.min(end, await endOfReplies(thread, parentId));
  let next = null;
  while (end > parentId && found.length < limit) {
    const part = await thread.partWith(end);
    if (!part) { next = end + 1; break; }
    for (let index = end - part.posts[0].id; index >= 0 && found.length < limit; index -= 1) {
      const post = part.posts[index];
      if (post.id <= parentId) break;
      if (post.parentId === parentId) { if (shows(post)) found.push(post); }
      else if (shows(post)) counts.set(post.parentId, (counts.get(post.parentId) ?? 0) + 1);
    }
    end = part.posts[0].id - 1;
  }
  return { rows: await thread.rows(found, found.length ? await thread.bodyOf(parentId) : undefined), counts, next };
}

/** The last id that can hang under this reply: they all come right after it. */
async function endOfReplies(thread, replyId) {
  let last = replyId;
  for (;;) {
    const part = await thread.partWith(last + 1);
    if (!part) return last;
    for (const post of part.posts) {
      if (post.id <= last) continue;
      if (post.parentId < replyId) return last;
      last = post.id;
    }
  }
}
