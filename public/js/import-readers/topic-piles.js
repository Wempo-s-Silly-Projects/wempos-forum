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

// An old forum's posts, sorted by topic, without holding them all. A backup
// has its posts in the order they were written, topics mixed; a pack needs a
// whole topic at once. So posts are written down, zipped, in one pile per run
// of topics, and read back a pile at a time. The piles are Blobs, which a
// browser moves to the disk by itself when there are many.
import { gunzipCapped, gzipBytes } from "./upload-format.js";

const TOPICS_PER_PILE = 1000;
const OPEN_PIECE_CHARS = 256 * 1024;
const USUAL_SHARE = 0.4; // of text, once it is zipped
const MAX_PIECE_BYTES = 64 * 1024 * 1024;

const isTopicStart = (post) => post.topicId === null || post.topicId === undefined || post.topicId === post.sourceId;

export class TopicPiles {
  #topics = new Map(); // the first post's old id -> the topic's number, in the order they came
  #piles = [];
  #zipped = { from: 0, to: 0 };
  #waiting = 0;
  posts = 0;

  async add(post) {
    const key = String(isTopicStart(post) ? post.sourceId : post.topicId);
    let topic = this.#topics.get(key);
    if (topic === undefined) {
      topic = this.#topics.size;
      this.#topics.set(key, topic);
    }
    const pile = this.#piles[Math.floor(topic / TOPICS_PER_PILE)] ??= { pieces: [], lines: [], size: 0 };
    const line = JSON.stringify([topic, post]);
    pile.lines.push(line);
    pile.size += line.length;
    this.#waiting += line.length;
    this.posts += 1;
    if (pile.size >= OPEN_PIECE_CHARS) await this.#put(pile);
  }

  async #put(pile) {
    if (!pile.lines.length) return;
    const text = pile.lines.join("\n");
    const { size } = pile;
    pile.lines = [];
    pile.size = 0;
    const bytes = await gzipBytes(new TextEncoder().encode(text));
    this.#waiting -= size;
    this.#zipped = { from: this.#zipped.from + size, to: this.#zipped.to + bytes.length };
    pile.pieces.push(new Blob([bytes]));
  }

  /** About how much all of it is, zipped. What isn't zipped yet counts like the rest. */
  get bytes() {
    const { from, to } = this.#zipped;
    return Math.round(to + this.#waiting * (from ? to / from : USUAL_SHARE));
  }

  /** Every topic's posts, as they came. Each pile is forgotten once it was read. */
  async* threads() {
    this.#topics.clear();
    for (const [index, pile] of this.#piles.entries()) {
      await this.#put(pile);
      const threads = new Map();
      for (const piece of pile.pieces) {
        const bytes = await gunzipCapped(new Uint8Array(await piece.arrayBuffer()), MAX_PIECE_BYTES);
        for (const line of new TextDecoder().decode(bytes).split("\n")) {
          const [topic, post] = JSON.parse(line);
          if (threads.has(topic)) threads.get(topic).push(post);
          else threads.set(topic, [post]);
        }
      }
      this.#piles[index] = undefined;
      for (const topic of [...threads.keys()].sort((a, b) => a - b)) yield threads.get(topic);
    }
  }
}
