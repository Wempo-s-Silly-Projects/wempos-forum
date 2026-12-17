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

// Quiet boards batch 1 (12-17): the home composer's board hint and the
// quiet-board example openers. Keyword rules are checked for real hits AND
// for the false positives ChatGPT's review called out; the hint must never
// touch the post text (drafts) or switch boards without a tap.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { BOARD_HINT_KEYS, BOARD_HINT_MIN_CHARS, createBoardBlurb, createBoardHint, suggestBoard } from "#client/board-hint.js";
import { BOARDS, createBoardMenuGroup } from "#client/boards.js";
import { QUIET_BOARD_IDEAS, QUIET_BOARD_MAX_POSTS, createQuietBoardIdeas, isQuietBoard, pickQuietBoardIdeas } from "#client/quiet-board.js";
import { FakeNode, findByClass, makeFakeDocument, toDom } from "./helpers/fake-dom.ts";

const read = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("suggestBoard: clear asks land on the matching board", () => {
  const hits: [string, string][] = [
    ["how do i change my avatar on here", "help"],
    ["the upload button seems broken for me", "help"],
    ["i keep getting an error when i post", "help"],
    ["found a bug in the reply box today", "help"],
    ["devlog #3: added a grappling hook", "game-dev"],
    ["here's a WIP of the forest level", "game-dev"],
    ["anyone doing the game jam this weekend", "game-dev"],
    ["i just made a little pixel art piece", "showcase"],
    ["check this out, my first website!!", "showcase"],
    ["it'd be cool if the forum had dark mode", "suggestions"],
    ["feature request: let us pin bookmarks", "suggestions"],
    ["i have an idea for the leaderboard page", "suggestions"],
  ];
  for (const [text, board] of hits) assert.equal(suggestBoard(text), board, text);
});

test("suggestBoard: everyday chatter and near-misses stay in general", () => {
  const misses = [
    "i made a suggestion yesterday, did anyone see it?",
    "thanks for the suggestion, i'll try it",
    "i made a mistake ordering pizza lol",
    "learning by trial and error is fun",
    "my heart is broken, my team lost again",
    "so much unity in this community :3",
    "how are you all doing today?",
    "good morning everyone, happy friday!",
    "debugging my brain with coffee rn",
  ];
  for (const text of misses) assert.equal(suggestBoard(text), null, text);
});

test("suggestBoard: short, empty, non-string and non-English text never hint", () => {
  assert.equal(BOARD_HINT_MIN_CHARS, 15);
  assert.equal(suggestBoard("a bug"), null, "under the length floor");
  assert.equal(suggestBoard(""), null);
  assert.equal(suggestBoard(null), null);
  assert.equal(suggestBoard(42), null);
  assert.equal(suggestBoard("¿cómo cambio mi avatar en el foro?"), null);
});

test("suggestions win over help: an idea that mentions a bug is still an idea", () => {
  assert.equal(suggestBoard("it would be nice if the bug report form had screenshots"), "suggestions");
});

const BOARDS_OFFERED = ["general", "game-dev", "showcase", "help", "suggestions"];
const mount = (body = "", offered = BOARDS_OFFERED) => {
  const select = new FakeNode("select");
  select.value = "general";
  select.options = offered.map((value) => ({ value }));
  select.changes = 0;
  select.dispatchEvent = (event: { type: string }) => {
    select.changes = Number(select.changes) + 1;
    select.dispatch(event.type, event);
  };
  const field = new FakeNode("textarea");
  field.value = body;
  const hint = createBoardHint(toDom(select), toDom(field), toDom(makeFakeDocument()));
  const node = hint as unknown as FakeNode;
  return {
    select, field, node,
    move: findByClass(node, "board-hint-move") as FakeNode,
    keep: findByClass(node, "board-hint-keep") as FakeNode,
    text: findByClass(node, "board-hint-text") as FakeNode,
  };
};
const type = (field: FakeNode, value: string) => { field.value = value; field.dispatch("input"); };

test("board hint: hidden until a general post reads like another board", () => {
  const { field, node, move } = mount();
  assert.equal(node.hidden, true);
  type(field, "how do i reset my password here");
  assert.equal(node.hidden, false);
  assert.equal(move.hidden, false);
  assert.equal(node.getAttribute("role"), "status");
});

test("board hint: one tap moves the picker, fires change, and leaves the text alone", () => {
  const { select, field, node, move, text } = mount("how do i reset my password here");
  move.dispatch("click");
  assert.equal(select.value, "help");
  assert.equal(select.changes, 1, "board templates and friends hear the change");
  assert.equal(field.value, "how do i reset my password here", "post text (and its draft) untouched");
  assert.equal(node.hidden, false, "the moved line stays as confirmation");
  assert.equal(move.hidden, true);
  assert.ok(String(text.textContent).length > 0);
});

test("board hint: 'keep it here' hides it for the rest of this composer", () => {
  const { select, field, node, keep } = mount("how do i reset my password here");
  keep.dispatch("click");
  assert.equal(node.hidden, true);
  type(field, "i just made a cool little game, check this out");
  assert.equal(node.hidden, true, "dismissal lasts for the composer session");
  assert.equal(select.value, "general", "never switches on its own");
});

test("board hint: never suggests while another board is picked, or a board the member can't use", () => {
  const picked = mount("how do i reset my password here");
  picked.select.value = "showcase";
  picked.select.dispatch("change");
  assert.equal(picked.node.hidden, true);
  const limited = mount("how do i reset my password here", ["general", "showcase"]);
  assert.equal(limited.node.hidden, true);
});

test("board hint keys and every quiet-board key exist in en.json", () => {
  const en = JSON.parse(read("public/locales/en.json"));
  for (const key of Object.values(BOARD_HINT_KEYS)) assert.match(en[key], /\{board\}/, key);
  for (const key of ["boardHint.move", "boardHint.keep", "boardHint.moved", "quietBoard.title"]) assert.ok(en[key], key);
});

test("quiet-board ideas: two example openers while a member board is near-empty", () => {
  assert.equal(QUIET_BOARD_MAX_POSTS, 5);
  const box = createQuietBoardIdeas(toDom(makeFakeDocument()), "showcase", 0) as unknown as FakeNode;
  assert.ok(box);
  const list = Array.from(box.children).find((child) => child.tagName === "UL" || child.tagName === "ul") as FakeNode;
  assert.equal(Array.from(list.children).length, 2);
  for (const board of ["help", "game-dev", "suggestions", "showcase"]) assert.equal(isQuietBoard(board, 4), true, board);
});

test("quiet-board ideas: the openers rotate by day through all three", () => {
  const keys = QUIET_BOARD_IDEAS.help ?? [];
  assert.equal(keys.length, 3);
  assert.deepEqual(pickQuietBoardIdeas(keys, 0), [keys[0], keys[1]]);
  assert.deepEqual(pickQuietBoardIdeas(keys, 1), [keys[1], keys[2]]);
  assert.deepEqual(pickQuietBoardIdeas(keys, 2), [keys[2], keys[0]]);
  assert.deepEqual(pickQuietBoardIdeas(keys, 3), pickQuietBoardIdeas(keys, 0));
  assert.deepEqual(pickQuietBoardIdeas([], 5), []);
});

test("quiet-board ideas: gone once a board has discussions, and never on general or staff boards", () => {
  assert.equal(createQuietBoardIdeas(toDom(makeFakeDocument()), "help", QUIET_BOARD_MAX_POSTS), null);
  for (const board of ["general", "updates", "polls", "nope"]) {
    assert.equal(createQuietBoardIdeas(toDom(makeFakeDocument()), board, 0), null, board);
  }
});

test("wiring: hint only under the home composer's picker; ideas only for members on the default view", () => {
  const composer = read("src/client/routes/composer.ts");
  assert.match(composer, /if \(boardPicker && boardSelect\) boardPicker\.after\(createBoardBlurb\(boardSelect, document\), createBoardHint\(boardSelect, bodyField, document\)\)/);
  const feed = read("src/client/routes/feed.ts");
  assert.match(feed, /if \(user && !board\.staffOnly && !route\.view\) \{\n\s+const ideas = createQuietBoardIdeas\(document, board\.slug, data\.feed\.posts\.length\);/);
});

test("css: both pieces wrap on small screens and respect [hidden]", () => {
  const css = read("public/styles.css");
  assert.match(css, /\.board-hint \{ display: flex; flex-wrap: wrap;/);
  assert.match(css, /\.board-hint\[hidden\], \.board-hint \[hidden\] \{ display: none; \}/);
  assert.match(css, /\.quiet-board-ideas \{/);
});

// ---- batch 2: board descriptions + boards in Browse ----

test("board blurb: says what the picked board is for and follows the pick", () => {
  const select = new FakeNode("select");
  select.value = "general";
  const line = createBoardBlurb(toDom(select), toDom(makeFakeDocument())) as unknown as FakeNode;
  const general = String(line.textContent);
  assert.ok(general.length > 0);
  select.value = "help";
  select.dispatch("change");
  assert.notEqual(String(line.textContent), general);
  assert.ok(String(line.className).includes("board-picker-blurb"));
});

test("browse menu: a labelled boards group links every board with its blurb as a title", () => {
  const group = createBoardMenuGroup(toDom(makeFakeDocument()), "header") as unknown as FakeNode;
  assert.equal(group.getAttribute("role"), "group");
  assert.equal(group.getAttribute("aria-labelledby"), "nav-header-group-boards");
  const links = Array.from(group.children).filter((child): child is FakeNode => child instanceof FakeNode && /^a$/i.test(child.tagName));
  assert.deepEqual(links.map((link) => link.href), BOARDS.map((board) => "/c/" + board.slug));
  for (const link of links) {
    assert.ok(String(link.title).length > 0, String(link.href));
    assert.equal(link.getAttribute("data-app-link"), "");
  }
});

test("wiring: boards group in desktop Browse and phone More; blurb under the picker; tab titles", () => {
  const nav = read("src/client/routes/account-nav.ts");
  assert.match(nav, /createBoardMenuGroup\(document, "header"\),\n\s+\.\.\.createMenuLinkGroups\(document, "header"\)/);
  assert.match(nav, /groups\.push\(createBoardMenuGroup\(document, "mobile"\)\);/);
  assert.match(read("src/client/routes/composer.ts"), /boardPicker\.after\(createBoardBlurb\(boardSelect, document\), createBoardHint\(/);
  assert.match(read("src/client/routes/feed.ts"), /if \(blurb\) tab\.title = blurb;/);
  assert.ok(JSON.parse(read("public/locales/en.json"))["nav.boards"]);
});
