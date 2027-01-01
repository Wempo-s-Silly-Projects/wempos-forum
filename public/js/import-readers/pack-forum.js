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

// An old forum -> packs (../shared/thread-pack.js), in the owner's browser or
// in `pnpm import:run`. A reader's batches go in, and rows for the packed_*
// tables (migration 0162) come out, ready to be stored as they are.
//
// It takes two rounds. First everything is read and counted, so the server can
// give out one unbroken block of ids. Then every topic is put together and
// packed. The same backup gives the same rows, so an upload that broke off can
// simply run again.
//
// The forum has three levels (topic, reply, reply to a reply), so an answer to
// something deeper goes beside it with a line quoting it. The same rules as
// api/import/write-posts.js, which writes ordinary posts.
import { pictureKey, pictureValue, placeValue } from "../shared/old-pages.js";
import { KeyMap, listRows, valueRows } from "../shared/packed-rows.js";
import { lineOf, numberThread, PackWriter, tallyOf } from "../shared/thread-pack.js";
import { runsOf } from "../shared/topic-order.js";
import { composeBody, quoteLine } from "./compose.js";
import { BACKUP_FILE_PREFIX } from "./discourse.js";
import { MAX_PICTURES_PER_POST, PictureLines } from "./pack-pictures.js";
import { plainUsername, usernameCandidate, withSuffix } from "./names.js";
import { TopicPiles } from "./topic-piles.js";
import { gzipBytes } from "./upload-format.js";

export const FORMER_MEMBER = "~former-member";
/** One post's text, at most. More wouldn't fit in a database value. */
const MAX_BODY_CHARS = 700_000;
const EXCERPT_CHARS = 400;
const MISSING_PER_ROW = 5000;
const NAMES_PER_QUESTION = 2000;
/** Packs come out 5 to 15% smaller than the piles (forums of made-up posts, 2026-12-31). A bit too much is better than too little. */
const PACKED_SHARE = 0.95;
/** A profile shows five; a few more, because some may wake up or go. */
const TOPICS_PER_MEMBER = 10;
const TOO_BIG_DETAIL = "post too big to upload";

const toHex = (bytes) => bytes.toHex?.() ?? Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
const seconds = (value) => (Number.isSafeInteger(value) && value >= 0 ? value : null);

/** The start of a post for a list. A spoiler is never cut in half, or its start would show. */
export function excerptOf(body) {
  if (body.length <= EXCERPT_CHARS) return body;
  let end = body.lastIndexOf(" ", EXCERPT_CHARS);
  if (end < EXCERPT_CHARS / 2) end = EXCERPT_CHARS;
  const cut = body.slice(0, end);
  const isInSpoiler = cut.split("||").length % 2 === 0;
  return (isInSpoiler ? cut.slice(0, cut.lastIndexOf("||")) : cut).toWellFormed().trimEnd() + "…";
}

/** Members and the names they get here. */
class Members {
  byOldId = new Map(); // old id -> its place in `list`
  list = [];

  add({ sourceId, displayName, sourceUsername, handle, joinedAt, isBot, anonymise, passwordHash }) {
    const id = String(sourceId);
    if (this.byOldId.has(id)) return;
    if (anonymise) {
      this.byOldId.set(id, this.#former());
      return;
    }
    this.byOldId.set(id, this.list.length);
    this.list.push({
      oldId: id, base: plainUsername(displayName, sourceUsername), logins: [sourceUsername, displayName].filter(Boolean), ...(handle ? { handle } : {}),
      joinedAt: seconds(joinedAt) || null, isBot: isBot === true, ...(passwordHash ? { passwordHash } : {}), posts: 0, topics: [],
    });
  }

  #former() {
    if (!this.byOldId.has(FORMER_MEMBER)) {
      this.byOldId.set(FORMER_MEMBER, this.list.length);
      this.list.push({ oldId: FORMER_MEMBER, base: "former_member", logins: [], joinedAt: null, isBot: true, posts: 0, topics: [] });
    }
    return this.byOldId.get(FORMER_MEMBER);
  }

  /** Gives everyone a free name. `askNames(names)` answers the ones that can't be had. */
  async name(askNames) {
    const used = new Set();
    const tries = new Map(); // base -> the last number tried, so 5,000 people called "guest" don't count from 1 each
    const next = (member) => {
      const key = member.base.toLowerCase();
      for (let attempt = (tries.get(key) ?? 0) + 1; ; attempt += 1) {
        const name = usernameCandidate(member.base, attempt);
        if (used.has(name.toLowerCase())) continue;
        tries.set(key, attempt);
        used.add(name.toLowerCase());
        return { ...member, name };
      }
    };
    this.list = this.list.map(next);
    for (let at = 0; at < this.list.length; at += NAMES_PER_QUESTION) {
      let waiting = Array.from({ length: Math.min(NAMES_PER_QUESTION, this.list.length - at) }, (_, n) => at + n);
      while (waiting.length) {
        const refused = new Set(await askNames(waiting.map((index) => this.list[index].name)));
        waiting = waiting.filter((index) => refused.has(this.list[index].name));
        for (const index of waiting) {
          const member = this.list[index];
          this.list[index] = next(member.base.endsWith("_old") ? member : { ...member, base: withSuffix(member.base, "_old") });
        }
      }
    }
  }
}

/** One topic's posts, each with its text and what it hangs under: { posts, missing, away }. */
export function composeThread(posts, { nameOf, placeName }) {
  const placed = new Map();
  const out = [];
  const missing = [];
  const away = []; // answers to a post that isn't in this topic
  const lost = (post, reason, detail = "") => missing.push({ kind: "post", reason, sourceId: String(post.sourceId), place: placeName(post), detail });
  for (const post of posts) {
    const key = String(post.sourceId);
    if (placed.has(key)) continue;
    const author = nameOf(post);
    if (author === null) { lost(post, "unsupported", "author not imported"); continue; }
    const root = out[0];
    const target = root && post.replyToId ? placed.get(String(post.replyToId)) : undefined;
    if (root && post.replyToId && !target && post.replyToId !== post.topicId) away.push({ post, to: String(post.replyToId) });
    const isDeep = target?.depth === 2;
    const body = composeBody(post, isDeep ? quoteLine(target) : "", post.images?.length > 0);
    if (body === null) { lost(post, "empty_message"); continue; }
    if (body.length > MAX_BODY_CHARS) { lost(post, "unsupported", TOO_BIG_DETAIL); continue; }
    let parentKey = root?.key ?? null;
    if (target && target.depth > 0) parentKey = isDeep ? target.parentKey : String(post.replyToId);
    placed.set(key, { author, body, parentKey, depth: root ? (parentKey === root.key ? 1 : 2) : 0 });
    out.push({ key, parentKey, body, post });
  }
  return { posts: out, missing, away };
}

/** Where this topic's posts stood on the old forum (topic-order.js). Everyone saw the ones that stayed behind in here. */
function oldOrder(read, posts, holes = []) {
  const here = new Map(posts.map(({ key, id }) => [key, id - posts[0].id]));
  const known = new Map(read.map(({ sourceId, createdAt, position, order }) => [String(sourceId), { key: String(sourceId), createdAt: seconds(createdAt) ?? 0, position, order }]));
  const { key: first } = posts[0];
  const all = [known.get(first), ...[...known.values()].filter(({ key }) => key !== first), ...holes.filter(({ key }) => !known.has(key))];
  return runsOf(all, (key) => here.get(key));
}

const extraPictures = (images, place) => images.slice(MAX_PICTURES_PER_POST).map(({ sourceId }) => ({
  kind: "image", reason: "unsupported", sourceId: String(sourceId ?? ""), place, detail: `more than ${MAX_PICTURES_PER_POST} pictures in one post`,
}));

/** Where a picture stood on the old forum: its address, or its number. */
function pictureName({ sourceId, url }) {
  const path = url.startsWith(BACKUP_FILE_PREFIX) ? `/${url.slice(BACKUP_FILE_PREFIX.length)}` : URL.parse(url)?.pathname ?? "";
  let plain = path;
  try { plain = decodeURIComponent(path); } catch { /* a name with a bare % in it is what it is */ }
  return pictureKey(plain) ?? (/^\d{1,15}$/.test(sourceId ?? "") ? String(sourceId) : null);
}

/** A list page takes cards from all over the forum and opens every pack one is in, so these stay small. */
const CARDS_TEXT_BYTES = 16 * 1024;

/** Collects rows for one table and sends them in requests of a good size. */
class RowSender {
  static LIMIT = 1_700_000;
  // The server seals each of these, which takes it four times as long.
  static LIMITS = { secrets: 400_000 };
  #rows = new Map();
  #going = new Set();
  #failure = null;
  #send;
  #width;

  constructor(send, width) {
    this.#send = send;
    this.#width = width;
  }

  async add(table, row) {
    const waiting = this.#rows.get(table) ?? { rows: [], size: 0 };
    const text = JSON.stringify(row);
    if (waiting.rows.length && waiting.size + text.length > (RowSender.LIMITS[table] ?? RowSender.LIMIT)) await this.#put(table, waiting);
    waiting.rows.push(text);
    waiting.size += text.length + 1;
    this.#rows.set(table, waiting);
  }

  async #put(table, waiting) {
    const body = `[${waiting.rows.join(",")}]`;
    waiting.rows = [];
    waiting.size = 0;
    while (this.#going.size >= this.#width) await Promise.race(this.#going);
    this.#stopIfFailed();
    // Nobody may be waiting when a request fails, so the first failure is kept.
    const going = this.#send(table, body).catch((error) => { this.#failure ??= { error }; }).finally(() => this.#going.delete(going));
    this.#going.add(going);
  }

  #stopIfFailed() {
    if (this.#failure) throw this.#failure.error;
  }

  async finish() {
    for (const [table, waiting] of this.#rows) if (waiting.rows.length) await this.#put(table, waiting);
    await Promise.all(this.#going);
    this.#stopIfFailed();
  }
}

/** Reads a backup to its end. Answers what the second round needs. */
export async function readForum(batches, onProgress = () => {}) {
  const forum = { members: new Members(), places: new Map(), piles: new TopicPiles(), missing: [], images: 0, holes: new Map(), perPage: null };
  for await (const batch of batches) {
    for (const place of batch.places) if (!forum.places.has(place.sourceId)) forum.places.set(place.sourceId, place);
    for (const member of batch.members) forum.members.add(member);
    forum.missing.push(...batch.missing);
    for (const { topic, sourceId, createdAt } of batch.holes ?? []) {
      if (!forum.holes.has(topic)) forum.holes.set(topic, []);
      forum.holes.get(topic).push({ key: String(sourceId), createdAt });
    }
    forum.perPage ??= batch.perPage ?? null;
    for (const post of batch.posts) {
      forum.images += post.images?.length ?? 0;
      await forum.piles.add(post);
    }
    onProgress({ step: "read", posts: forum.piles.posts, members: forum.members.list.length, missing: forum.missing.length });
  }
  return forum;
}

/**
 * Packs a forum that was read. `server` is { names(names), reserve({ posts,
 * members, places, bytes }), rows(table, jsonText), files?(paths) }, where files sends
 * the pictures inside the backup and answers where they are (pack-pictures.js). Answers the counts, and the ids
 * of pinned topics.
 */
export async function packForum(forum, server, { onProgress = () => {}, now = Math.floor(Date.now() / 1000), width = 4 } = {}) {
  const { members, piles } = forum;
  await members.name((names) => server.names(names));
  const total = piles.posts;
  const { firstPost, firstMember, places } = await server.reserve({
    posts: total, members: members.list.length, places: [...forum.places.values()], bytes: Math.round(piles.bytes * PACKED_SHARE),
  });
  const rows = new RowSender((table, body) => server.rows(table, body), width);
  const sendPacks = async (table, packs) => {
    for await (const { first, last, bytes } of packs) await rows.add(table, [first, last, toHex(bytes)]);
  };
  const [threads, cards] = [new PackWriter(), new PackWriter(CARDS_TEXT_BYTES)];
  const links = { post: new KeyMap(), topic: new KeyMap(), member: new KeyMap(), place: new KeyMap(), file: new KeyMap() };
  const orders = []; // [old topic, runs], of the topics that aren't in the old order here
  const lists = new Map();
  const put = (scope, entry) => {
    if (lists.has(scope)) lists.get(scope).push(entry);
    else lists.set(scope, [entry]);
  };
  // Every list twice: by last activity, and by id for "newest".
  const listed = (scope, id, at) => {
    put(scope, { id, at });
    put(`new:${scope}`, { id, at: 0 });
  };
  const missing = [...forum.missing];
  const away = [];
  const pinned = [];
  const pictures = new PictureLines();
  const placeName = (post) => forum.places.get(String(post.placeId))?.name;
  const memberIndex = (post) => members.byOldId.get(String(post.authorId));
  const nameOf = (post) => members.list[memberIndex(post)]?.name ?? null;
  let nextId = firstPost;
  let topics = 0;

  for await (const read of piles.threads()) {
    const thread = composeThread(read, { nameOf, placeName });
    missing.push(...thread.missing);
    away.push(...thread.away);
    if (!thread.posts.length) continue;
    const source = thread.posts[0].post;
    const place = places[String(source.placeId)] ?? { board: "general", tagId: null };
    const names = {};
    const numbered = numberThread(thread.posts.map(({ key, parentKey, body, post }) => {
      const index = memberIndex(post);
      const authorId = firstMember + index;
      members.list[index].posts += 1;
      names[authorId] = members.list[index].name;
      const createdAt = seconds(post.createdAt) ?? now;
      return { key, parentKey, body, authorId, createdAt, editedAt: post.editedAt ? seconds(post.editedAt) : null, images: post.images, oldNames: post.sourceAliases ?? [] };
    }), nextId);
    const posts = [];
    for (const { images, oldNames, ...post } of numbered) {
      for (const name of oldNames) links.post.add(name, post.id);
      for (const [index, image] of (images ?? []).slice(0, MAX_PICTURES_PER_POST).entries()) {
        const name = pictureName(image);
        if (name) links.file.add(name, pictureValue(post.id, index));
      }
      if (images?.length > MAX_PICTURES_PER_POST) missing.push(...extraPictures(images, placeName(source)));
      posts.push({ ...post, pictures: await pictures.add(post, nextId, images) });
    }
    nextId += posts.length;
    topics += 1;
    const [root] = posts;
    const tags = place.tagId ? [place.tagId] : [];
    const started = members.list[root.authorId - firstMember].topics;
    started.push(root.id);
    if (started.length > TOPICS_PER_MEMBER) started.shift();
    const authors = new Map(posts.map(({ id, authorId }) => [id, authorId]));
    const active = posts.reduce((newest, { createdAt }) => Math.max(newest, createdAt), 0);
    const about = { board: place.board, tags, ...(source.locked ? { locked: true } : {}) };
    await sendPacks("threads", await threads.add({ ...about, active, names, posts }));
    await sendPacks("cards", await cards.addLines([lineOf(root.id, posts.at(-1).id, {
      ...about, author: root.authorId, name: names[root.authorId], at: root.createdAt, edited: root.editedAt ?? 0, active,
      body: excerptOf(root.body), tally: tallyOf(posts.slice(1), root.id, (id) => authors.get(id)),
    })]));
    for (const { key, id } of posts) links.post.add(key, id);
    const oldNames = [...new Set([source.sourceTopicId, ...(source.sourceTopicAliases ?? [])].filter(Boolean).map(String))];
    const runs = oldNames.length ? oldOrder(read, posts, forum.holes.get(oldNames[0])) : null;
    for (const name of oldNames) {
      links.topic.add(name, root.id);
      if (runs) orders.push([name, runs]);
    }
    for (const scope of ["all", `board:${place.board}`, ...tags.map((tag) => `tag:${tag}`)]) listed(scope, root.id, active);
    if (source.pinned) pinned.push(root.id);
    onProgress({ step: "pack", posts: nextId - firstPost, total, members: members.list.length, missing: missing.length });
  }
  await sendPacks("threads", await threads.finish());
  await sendPacks("cards", await cards.finish());

  links.post.sort();
  for (const { post, to } of away) {
    if (links.post.has(to)) continue; // it answered a post in another topic, and says so itself
    missing.push({ kind: "other", reason: "reply_target_missing", sourceId: String(post.sourceId), place: placeName(post), detail: `answered ${to.slice(0, 60)}` });
  }
  const [people, secrets, logins] = [new PackWriter(), new PackWriter(), new KeyMap()];
  for (const [index, member] of members.list.entries()) {
    const id = firstMember + index;
    if (member.oldId !== FORMER_MEMBER) links.member.add(member.oldId, id);
    if (member.handle) logins.add(`/${member.handle.normalize("NFC").trim().toLowerCase()}`, id);
    await sendPacks("members", await people.addLines([lineOf(id, id, {
      name: member.name, joined: member.joinedAt ?? now, posts: member.posts, ...(member.isBot ? { bot: 1 } : {}),
      ...(member.topics.length ? { topics: member.topics.toReversed() } : {}),
    })]));
    for (const login of new Set([member.name, ...member.logins].map((name) => name.normalize("NFC").trim().toLowerCase()))) logins.add(`@${login}`, id);
    if (member.passwordHash && !member.isBot) await sendPacks("secrets", await secrets.addLines([lineOf(id, id, member.passwordHash)]));
  }
  await sendPacks("members", await people.finish());
  await sendPacks("secrets", await secrets.finish());
  for (const [oldId, { slugs = [] }] of forum.places) {
    if (!places[oldId]) continue;
    for (const name of [oldId, ...slugs.map((slug) => `slug:${slug.toLowerCase()}`)]) links.place.add(name, placeValue(places[oldId]));
  }
  for await (const { firstKey, bytes } of logins.rows()) await rows.add("names", [firstKey, toHex(bytes)]);
  for (const [kind, map] of Object.entries(links)) for await (const { firstKey, bytes } of map.rows()) await rows.add("links", [kind, firstKey, toHex(bytes)]);
  for (const [kind, entries] of [["order", orders], ["about", forum.perPage ? [["perPage", forum.perPage]] : []]]) {
    for await (const { firstKey, bytes } of valueRows(entries)) await rows.add("links", [kind, firstKey, toHex(bytes)]);
  }
  for (const [scope, entries] of lists) for await (const { lowAt, lowId, bytes } of listRows(entries)) await rows.add("lists", [scope, lowAt, lowId, toHex(bytes)]);
  for (let at = 0; at < missing.length; at += MISSING_PER_ROW) {
    const lines = missing.slice(at, at + MISSING_PER_ROW).map((item) => JSON.stringify(item)).join("\n");
    await rows.add("missing", [at / MISSING_PER_ROW + 1, toHex(await gzipBytes(new TextEncoder().encode(lines)))]);
  }
  const sent = pictures.paths.size && server.files ? await server.files(pictures.paths) : new Map();
  await sendPacks("pictures", pictures.packs(sent));
  await rows.finish();
  const reasons = {};
  for (const { reason } of missing) reasons[reason] = (reasons[reason] ?? 0) + 1;
  return {
    pinned, pictures: pictures.count,
    summary: { posts: nextId - firstPost, topics, members: members.list.length, places: forum.places.size, images: forum.images, missing: reasons },
  };
}

