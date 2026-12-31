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

// How the ready-made search index is written down: text to terms, terms to
// files, files back to terms. The builder (api/ready/search-files.js) and the
// reader's browser (public/js/read/static-search.js) both use it, so they can
// never disagree. The layout is explained at the top of the builder.

export const SEARCH_DIR = "ready/search/";
export const GROUPS = 1024; // the most files one tier can have
export const CARDS_PER_FILE = 8;
export const DATES_PER_FILE = 1024;
export const ABOUT_PER_FILE = 4096;

const MAX_WORD = 32;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

// ---- words -----------------------------------------------------------------------

/** Lower case, full-width letters made normal, and accents taken off alphabets where people leave them out. */
export const fold = (text) => text.normalize("NFKD").replace(/(?<=[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}]\p{M}*)\p{M}/gu, "").normalize("NFC").toLowerCase().replaceAll("ß", "ss");

const RUN = /[\p{L}\p{N}\p{M}]+(?:\+\+|#(?![\p{L}\p{N}]))?/gu;
// Scripts written without spaces (and Korean, whose particles stick to the word).
const UNSPACED = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー々\p{Script=Hangul}]+|[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]+/gu;
const HAN = /\p{Script=Han}/u;
const SYLLABLES = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;

function pieces(run) {
  const chars = Array.from(run);
  const size = SYLLABLES.test(run) ? 3 : 2;
  if (chars.length <= size) return [run];
  const grams = Array.from({ length: chars.length - size + 1 }, (_, at) => chars.slice(at, at + size).join(""));
  return [...grams, ...chars.filter((char) => HAN.test(char))];
}

/** The terms of a text, in order. A word is one term; text without spaces becomes overlapping pieces. */
export function termsOf(text) {
  const out = [];
  for (const run of fold(text).match(RUN) ?? []) {
    let from = 0;
    for (const match of run.matchAll(UNSPACED)) {
      if (match.index > from) out.push(run.slice(from, match.index));
      out.push(...pieces(match[0]));
      from = match.index + match[0].length;
    }
    if (from < run.length) out.push(run.slice(from, from + MAX_WORD));
  }
  return out;
}

export const isPlainWord = (term) => /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Devanagari}\p{M}]+$/u.test(term);

// Boards and authors are terms too, behind a character no word can hold.
export const boardTerm = (board) => `\u0001b${board}`;
export const authorTerm = (author) => `\u0001a${String(author).toLowerCase()}`;

function hash32(text) {
  let hash = 0x811c9dc5;
  for (let at = 0; at < text.length; at++) hash = Math.imul(hash ^ text.charCodeAt(at), 0x01000193);
  hash ^= hash >>> 15;
  hash = Math.imul(hash, 0x2c1b3c6d);
  return (hash ^ (hash >>> 12)) >>> 0;
}

const HIDDEN = 1; // the character code in front of boards and authors
const group = (text) => hash32(text) % GROUPS;

/** Words that start alike share a file: up to four letters by the first three, longer ones by the first four. */
export const groupOf = (term) => group(term.charCodeAt(0) === HIDDEN ? term : term.slice(0, term.length > 4 ? 4 : 3));

/** Where to look for a word and its other forms ("map" and "maps", "game" and "games"). */
export function groupsNear(term) {
  if (term.length < 4 || term.length > 5 || !isPlainWord(term)) return [groupOf(term)];
  return [...new Set([group(term.slice(0, 3)), group(term.slice(0, 4))])];
}

// ---- numbers ---------------------------------------------------------------------

// What is kept of a word in a part: a weight in 16 steps, each 41% above the last,
// and 16 more when the word is in the title.
export const IN_TITLE = 16;
export const packWeight = (weight) => Math.max(0, Math.min(15, Math.round(2 * Math.log2(weight / 0.07))));
export const WEIGHTS = Float32Array.from({ length: 32 }, (_, step) => 0.07 * 2 ** ((step % 16) / 2));

// What is kept of every part: how many posts (each step twice as many) and how many words its title has.
export const packAbout = (posts, titleWords) => (Math.min(7, Math.floor(Math.log2(posts))) << 5) | Math.min(31, titleWords);
export const postsIn = (about) => (about ? 2 ** (about >> 5) : 0);
export const titleWordsIn = (about) => about & 31;

class Bytes {
  constructor() {
    this.data = new Uint8Array(1024);
    this.size = 0;
  }
  room(more) {
    if (this.size + more <= this.data.length) return;
    const bigger = new Uint8Array(Math.max(this.data.length * 2, this.size + more));
    bigger.set(this.data.subarray(0, this.size));
    this.data = bigger;
  }
  number(value) {
    this.room(5);
    let left = value;
    while (left > 127) {
      this.data[this.size++] = (left & 127) | 128;
      left >>>= 7;
    }
    this.data[this.size++] = left;
  }
  bytes(more) {
    this.room(more.length);
    this.data.set(more, this.size);
    this.size += more.length;
  }
  done() {
    return this.data.slice(0, this.size);
  }
}

function reader(data, start = 0) {
  let at = start;
  return {
    number() {
      let value = 0;
      for (let shift = 0; ; shift += 7) {
        const byte = data[at++];
        value |= (byte & 127) << shift;
        if (byte < 128) return value >>> 0;
      }
    },
    bytes(size) {
      at += size;
      return data.subarray(at - size, at);
    },
    get at() {
      return at;
    },
  };
}

// ---- a sorted list of terms, each with one or two numbers ----------------------------

const byTerm = (one, two) => (one[0] < two[0] ? -1 : 1);

function writeTerms(out, entries) {
  let last = new Uint8Array();
  out.number(entries.length);
  for (const [term, ...numbers] of entries) {
    const bytes = encoder.encode(term);
    let same = 0;
    while (same < last.length && same < bytes.length && last[same] === bytes[same]) same++;
    out.number(same);
    out.number(bytes.length - same);
    out.bytes(bytes.subarray(same));
    for (const number of numbers) out.number(number);
    last = bytes;
  }
}

function readTerms(input, width) {
  const word = new Uint8Array(1024);
  return Array.from({ length: input.number() }, () => {
    const same = input.number();
    const more = input.bytes(input.number());
    word.set(more, same);
    const entry = [decoder.decode(word.subarray(0, same + more.length))];
    for (let left = width; left > 0; left--) entry.push(input.number());
    return entry;
  });
}

// ---- files -------------------------------------------------------------------------

/** `terms`: Map(term -> [part, weight, part, weight, ...]) in part order, weights packed to 5 bits. */
export function writeShard(terms) {
  const entries = [...terms].filter(([, list]) => list.length).sort(byTerm);
  const lists = new Bytes();
  const index = entries.map(([term, list]) => {
    const start = lists.size;
    let last = -1;
    for (let at = 0; at < list.length; at += 2) {
      // Part numbers stay under 2^27, so this fits 32 bits.
      lists.number((((list[at] - last - 1) << 5) | list[at + 1]) >>> 0);
      last = list[at];
    }
    return [term, list.length / 2, lists.size - start];
  });
  const out = new Bytes();
  writeTerms(out, index);
  out.bytes(lists.done());
  return out.done();
}

/** The words of a shard; `list(place)` reads the parts of one of them. */
export function readShard(bytes) {
  const input = reader(bytes);
  const entries = readTerms(input, 2);
  const starts = [];
  let at = input.at;
  for (const [, , size] of entries) {
    starts.push(at);
    at += size;
  }
  return {
    terms: entries.map(([term]) => term),
    counts: entries.map(([, count]) => count),
    list(place) {
      const from = reader(bytes, starts[place]);
      const out = [];
      let last = -1;
      for (let left = entries[place][1]; left > 0; left--) {
        const value = from.number();
        last += (value >>> 5) + 1;
        out.push(last, value & 31);
      }
      return out;
    },
  };
}

/** Words for finding typos: Map(word -> how common, 0 to 31). */
export function writeWords(words) {
  const out = new Bytes();
  writeTerms(out, [...words].sort(byTerm));
  return out.done();
}
export const readWords = (bytes) => new Map(readTerms(reader(bytes), 1));

/** Which parts go on another part's thread: Map(part -> first part). */
export function writeMore(more) {
  const out = new Bytes();
  let last = 0;
  for (const [part, first] of [...more].sort((one, two) => one[0] - two[0])) {
    out.number(part - last);
    out.number(first);
    last = part;
  }
  return out.done();
}
export function readMore(bytes) {
  const more = new Map();
  const input = reader(bytes);
  let part = 0;
  while (input.at < bytes.length) {
    part += input.number();
    more.set(part, input.number());
  }
  return more;
}
