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

// Some backups can't say which add-ons the old forum had, so nobody can tell
// from the file alone what a visitor could read. Before anything is sent, the
// owner gets a few posts from every board with their old addresses, opens
// them on the old forum while signed out, and says if they look the same
// (upload-run.js). It is a sample: it can miss something, and the page says so.

/** Links the owner has to open, all boards together. Every board still gets
 *  one, however many boards there are. */
const MAX_LINKS = 60;
const PER_BOARD = 3;
const EXCERPT = 300;
/** Known codes are gone by now, so what's left in brackets is an add-on's. */
const LEFTOVER_CODE = /\[([a-z][\w-]{1,30})(?:[=\s][^\]\n]*)?\][\s\S]*?\[\/\1\]/i;

/** The owner has to compare these with the old forum first. */
export class SampleNeededError extends Error {
  code = "sample_unchecked";
  sample;
  constructor(sample) {
    super("some of the posts have to be compared with the old forum first");
    this.sample = sample;
  }
}

/** Picks from every board its newest topic, a post with a code nobody knows,
 *  and its oldest topic. */
export class SamplePicker {
  boards = new Map();
  names = new Map();
  topics = new Map();
  site;

  constructor(oldSiteUrl) {
    this.site = (oldSiteUrl ?? "").replace(/\/+$/, "");
  }

  add(batch) {
    for (const place of batch.places) this.names.set(place.sourceId, place.name);
    for (const post of batch.posts) this.addPost(post);
  }

  addPost(post) {
    const board = this.boards.get(post.placeId) ?? {};
    this.boards.set(post.placeId, board);
    const starts = post.topicId === null;
    const topic = starts ? null : this.topics.get(post.topicId);
    if (topic) topic.replies += 1;
    const newest = starts && !(board.newest?.createdAt > post.createdAt);
    const oldest = starts && !(board.oldest?.createdAt <= post.createdAt);
    const odd = !board.odd && LEFTOVER_CODE.test(post.body);
    if (!newest && !oldest && !odd) return;
    const pick = { createdAt: post.createdAt, url: post.oldPaths?.[0] ? this.site + post.oldPaths[0] : "", text: excerpt(post.body), replies: 0, reply: !starts };
    if (newest) this.replace(board, "newest", pick, post);
    if (oldest) this.replace(board, "oldest", pick, post);
    if (odd) board.odd = pick;
  }

  /** Replies are only counted for the topics that may be shown. */
  replace(board, slot, pick, post) {
    const before = board[slot];
    board[slot] = pick;
    pick.id = post.sourceId;
    this.topics.set(pick.id, pick);
    if (before && !Object.values(board).includes(before)) this.topics.delete(before.id);
  }

  /** [{ board, posts: [{ url, text, replies, reply }] }], every board with posts. */
  sample() {
    const perBoard = Math.max(1, Math.min(PER_BOARD, Math.floor(MAX_LINKS / Math.max(1, this.boards.size))));
    return [...this.boards].map(([id, { newest, odd, oldest }]) => ({
      board: this.names.get(id) ?? "",
      posts: [...new Set([odd, newest, oldest].filter(Boolean))].slice(0, perBoard)
        .map(({ url, text, replies, reply }) => ({ url, text, replies, reply })),
    }));
  }
}

/** Bold, headings and code fences only show on a page; the owner compares words. */
const FORMATTING = /\*\*|^#{1,6} |^```.*\n?/gm;

/** Starts at the code nobody knows, when there is one further down. */
function excerpt(formatted) {
  const body = formatted.replace(FORMATTING, "");
  const at = LEFTOVER_CODE.exec(body)?.index ?? 0;
  const from = at > EXCERPT / 2 ? at - EXCERPT / 3 : 0;
  const chars = [...body.slice(from)];
  return `${from > 0 ? "…" : ""}${chars.slice(0, EXCERPT).join("").trim()}${chars.length > EXCERPT ? "…" : ""}`;
}
