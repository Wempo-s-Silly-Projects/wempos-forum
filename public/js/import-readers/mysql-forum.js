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

// What the vBulletin and WoltLab readers share: the boards a visitor could
// open, the way out for one post, text stored in an old character set, and
// code blocks kept away from the HTML rules.
import { attachmentParts, HIDDEN_DETAIL, markupMissing, TOPIC_GONE_DETAIL, TOPIC_HIDDEN_DETAIL } from "./common.js";
import { closedBoardItem, closedPostItem, PRIVATE_BOARD_DETAIL } from "./privacy.js";

const NEWS_NAME = /announce|news|updates|ankündigung|neuigkeiten/i;
const POLL_TEXT = 200;

/** Boards: Map of id -> { id, name, parentId, holdsTopics, isLink, takesNoPosts }.
 *  `closed` is a ClosedBoards; `outside` answers why a board isn't part of the
 *  forum at all (a blog, a group), or undefined. */
export class BoardPlaces {
  sent = new Map();
  boards;
  closed;
  outside;
  constructor(boards, closed, outside = () => undefined) {
    this.boards = boards;
    this.closed = closed;
    this.outside = outside;
  }

  name(id) {
    return this.boards.get(id)?.name || `Forum ${id}`;
  }

  isClosed(id) {
    return this.closed.has(id);
  }

  /** Every board up front, so empty and private ones show in the report. */
  all(out) {
    for (const b of this.boards.values()) {
      if (!b.holdsTopics || b.isLink) continue;
      const outside = this.outside(b.id);
      if (outside !== undefined || this.isClosed(b.id)) out.missing(closedBoardItem(b.id, this.name(b.id), outside ?? PRIVATE_BOARD_DETAIL));
      else this.use(b.id, out);
    }
  }

  use(id, out) {
    const known = this.sent.get(id);
    if (known) return known;
    const name = this.name(id);
    const parent = this.boards.get(this.boards.get(id)?.parentId);
    const place = {
      sourceId: id, name, kind: NEWS_NAME.test(name) ? "announcements" : "forum",
      ...(parent && !parent.isTop && !this.closed.has(parent.id) ? { category: this.name(parent.id) } : {}),
    };
    this.sent.set(id, place);
    out.place(place);
    return place;
  }
}

/** What a topic's first post carries. */
export function topicExtras(topic, boards) {
  return {
    ...(topic.aliases?.length > 0 ? { sourceTopicAliases: topic.aliases } : {}),
    ...(topic.pinned ? { pinned: true } : {}),
    ...(topic.locked || boards.get(topic.boardId)?.takesNoPosts ? { locked: true } : {}),
    oldPaths: topic.oldPaths,
  };
}

/** One poll line. `topic` is undefined when the backup lost it. */
export function sendPoll(ctx, topic, sourceId, question) {
  const closed = topic !== undefined && (ctx.places.isClosed(topic.boardId) || ctx.places.outside(topic.boardId) !== undefined);
  if (closed) {
    ctx.out.missing({ kind: "other", reason: "private_place", sourceId, place: ctx.places.name(topic.boardId), detail: "poll" });
    return;
  }
  ctx.out.missing({
    kind: "other", reason: "poll", sourceId, ...(topic ? { place: ctx.places.name(topic.boardId) } : {}),
    // A topic nobody could see keeps its question to itself.
    detail: topic && !topic.hidden ? question.slice(0, POLL_TEXT) : "poll",
  });
}

const fileItem = (id, place, detail) => ({ kind: "file", reason: "unsupported", sourceId: id, place, detail });

/**
 * One row of the old post table -> one post, or one line in the report.
 * post: { id, hidden, author(), createdAt, editedAt, render(), replyTo(rendered),
 *         files, hiddenFiles, noFiles, oldPaths, aliases }
 */
export function sendPost(ctx, topic, post) {
  const { out, places, orderer } = ctx;
  const { id } = post;
  if (!topic) {
    out.missing({ kind: "post", reason: "unsupported", sourceId: id, detail: TOPIC_GONE_DETAIL });
    return;
  }
  const outside = places.outside(topic.boardId);
  if (outside !== undefined || places.isClosed(topic.boardId)) {
    out.missing(closedPostItem(id, places.name(topic.boardId), outside ?? PRIVATE_BOARD_DETAIL));
    return;
  }
  const place = places.use(topic.boardId, out);
  const isFirst = id === topic.firstPostId;
  const extras = topicExtras(topic, places.boards);
  const send = (posts) => posts.forEach((p) => out.post(p));
  if (topic.hidden || post.hidden) {
    out.missing({ kind: "post", reason: "unsupported", sourceId: id, place: place.name, detail: topic.hidden ? TOPIC_HIDDEN_DETAIL : HIDDEN_DETAIL });
    if (isFirst) send(orderer.firstGone(topic.id, topic.title, extras));
    return;
  }
  const rendered = post.render();
  const files = post.files ?? [];
  // Visitors who may not open attachments never saw the pictures.
  const parts = post.noFiles
    ? { images: [], missing: files.map((f) => fileItem(id, place.name, `${f.filename} (guests could not open attachments)`)) }
    : attachmentParts(files, id, place.name, rendered.hiddenFiles);
  const hidden = (post.hiddenFiles ?? []).map((name) => fileItem(id, place.name, `${name} (${HIDDEN_DETAIL})`));
  [...parts.missing, ...hidden, ...markupMissing(rendered, id, place.name)].forEach((m) => out.missing(m));
  if (rendered.text === "" && parts.images.length === 0 && !isFirst) {
    out.missing({ kind: "post", reason: "empty_message", sourceId: id, place: place.name });
    out.hole(topic.id, id, post.createdAt);
    return;
  }
  const replyToId = isFirst ? undefined : post.replyTo(rendered);
  send(orderer.add(topic.id, topic.firstPostId, {
    sourceId: id,
    placeId: place.sourceId,
    authorId: post.author(),
    createdAt: post.createdAt,
    body: rendered.text,
    topicId: null,
    images: parts.images,
    oldPaths: post.oldPaths,
    ...(post.aliases?.length > 0 ? { sourceAliases: post.aliases } : {}),
    ...(post.editedAt > 0 ? { editedAt: post.editedAt } : {}),
    ...(replyToId !== undefined && replyToId !== id && replyToId !== topic.firstPostId ? { replyToId } : {}),
  }, topic.title, extras));
}

// ---------------------------------------------------------- code blocks

const KEEP = "\u0003";

/** The text with its code blocks swapped for a mark, and the way back. */
export function withoutCode(input, names) {
  const text = input.replaceAll(KEEP, "");
  const tags = [...text.matchAll(/\[(\/?)([A-Za-z]+)(?:=[^\][]*)?\]/g)]
    .map((m) => ({ index: m.index, end: m.index + m[0].length, close: m[1] === "/", name: (m[2] ?? "").toUpperCase() }))
    .filter((t) => names.has(t.name));
  const last = new Map(tags.filter((t) => t.close).map((t) => [t.name, t.index]));
  const code = [];
  let out = "";
  let at = 0;
  let open = null;
  for (const t of tags) {
    if (open === null) {
      if (!t.close && (last.get(t.name) ?? -1) > t.index) open = t;
    } else if (t.close && t.name === open.name) {
      out += `${text.slice(at, open.index)}${KEEP}${code.push(text.slice(open.index, t.end)) - 1}${KEEP}`;
      at = t.end;
      open = null;
    }
  }
  return {
    text: out + text.slice(at),
    back: (s) => s.replace(new RegExp(`${KEEP}(\\d+)${KEEP}`, "g"), (_m, i) => code[Number(i)] ?? ""),
  };
}

// ------------------------------------------------------- old character sets

/** What windows-1252 puts at 0x80 to 0x9f (whatwg encoding standard); the gaps
 *  are the control characters MySQL's latin1 puts there. */
const CP1252 = new Map([..."\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f" +
  "\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178"].map((c, i) => [c.charCodeAt(0), 0x80 + i]));
const ASCII = /^[\0-\x7f]*$/;
const PLAIN_LATIN = /^(?:iso-?8859-1|latin1|windows-1252|us-ascii|)$/i;

/** The bytes MySQL read as latin1, or null: it has a letter latin1 hasn't. */
function latinBytes(s) {
  const bytes = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    const b = c <= 0xff ? c : CP1252.get(c);
    if (b === undefined) return null;
    bytes[i] = b;
  }
  return bytes;
}

/**
 * These forums kept text in their own character set inside columns that MySQL
 * took for latin1, so a Russian forum's dump reads "Ïðèâåò". The forum's
 * language table says which set it really was. One name or title with real
 * letters in it means the database was fine, and nothing is touched.
 */
export class OldCharset {
  decoder = null;
  proper = false;

  declare(name) {
    const label = name.trim();
    if (PLAIN_LATIN.test(label)) return;
    try {
      this.decoder = new TextDecoder(label, { fatal: true });
    } catch {
      this.decoder = null; // a set nobody knows: as it is
    }
  }

  /** Listens to names and titles in the first pass. */
  hear(s) {
    if (!this.proper && !ASCII.test(s) && latinBytes(s) === null) this.proper = true;
  }

  fix(s) {
    if (this.decoder === null || ASCII.test(s)) return s;
    if (this.proper && this.decoder.encoding !== "utf-8") return s;
    const bytes = latinBytes(s);
    if (bytes === null) return s;
    try {
      return this.decoder.decode(bytes);
    } catch {
      return s;
    }
  }
}
