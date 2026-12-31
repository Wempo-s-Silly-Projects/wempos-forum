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

// A whole old thread, packed. An imported forum has millions of posts nobody
// writes to any more, and a database row (with its indexes) for each is what
// the free plan can't carry. So old threads are kept as packs: one database
// value with many threads in it, gzipped. The owner's browser makes them, the
// server and the guest pages read them.
//
// A pack is gzip over lines of UTF-8 JSON:
//   line 1   {"v":1,"parts":[[firstId, lastId, byteLength], ...]}
//   line 2+  one thread, or one part of a long one, in the same order:
//            {"root":10,"last":14,"count":4,"active":1100000000,"board":"general","tags":[2],
//             "locked":1,"names":{"7":"mossy"},
//             "posts":[[id, parentId, authorId, createdAt, editedAt, body, pictures?], ...]}
//
// The numbers are chosen so that nothing needs a lookup table:
// - a thread's posts have ids in one unbroken run, starting with its first
//   post. Any post id finds its pack, its part and its thread;
// - a reply's own replies come right after it (the order numberThread gives),
//   so a page of replies is always together. Replies to the same post are in
//   the order they were written.
// "last", "count" and "active" (when it was last written to) are about the
// whole thread, "posts" about this part.
// Bodies are the text as the forum stores it, never HTML. Every post has its
// author's id, so a ban, a block or an erased member can be checked on
// reading. "pictures" is a list of picture ids, left out when there are none.
// A post that was taken out later (api/packed/clean.js) leaves only
// [id, parentId, authorId], so the numbers around it still hold. Its body reads
// as null, and its authorId is 0 when that member was erased.
import { gunzipCapped, gzipBytes } from "../import-readers/upload-format.js";

/** One part's text, about. More would make one page slow to open, less would pack worse. */
export const PART_TEXT_BYTES = 64 * 1024;
/** One pack's text, about: a page unzips a whole pack to read one part. */
export const PACK_TEXT_BYTES = 128 * 1024;
/** Unzipped, at most. One post can be big, so this is far over the two above. */
export const MAX_PACK_TEXT_BYTES = 2 * 1024 * 1024;

const VERSION = 1;
const NEWLINE = 10;
const encoder = new TextEncoder();
const isId = (value) => Number.isSafeInteger(value) && value > 0;

/**
 * Gives a thread's posts their ids and order. Takes posts as { key, parentKey,
 * ... } with the first post first and the rest as they were written; parentKey
 * must be a post before it. Returns new objects with id and parentId.
 */
export function numberThread(posts, firstId) {
  const children = new Map();
  for (const post of posts.slice(1)) {
    const siblings = children.get(post.parentKey);
    if (siblings) siblings.push(post);
    else children.set(post.parentKey, [post]);
  }
  const ordered = [];
  // A stack, not recursion: hostile backups nest as deep as they like.
  const waiting = [{ post: posts[0], parentId: null }];
  while (waiting.length) {
    const { post, parentId } = waiting.pop();
    const id = firstId + ordered.length;
    ordered.push({ ...post, id, parentId });
    for (const child of (children.get(post.key) ?? []).reverse()) waiting.push({ post: child, parentId: id });
  }
  if (ordered.length !== posts.length) throw new Error("a reply in this thread hangs under nothing.");
  return ordered;
}

const postRow = ({ id, parentId, authorId, createdAt, editedAt, body, pictures }) => (body === null ? [id, parentId ?? 0, authorId] :
  [id, parentId ?? 0, authorId, createdAt, editedAt ?? 0, body, ...(pictures?.length ? [pictures] : [])]);

/** How many replies each pair of authors has, counted like thread_reply_tally: [[level, a, b, n], ...]. */
export function tallyOf(replies, rootId, authorOf) {
  const counts = new Map();
  for (const { parentId, authorId } of replies) {
    const key = parentId === rootId ? `1 ${authorId} ${authorId}` : `2 ${authorOf(parentId)} ${authorId}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts].map(([key, n]) => [...key.split(" ").map(Number), n]);
}

/** One line of a pack: any object, and the ids it is about. */
export const lineOf = (first, last, value) => ({ first, last, bytes: encoder.encode(JSON.stringify(value) + "\n") });

/** A part as part(id) of an opened pack gives it, as a line again. */
export function partLine({ root, last, count, active, board, tags, locked, names, posts }) {
  const authors = [...new Set(posts.filter(({ body }) => body !== null).map(({ authorId }) => authorId))];
  return lineOf(posts[0].id, posts.at(-1).id, {
    root, last, count, active, board,
    ...(tags?.length ? { tags } : {}),
    ...(locked ? { locked: 1 } : {}),
    names: Object.fromEntries(authors.map((id) => [id, names[id]])),
    posts: posts.map(postRow),
  });
}

/** { board, tags, locked, active, names: { id: name }, posts } (numbered) as lines ready for a pack. */
export function threadLines(thread) {
  const lines = [];
  const about = { ...thread, root: thread.posts[0].id, last: thread.posts.at(-1).id, count: thread.posts.length };
  let posts = [];
  let size = 0;
  const close = () => {
    if (posts.length) lines.push(partLine({ ...about, posts }));
    posts = [];
    size = 0;
  };
  for (const post of thread.posts) {
    const length = post.body.length + 40;
    if (posts.length && size + length > PART_TEXT_BYTES) close();
    posts.push(post);
    size += length;
  }
  close();
  return lines;
}

/** Lines (in id order) as one pack: { first, last, bytes }. */
export async function packLines(lines) {
  const header = encoder.encode(JSON.stringify({ v: VERSION, parts: lines.map(({ first, last, bytes }) => [first, last, bytes.length]) }) + "\n");
  const text = new Uint8Array(header.length + lines.reduce((sum, { bytes }) => sum + bytes.length, 0));
  text.set(header);
  let at = header.length;
  for (const { bytes } of lines) {
    text.set(bytes, at);
    at += bytes.length;
  }
  return { first: lines[0].first, last: lines.at(-1).last, bytes: await gzipBytes(text) };
}

/** Packs threads as they come, in id order. add(), addLines() and finish() answer the packs that are full. */
export class PackWriter {
  #lines = [];
  #size = 0;
  #most;

  constructor(most = PACK_TEXT_BYTES) {
    this.#most = most;
  }

  add(thread) {
    return this.addLines(threadLines(thread));
  }

  async addLines(lines) {
    const packs = [];
    for (const line of lines) {
      if (this.#lines.length && this.#size + line.bytes.length > this.#most) packs.push(...await this.finish());
      this.#lines.push(line);
      this.#size += line.bytes.length;
    }
    return packs;
  }

  async finish() {
    if (!this.#lines.length) return [];
    const pack = await packLines(this.#lines);
    this.#lines = [];
    this.#size = 0;
    return [pack];
  }
}

const parseJson = (bytes) => JSON.parse(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes));

function readPart({ first, last, value: part }) {
  const posts = part.posts.map(([id, parentId, authorId, createdAt, editedAt, body = null, pictures = []]) => ({
    id, parentId: parentId || null, authorId, createdAt: createdAt ?? null, editedAt: editedAt || null, body, pictures,
  }));
  // A pack may only speak for its own ids, or it could stand in for somebody else's post.
  const isSound = posts.length === last - first + 1 && isId(part.root) && part.root <= first && part.last >= last &&
    posts.every((post, index) => post.id === first + index && (post.body === null || (typeof post.body === "string" && isId(post.authorId))) && post.pictures.every(isId) &&
      (post.id === part.root ? post.parentId === null : post.parentId >= part.root && post.parentId < post.id));
  if (!isSound) throw new Error("this pack is damaged.");
  return { root: part.root, last: part.last, count: part.count, active: part.active, board: part.board, tags: part.tags ?? [], locked: part.locked === 1, names: part.names, posts };
}

/**
 * An opened pack, whatever its lines hold: parts lists their [first, last] ids,
 * line(id) answers { first, last, value } of the one with that id, or null, and
 * raw(id) the same line unread, ready for packLines.
 */
export async function openLines(bytes) {
  const text = await gunzipCapped(bytes, MAX_PACK_TEXT_BYTES);
  if (!text) throw new Error("this pack is damaged.");
  const headerEnd = text.indexOf(NEWLINE);
  const header = parseJson(text.subarray(0, headerEnd));
  if (header.v !== VERSION) throw new Error(`this pack is version ${header.v}, and this forum reads version ${VERSION}.`);
  const parts = [];
  let start = headerEnd + 1;
  for (const [first, last, length] of header.parts) {
    parts.push({ first, last, start, end: start + length });
    start += length;
  }
  if (start !== text.length) throw new Error("this pack is damaged.");
  const find = (id) => parts.find(({ first, last }) => first <= id && id <= last);
  return {
    parts: parts.map(({ first, last }) => [first, last]),
    raw(id) {
      const { first, last, start, end } = find(id);
      return { first, last, bytes: text.subarray(start, end) };
    },
    line(id) {
      const found = find(id);
      return found ? { first: found.first, last: found.last, value: parseJson(text.subarray(found.start, found.end)) } : null;
    },
  };
}

/** An opened pack of threads: part(id) reads the part with that post, null without. */
export async function openPack(bytes) {
  const pack = await openLines(bytes);
  return {
    parts: pack.parts,
    raw: pack.raw,
    part(id) {
      const line = pack.line(id);
      return line && readPart(line);
    },
  };
}
