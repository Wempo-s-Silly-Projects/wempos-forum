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

// The owner's page for saved web pages and for copying a forum that is still
// open: what it counts, what it asks and how a copy is kept. The page itself
// is walked through in tests/e2e/rescue.e2e.js.
import assert from "node:assert/strict";
import { test } from "node:test";
import { copyPages, duration } from "../public/js/desk/import-crawl.js";
import { coming, leftBehind, markOf, namesIn, timeZones } from "../public/js/desk/import-pages.js";
import { coverage, surveyPages } from "../public/js/import-readers/pages/assemble.js";
import { pagesOf } from "../public/js/import-readers/pages/rescue-run.js";
import { demoFiles } from "./helpers/teapot-talk.js";

const LOGIN_WALL = 2; // the closed board as a visitor saw it
const demo = async (files = demoFiles().toSpliced(LOGIN_WALL, 1)) => coverage(await surveyPages(pagesOf(files)));

test("what stays behind is counted, and nothing twice", async () => {
  const found = await demo();
  assert.deepEqual(leftBehind(found), [["import.lost.neverSaved", 213]], "the 2 posts nobody is sure about are asked about, not listed as lost");
  assert.deepEqual(leftBehind(await demo(demoFiles())), [["import.lost.neverSaved", 213], ["import.pages.closed", 2]], "with the login wall it's sure");
  const odd = { topicsNeverSaved: 2, promised: 9, posts: 5, closed: 1, waiting: 0, takenDown: 2, asked: 0, broken: 1, otherSite: 2, unread: 3 };
  assert.deepEqual(leftBehind(odd, 4), [["import.lost.neverSaved", 2], ["import.pages.closed", 1], ["import.lost.takenDown", 2], ["import.pages.notUsed", 10]]);
});

test("the count goes up only for boards with a tick", async () => {
  const found = await demo();
  assert.deepEqual(found.ask.map(({ id, posts }) => [id, posts]), [["3", 2]]);
  assert.deepEqual(coming(found, [], false), { posts: 16, topics: 4 });
  assert.deepEqual(coming(found, ["3"], false), { posts: 18, topics: 5 });
  assert.deepEqual(coming({ ...found, takenDown: 7 }, ["nope"], true), { posts: 23, topics: 4 });
});

test("names come one per line", () => {
  assert.deepEqual(namesIn(" Sir Drips \n\n\r\nmossy\r\n"), ["Sir Drips", "mossy"]);
});

test("the browser's own time zone comes first, and once", () => {
  const zones = timeZones("Europe/Vienna");
  assert.equal(zones[0], "Europe/Vienna");
  assert.ok(zones.includes("UTC") && zones.includes("America/New_York"));
  assert.equal(new Set(zones).size, zones.length);
});

test("the mark tells other answers apart, not another order, and holds no names", async () => {
  const answers = { openBoards: ["3", "5"], leaveOut: { names: ["Sir Drips", "mossy"] }, keepTakenDown: false, zone: null };
  const mark = await markOf(answers);
  assert.match(mark, /^[0-9a-f]{64}$/);
  assert.equal(await markOf({ ...answers, openBoards: ["5", "3"], leaveOut: { names: ["mossy", "sir drips"] } }), mark);
  for (const change of [{ openBoards: ["3"] }, { leaveOut: { names: [] } }, { keepTakenDown: true }, { zone: { name: "UTC" } }]) assert.notEqual(await markOf({ ...answers, ...change }), mark);
});

test("how long is said in the reader's language", () => {
  assert.equal(duration(5, "en"), "1 minute");
  assert.equal(duration(90, "en"), "2 minutes");
  assert.equal(duration(9000, "en"), "3 hours");
  assert.equal(duration(9000, "de"), "3 Stunden");
});

function fakeStore() {
  const kept = { pages: [], states: 0, state: null };
  return { kept, keep: async ({ url }) => { kept.pages.push(url); }, keepState: async (state) => { kept.states += 1; kept.state = structuredClone(state); } };
}
async function* somePages(state, many) {
  for (let i = 1; i <= many; i += 1) {
    state.done = i;
    yield { url: `https://old.example/${i}` };
  }
  state.isOver = true;
}

test("a copy keeps every page, and its state now and then and at the end", async () => {
  const [state, store] = [{ done: 0, isOver: false }, fakeStore()];
  assert.equal(await copyPages(somePages(state, 25), state, store, new AbortController().signal), true);
  assert.deepEqual([store.kept.pages.length, store.kept.states, store.kept.state], [25, 3, { done: 25, isOver: true }]);
});

test("pausing keeps what came, and a real mistake is still loud", async () => {
  const [state, store, stop] = [{ done: 0, isOver: false }, fakeStore(), new AbortController()];
  const { keep } = store;
  store.keep = async (page) => { await keep(page); if (store.kept.pages.length === 3) stop.abort(); };
  assert.equal(await copyPages(somePages(state, 25), state, store, stop.signal), false);
  assert.deepEqual([store.kept.pages.length, store.kept.state.done], [3, 3]);
  const breaks = { keep: async () => { throw new Error("disk full"); }, keepState: async () => {} };
  await assert.rejects(copyPages(somePages(state, 2), state, breaks, new AbortController().signal), /disk full/);
});
