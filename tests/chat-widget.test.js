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

// The old forum chat in the browser: the parts that work without a page.
import assert from "node:assert/strict";
import { test } from "node:test";
import { gifIn, isEmojiOnly, pictureIn } from "../public/js/chat/bodies.js";
import { keyOf, pathOf, sortedChats, unreadCount } from "../public/js/chat/chats.js";
import { namesIn } from "../public/js/chat/groups.js";
import { addNew, withMention } from "../public/js/chat/lobby.js";
import { firstUnread, withOlder } from "../public/js/chat/messages.js";
import { markedPieces } from "../public/js/chat/search.js";
import { rosterGroups } from "../public/js/chat/who-online.js";

const ids = (messages) => messages.map(({ id }) => id);
const chat = (id, more = {}) => ({ kind: "dm", id, other: { id: id + 100, username: `member${id}` }, unread: 0, lastMessageAt: `2026-12-0${id}T00:00:00Z`, ...more });

test("a private chat and a group with the same number are two chats", () => {
  assert.equal(keyOf({ kind: "dm", id: 4 }), "dm:4");
  assert.equal(keyOf({ kind: "group", id: 4 }), "group:4");
  assert.notEqual(pathOf({ kind: "dm", id: 4 }), pathOf({ kind: "group", id: 4 }));
});

test("pinned chats come first, and the finder looks at names", () => {
  const chats = [chat(1), chat(2, { unread: 2 }), chat(3)];
  const all = { find: "", unreadOnly: false, pinned: [] };
  assert.equal(sortedChats(chats, { ...all, pinned: ["dm:3"] })[0].id, 3);
  assert.deepEqual(ids(sortedChats(chats, { ...all, find: "MEMBER2" })), [2]);
  assert.deepEqual(ids(sortedChats(chats, { ...all, unreadOnly: true })), [2]);
});

test("muted chats don't count as unread", () => {
  const chats = [chat(1, { unread: 2 }), chat(2, { unread: 3 })];
  assert.equal(unreadCount(chats, 5, []), 5);
  assert.equal(unreadCount(chats, 5, ["dm:2"]), 2);
});

test("asking again keeps the older messages the reader loaded", () => {
  const before = [{ id: 5 }, { id: 4 }, { id: 3 }, { id: 2 }];
  assert.deepEqual(ids(withOlder([{ id: 6 }, { id: 5 }, { id: 4 }], before)), [6, 5, 4, 3, 2]);
  assert.deepEqual(ids(withOlder([{ id: 6 }, { id: 4 }], before)), [6, 4, 3, 2], "5 was taken away");
  assert.deepEqual(withOlder([], before), []);
});

test("the new line goes above the first unread message of somebody else", () => {
  const messages = [{ id: 9 }, { id: 8, mine: true }, { id: 7 }, { id: 6 }];
  assert.equal(firstUnread(messages, 2), 7);
  assert.equal(firstUnread(messages, 50), 6);
  assert.equal(firstUnread(messages, 0), null);
  assert.equal(firstUnread([{ id: 1, mine: true }], 1), null);
});

test("lobby messages show once, also when the live ask and the timer both bring them", () => {
  const { all, fresh } = addNew([{ id: 1 }], [{ id: 1 }, { id: 2 }, { id: 2 }]);
  assert.deepEqual([ids(all), ids(fresh)], [[1, 2], [2]]);
});

test("a reply puts the name in front once and never outgrows the box", () => {
  assert.equal(withMention("", "ann"), "@ann ");
  assert.equal(withMention("  hi", "ann"), "@ann hi");
  assert.equal(withMention("@ann hi", "ann"), "@ann hi");
  assert.equal(withMention("x".repeat(500), "ann").length, 500);
});

test("group members are written with commas, with or without an @", () => {
  assert.deepEqual(namesIn(" ann, @bob,, cat "), ["ann", "bob", "cat"]);
  assert.deepEqual(namesIn(" , "), []);
});

test("a search marks what it found, whatever the capitals", () => {
  assert.deepEqual(markedPieces("Hi there, HI", "hi"), [["Hi", true], [" there, ", false], ["HI", true]]);
  assert.deepEqual(markedPieces("no luck", "hi "), [["no luck", false]]);
  // İ gets longer in lower case, so the places wouldn't match.
  assert.deepEqual(markedPieces("İhi", "hi"), [["İhi", false]]);
});

test("GIFs and pictures are only what our own server wrote", () => {
  const id = "0b8f7f5e-1c1a-4a5e-9d51-3f1f0a7c2b11";
  assert.equal(gifIn(` [gif:${id}] `), id);
  assert.equal(gifIn(`look [gif:${id}]`), null);
  assert.equal(pictureIn(`[img:${id}]`), id);
  assert.equal(pictureIn("https://evil.example/x.png"), null);
  assert.equal(isEmojiOnly("🎉🎉"), true);
  assert.equal(isEmojiOnly("yay 🎉"), false);
});

test("the online list puts the owner first and counts who doesn't fit", () => {
  const online = [{ id: 1, username: "cat", role: "member" }, { id: 2, username: "bob", role: "owner" }, { id: 3, username: "ann", role: "member" }];
  const { groups, more } = rosterGroups(online, 2);
  assert.equal(groups[0].people[0].username, "bob");
  assert.equal(more, 1);
});
