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
// What a ready file mentions: every post, member and picture it could show
// something of. When one of them is hidden or removed, the file has to go.
//
// Too much is fine, too little is a leak. So every whole number in the page's
// data counts as a mention, whatever it means there, and so does every value
// that is one word (a name, an id) and every id in an address. Words are kept
// as 32-bit hashes, above the numbers.
//
// A number that could be a member's counts a second time, above the words: with
// one range for both, a change to member 3 would take every page with a
// "3 replies" or board 3 along, which is nearly all of them. Only what is known
// not to be a member is left out; a new field counts until it's listed here.
const ONE_WORD = /^[^\s/]{1,64}$/;
const ADDRESS = /\/(posts|users|tag|avatars|attachments|gifs|i)\/([^/?#"'\s<>&]+)/g;
const NAMES_FROM = 2 ** 32;
/** In a file that shows members' posts without their ids: it goes with any member. */
export const ANY_MEMBER = 2 ** 34;
const MEMBERS_FROM = 2 ** 35;
const COUNTS = new Set(["publicLevel", "postsCount", "repliesCount", "replyCount", "subReplyCount"]);

/** Any number of a member's own: the page shows something of member `id`. */
export const memberMention = (id) => MEMBERS_FROM + id;

function addNumber(number, found, isMember = true) {
  found.add(number);
  if (isMember && number < MEMBERS_FROM) found.add(memberMention(number));
}

/** Is `id` in this a post's (it has a text) or a board's? A member has a username. */
const isPostOrBoard = (holder) => !("username" in holder) && ["body", "excerpt", "snippet", "slug"].some((name) => name in holder);

/** FNV-1a, moved above every id. */
export function wordMention(word) {
  let hash = 0x811c9dc5;
  for (const byte of new TextEncoder().encode(String(word).toLowerCase())) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return NAMES_FROM + hash;
}

function addAddresses(text, found) {
  for (const [, kind, id] of text.matchAll(ADDRESS)) {
    if (/^\d{1,15}(?:\.html)?$/.test(id)) addNumber(Number.parseInt(id, 10), found, kind !== "posts");
    let plain = id;
    try {
      plain = decodeURIComponent(id);
    } catch {
      // not an encoded name
    }
    found.add(wordMention(plain));
  }
}

function addData(value, found) {
  if (typeof value === "number") {
    if (Number.isSafeInteger(value) && value > 0) addNumber(value, found);
  } else if (typeof value === "string") {
    if (ONE_WORD.test(value)) found.add(wordMention(value));
    addAddresses(value, found);
  } else if (Array.isArray(value)) {
    for (const entry of value) addData(entry, found);
  } else if (value) {
    for (const [name, entry] of Object.entries(value)) {
      // { "12": 3 }: keyed by post.
      if (/^\d{1,15}$/.test(name)) addNumber(Number(name), found);
      const isKnown = COUNTS.has(name) || (name === "id" && isPostOrBoard(value));
      if (isKnown && Number.isSafeInteger(entry) && entry > 0) addNumber(entry, found, false);
      else addData(entry, found);
    }
  }
}

/** Sorted mentions of some API answers' data and some text (HTML, XML). */
export function mentionsOf(data, text = "") {
  const found = new Set();
  addData(data, found);
  addAddresses(text, found);
  return [...found].sort((one, other) => one - other);
}
