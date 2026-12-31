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

// NodeBB backup (MongoDB, Postgres or Redis; nodebb-dump.js) -> bundle batches.
// Not to be confused with api/import/nodebb/, which reads a live NodeBB over
// its web address. The file is read twice:
//   pass 1: users, categories, topics, the guests' rights and what waits for
//           approval, into maps
//   pass 2: posts, each one out as exactly one ImportPost or one MissingItem
//           of kind 'post'. No database keeps them in the order they were
//           written, so they are put in piles by topic first and sorted there.
//
// What maps where:
//   category:N -> ImportPlace, its parent's name as `category`. Only those a
//   guest could open: "guests" must be in the groups cid:N:privileges:groups:
//   find, read and topics:read, none of the three may be in
//   cid:N:privilegeMask, and the category may not be switched off. NodeBB asks
//   only the category itself; here a parent that guests couldn't find or read
//   closes the ones below it too, so a mistake leaves a post out, not in.
//   topic:N pinned (unless that ran out) -> pinned, locked -> closed. deleted
//   or scheduled -> its posts are missing, "topic hidden on old forum".
//   post:N deleted -> missing. toPid -> replyToId. uid 0 -> a guest, by the
//   name on the post if the forum showed those.
//   post:https://... (an answer from the fediverse) -> missing: its author
//   was never a member there.
//   post:queue -> one missing item each. message:N (chats) -> one line.
//   Pictures in /assets/uploads -> images from <oldSiteUrl>, unless the forum
//   kept uploads for members ("privateUploads").
//   password + password:shaWrapped -> passwordHash, but not for a member who
//   is banned ("banned" 1 or in users:banned, until "banned:expire", in
//   milliseconds; 0 is for good), unless the group "banned-users" was given the
//   right to sign in ("local:login"). Who waited for approval wasn't a member
//   yet and never comes.
//
// Rules from NodeBB's own code, read 2026-12-31 (GPL-3.0, nothing copied):
//   https://github.com/NodeBB/NodeBB/blob/master/src/privileges/helpers.js
//   https://github.com/NodeBB/NodeBB/blob/master/src/controllers/topics.js
//   https://github.com/NodeBB/NodeBB/blob/master/src/topics/scheduled.js
//   https://github.com/NodeBB/NodeBB/blob/master/src/middleware/uploads.js
//   https://github.com/NodeBB/NodeBB/blob/master/src/password.js
//   https://github.com/NodeBB/NodeBB/blob/master/src/user/bans.js
//   https://github.com/NodeBB/NodeBB/blob/master/src/controllers/authentication.js
import { saysHidden } from "./addon-marks.js";
import {
  attachmentParts, Batcher, clockOf, DEFAULT_BATCH_SIZE, guestId, HIDDEN_DETAIL, isStillOn, markupMissing, MemberBook, num, shutOut, siteBase, str, TOPIC_GONE_DETAIL,
  TOPIC_HIDDEN_DETAIL, TopicOrderer,
} from "./common.js";
import { nodebbRecords } from "./nodebb-dump.js";
import { asAttachment, convertNodebbText, ownUpload } from "./nodebb-markup.js";
import { withPasswordHash } from "./password-schemes.js";
import { ClosedBoards, closedBoardItem, closedPostItem, listPrivateMessages } from "./privacy.js";
import { TopicPiles } from "./topic-piles.js";

const GUESTS = "guests";
const PARENT_RIGHTS = ["find", "read"];
const RIGHTS = [...PARENT_RIGHTS, "topics:read"];
const RIGHT_KEY = /^group:cid:(\d+):privileges:groups:(find|read|topics:read):members$/;
const MASK_KEY = /^cid:(\d+):privilegeMask$/;
const OBJECT_KEY = /^(user|category|topic|message):(\d+)$/;
const THUMBS_KEY = /^topic:(\d+):thumbs$/;
const POST_KEY = /^post:(\d+|https?:\/\/.+)$/;
const BANNED = "users:banned";
const MAY_SIGN_IN = "group:cid:0:privileges:groups:local:login:members";
const BANNED_GROUP = "banned-users";
const SINGLE_KEYS = new Set(["config", "plugins:active", "topics:scheduled", "post:queue", BANNED, MAY_SIGN_IN]);
const isPass1 = (key) => SINGLE_KEYS.has(key) || [OBJECT_KEY, RIGHT_KEY, MASK_KEY, THUMBS_KEY].some((pattern) => pattern.test(key));
const isPost = (key) => POST_KEY.test(key);

/** Fields of NodeBB's own that the reader judges itself. */
const OWN_FIELDS = new Set(["deleted", "scheduled", "disabled"]);
const NEWS_NAME = /announce|news|updates/i;
const FORMER_USER = "deleted";
const WAITING_DETAIL = "waiting for approval on old forum";
export const FEDIVERSE_DETAIL = "written on another server (fediverse)";
export const MEMBERS_FILE_DETAIL = "only members could open uploads";
const TITLE_CHARS = 200;

/** A new topic or post has no "deleted" at all, and one that is or was in the
 *  bin has 0 or 1 there, with "deleterUid" while it's in (src/topics/delete.js,
 *  src/posts/delete.js). A new category always gets "disabled"
 *  and "parentCid", a new topic its "timestamp" (src/categories/create.js,
 *  src/topics/create.js; all https://github.com/NodeBB/NodeBB, read
 *  2026-12-31). Anything else is a hole in the backup: not for visitors. */
const isBinned = (fields) => isOn(fields.deleted) || fields.deleted === null || (fields.deleted === undefined && num(fields.deleterUid) > 0);
const isGone = (value) => value === undefined || value === null;
const isShut = ({ disabled, parentCid }) => isGone(disabled) || isGone(parentCid) || isOn(disabled);
const isOn = (value) => value === true || num(value) === 1;
const seconds = (ms) => Math.max(0, Math.floor(num(ms) / 1000));

function emptyCollected() {
  return {
    users: new Map(), banned: new Set(), banEnds: new Map(), bannedMayIn: false, categories: new Map(), topics: new Map(), rights: new Set(), masked: new Set(), hasRights: false, scheduled: new Set(),
    queue: [], plugins: null, config: {}, thumbs: new Map(), privateMessages: 0,
  };
}

const addThumb = (c, tid, path) => c.thumbs.set(tid, (c.thumbs.get(tid) ?? new Set()).add(path));

/** topic.thumbs is a JSON list; before NodeBB 4 the paths were a sorted set. */
function topicThumbs(json) {
  try {
    const list = JSON.parse(str(json) || "[]");
    return Array.isArray(list) ? list.filter((path) => typeof path === "string") : [];
  } catch {
    return [];
  }
}

function collectObject(c, kind, id, fields) {
  if (kind === "user") {
    const name = str(fields.username);
    const slug = str(fields.userslug);
    const joinedAt = seconds(fields.joindate);
    const isWrapped = isOn(fields["password:shaWrapped"]);
    if (name === "") return;
    if (isOn(fields.banned)) c.banned.add(id);
    c.banEnds.set(id, seconds(fields["banned:expire"]));
    c.users.set(id, {
      sourceId: id, displayName: name, sourceUsername: name, ...(slug ? { handle: slug } : {}), ...(joinedAt > 0 ? { joinedAt } : {}),
      ...withPasswordHash(str(fields.password), "nodebb", isWrapped ? {} : { scheme: "bcrypt" }),
    });
  } else if (kind === "category") {
    c.categories.set(id, {
      id, name: str(fields.name), parentId: str(fields.parentCid), shut: isShut(fields) || saysHidden(fields, OWN_FIELDS), isLink: str(fields.link).trim() !== "",
    });
  } else if (kind === "topic") {
    const pinEnds = num(fields.pinExpiry);
    c.topics.set(id, {
      id, cid: str(fields.cid), title: str(fields.title), slug: str(fields.slug), mainPid: str(fields.mainPid), startsAt: num(fields.timestamp),
      pinned: isOn(fields.pinned) && (pinEnds <= 0 || pinEnds > Date.now()), locked: isOn(fields.locked),
      hidden: isBinned(fields) || isOn(fields.scheduled) || fields.scheduled === null || isGone(fields.timestamp) || saysHidden(fields, OWN_FIELDS),
    });
    for (const path of topicThumbs(fields.thumbs)) addThumb(c, id, path);
  } else c.privateMessages += 1;
}

function collect(c, { key, fields, member }) {
  if (fields !== undefined) {
    if (key === "config") c.config = fields;
    const [, kind, id] = OBJECT_KEY.exec(key) ?? [];
    if (kind) collectObject(c, kind, id, fields);
    return;
  }
  const right = RIGHT_KEY.exec(key);
  const mask = MASK_KEY.exec(key);
  const thumbs = THUMBS_KEY.exec(key);
  if (right) {
    c.hasRights = true;
    if (member === GUESTS) c.rights.add(`${right[1]}:${right[2]}`);
  } else if (mask) c.masked.add(`${mask[1]}:${member}`);
  else if (thumbs) addThumb(c, thumbs[1], member);
  else if (key === "plugins:active") (c.plugins ??= []).push({ id: member, name: member });
  else if (key === "topics:scheduled") c.scheduled.add(member);
  else if (key === "post:queue") c.queue.push(member);
  else if (key === BANNED) c.banned.add(member);
  else if (key === MAY_SIGN_IN && member === BANNED_GROUP) c.bannedMayIn = true;
}

/** A server can hold several databases; exactly one of them may be a NodeBB. */
async function firstPass(reopen) {
  const buckets = new Map();
  for await (const record of nodebbRecords(reopen, isPass1)) {
    let c = buckets.get(record.db);
    if (!c) {
      c = emptyCollected();
      buckets.set(record.db, c);
    }
    collect(c, record);
  }
  const found = [...buckets].filter(([, c]) => c.categories.size > 0 && c.topics.size > 0);
  if (found.length === 0) throw new Error("This backup has no NodeBB categories and topics in it. Is it the right database?");
  if (found.length > 1) throw new Error("This backup holds more than one NodeBB. Back up only the one you want to bring over.");
  const [[db, data]] = found;
  if (!data.hasRights) {
    throw new Error("This backup leaves out NodeBB's group members (group:cid:...:members), so private categories can't be told from public ones. Back up the whole database and try again.");
  }
  return { db, data };
}

class Places {
  sent = new Map();
  categories;
  closed;

  constructor({ categories, rights, masked }) {
    this.categories = categories;
    const canRead = (id, asParent) => !categories.get(id).shut
      && (asParent ? PARENT_RIGHTS : RIGHTS).every((right) => rights.has(`${id}:${right}`) && !masked.has(`${id}:${right}`));
    this.closed = new ClosedBoards(categories, canRead);
  }

  name(id) {
    return this.categories.get(id)?.name || `Category ${id}`;
  }

  /** Open ones up front, so empty ones still show; closed ones are listed. */
  all(out) {
    for (const { id, isLink } of this.categories.values()) {
      if (this.closed.has(id)) out.missing(closedBoardItem(id, this.name(id)));
      else if (!isLink) this.use(id, out);
    }
  }

  use(id, out) {
    const known = this.sent.get(id);
    if (known) return known;
    const name = this.name(id);
    const { parentId } = this.categories.get(id);
    const place = {
      sourceId: id, name, kind: NEWS_NAME.test(name) ? "announcements" : "forum",
      ...(this.categories.has(parentId) ? { category: this.name(parentId) } : {}),
    };
    this.sent.set(id, place);
    out.place(place);
    return place;
  }
}

const startExtras = (topic) => ({
  ...(topic.pinned ? { pinned: true } : {}), ...(topic.locked ? { locked: true } : {}),
  oldPaths: [...(topic.slug !== "" ? [`/topic/${topic.slug}`] : []), `/topic/${topic.id}`],
});

/** Pictures of the forum's own, or a line for each when guests couldn't open them. */
function pictureParts(attachments, id, place, { config }) {
  if (!isOn(config.privateUploads)) return attachmentParts(attachments, id, place);
  const closed = str(config.privateUploadsExtensions).toLowerCase().split(",").map((ext) => ext.trim()).filter(Boolean);
  const isClosed = ({ filename }) => closed.length === 0 || !filename.includes(".") || closed.includes(filename.toLowerCase().split(".").pop());
  const { images, missing } = attachmentParts(attachments.filter((file) => !isClosed(file)), id, place);
  const kept = attachments.filter(isClosed).map(({ filename }) => ({
    kind: "file", reason: "private_place", sourceId: id, place, detail: `${filename} (${MEMBERS_FILE_DETAIL})`,
  }));
  return { images, missing: [...missing, ...kept] };
}

function authorOf(fields, { data, members, out }) {
  const uid = str(fields.uid);
  if (uid === "0" || uid === "") {
    const name = isOn(data.config.allowGuestHandles) ? str(fields.handle) : "";
    return members.use(guestId(name), name || "Guest", out);
  }
  return data.users.has(uid) ? members.use(uid, "", out) : members.use(FORMER_USER, "former member", out);
}

/** The post, on its topic's pile; or a line saying why it stays behind. */
function convertPost(id, fields, ctx) {
  const { data, places, out, base } = ctx;
  const topic = data.topics.get(str(fields.tid));
  const lost = (reason, detail, place) => {
    out.missing({ kind: "post", reason, sourceId: id, ...(place ? { place } : {}), ...(detail ? { detail } : {}) });
    return null;
  };
  if (!topic) return lost("unsupported", TOPIC_GONE_DETAIL);
  if (places.closed.has(topic.cid)) {
    out.missing(closedPostItem(id, data.categories.get(topic.cid)?.name));
    return null;
  }
  const place = places.use(topic.cid, out);
  if (topic.hidden || data.scheduled.has(topic.id) || topic.startsAt > Date.now()) return lost("unsupported", TOPIC_HIDDEN_DETAIL, place.name);
  if (isBinned(fields) || saysHidden(fields, OWN_FIELDS)) return lost("unsupported", HIDDEN_DETAIL, place.name);
  if (!/^\d+$/.test(id)) return lost("unsupported", FEDIVERSE_DETAIL, place.name);
  const isMain = id === topic.mainPid;
  const rendered = convertNodebbText(str(fields.sourceContent) || str(fields.content), base);
  if (data.thumbs.has(topic.id)) for (const file of rendered.attachments) ctx.inPosts.add(`${topic.id}:${file.id}`);
  const { images, missing } = pictureParts(rendered.attachments, id, place.name, data);
  for (const item of [...missing, ...markupMissing({ ...rendered, embeds: [] }, id, place.name)]) out.missing(item);
  if (rendered.text === "" && images.length === 0 && !isMain) {
    out.hole(topic.id, id, seconds(fields.timestamp));
    return lost("empty_message", "", place.name);
  }
  const editedAt = seconds(fields.edited);
  const toPid = str(fields.toPid);
  return {
    sourceId: id, placeId: place.sourceId, authorId: authorOf(fields, ctx), createdAt: seconds(fields.timestamp), body: rendered.text,
    topicId: topic.id, images, oldPaths: [`/post/${id}`],
    ...(editedAt > 0 ? { editedAt } : {}),
    ...(/^[1-9]\d*$/.test(toPid) && toPid !== id && toPid !== topic.mainPid && !isMain ? { replyToId: toPid } : {}),
  };
}

/** The pictures set for the topic itself go on the post it starts with, unless a post has them. */
function withThumbs(first, topic, { data, places, out, base, inPosts }) {
  const place = places.name(topic.cid);
  const files = [];
  for (const path of data.thumbs.get(topic.id) ?? []) {
    const isElsewhere = /^https?:\/\//i.test(path);
    const target = isElsewhere || path.includes("/uploads/") ? path : `/assets/uploads/${path.replace(/^\/+/, "")}`;
    const upload = ownUpload(target, base);
    if (!upload) out.missing({ kind: "image", reason: "unsupported", sourceId: first.sourceId, place, detail: path.slice(0, TITLE_CHARS) });
    else if (!inPosts.has(`${topic.id}:${upload.path}`)) files.push(asAttachment(upload));
  }
  if (files.length === 0) return first;
  const { images, missing } = pictureParts(files, first.sourceId, place, data);
  for (const item of missing) out.missing(item);
  return { ...first, images: [...first.images, ...images] };
}

/** Stream a NodeBB backup as bundle batches. */
export async function* readNodebb(reopen, options = {}) {
  const { db, data } = await firstPass(reopen);
  options.onAddons?.(data.plugins);
  const out = new Batcher(options.batchSize ?? DEFAULT_BATCH_SIZE);
  out.perPage(data.config.postsPerPage);
  const members = new MemberBook();
  const now = clockOf(options);
  const isOut = (id) => !data.bannedMayIn && data.banned.has(id) && isStillOn(data.banEnds.get(id), now);
  for (const [id, member] of data.users) members.add(isOut(id) ? shutOut(member) : member);
  const places = new Places(data);
  places.all(out);
  listPrivateMessages(data.privateMessages, out);
  for (const id of data.queue) out.missing({ kind: "other", reason: "unsupported", sourceId: `queued:${id}`, detail: WAITING_DETAIL });
  const ctx = { data, members, places, out, base: siteBase(options.oldSiteUrl), inPosts: new Set() };

  const piles = new TopicPiles();
  for await (const record of nodebbRecords(reopen, isPost)) {
    if (record.db !== db || record.fields === undefined) continue;
    const post = convertPost(POST_KEY.exec(record.key)[1], record.fields, ctx);
    if (post) await piles.add(post);
  }
  for await (const unsorted of piles.threads()) {
    const topic = data.topics.get(unsorted[0].topicId);
    const isMain = (post) => post.sourceId === topic.mainPid;
    const posts = unsorted.sort((a, b) => isMain(b) - isMain(a) || a.createdAt - b.createdAt || Number(a.sourceId) - Number(b.sourceId))
      .map((post) => ({ ...post, topicId: null }));
    const orderer = new TopicOrderer();
    for (const [index, post] of posts.entries()) {
      const ready = index === 0 ? withThumbs(post, topic, ctx) : post;
      for (const done of orderer.add(topic.id, posts[0].sourceId, ready, topic.title, startExtras(topic))) out.post(done);
    }
    const full = out.take();
    if (full) yield full;
  }
  members.rest(out, options);
  const last = out.take(true);
  if (last) yield last;
}
