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

// The flash rule (docs/flash-check.md) on GIFs made here. Nothing is shown anywhere.
import assert from "node:assert/strict";
import { test } from "node:test";
import { checkFlashes } from "../public/js/core/flash-check.js";
import { MAX_AREA } from "../public/js/shared/flash-rule.js";
import { readMoving, stillOf } from "../public/js/shared/moving-picture.js";
import { makeGif } from "./helpers/gif.js";

const [BLACK, WHITE, RED, GREY, LESS_GREY, BRIGHT, BLUE] = [0, 1, 2, 3, 4, 5, 6];
// 90 is 0.1 brighter than black, 89 a bit less; 232 is just over 0.8.
const COLOURS = [[0, 0, 0], [255, 255, 255], [160, 0, 0], [90, 90, 90], [89, 89, 89], [232, 232, 232], [0, 0, 255]];
const SIDE = 160;

const blink = (first, second, ms, { count = 2, ...more } = {}) => ({
  width: SIDE, height: SIDE, colours: COLOURS, frames: Array.from({ length: count }, (_, index) => ({ ms, pixels: index % 2 ? second : first })), ...more,
});
const verdict = async (gif) => (await checkFlashes(makeGif(gif))).verdict;

test("three flashes in a second pass, more don't", async () => {
  assert.equal(await verdict(blink(BLACK, WHITE, 170)), "clear");
  assert.equal(await verdict(blink(BLACK, WHITE, 160)), "held");
  const found = await checkFlashes(makeGif(blink(BLACK, WHITE, 100)));
  assert.deepEqual([found.verdict, found.general, found.red, found.area, found.share], ["held", 5, 0, SIDE * SIDE, 1]);
});

test("only a change of 0.1 counts, and only with a side darker than 0.8", async () => {
  assert.equal(await verdict(blink(BLACK, GREY, 100)), "held");
  assert.equal(await verdict(blink(BLACK, LESS_GREY, 100)), "clear");
  assert.equal(await verdict(blink(BRIGHT, WHITE, 100)), "clear");
});

test("a dark red flash counts as red, blue doesn't", async () => {
  const red = await checkFlashes(makeGif(blink(BLACK, RED, 100)));
  assert.deepEqual([red.verdict, red.general, red.red], ["held", 0, 5]);
  assert.equal(await verdict(blink(BLACK, BLUE, 100)), "clear");
});

test("a small flash is allowed, and says how big it is", async () => {
  const patch = (area) => makeGif({
    ...blink(BLACK, WHITE, 100), width: 400, height: 300,
    frames: [BLACK, WHITE].map((colour) => ({ ms: 100, pixels: (x, y) => (y * 200 + x < area && x < 200 ? colour : GREY) })),
  });
  const small = await checkFlashes(patch(MAX_AREA));
  assert.deepEqual([small.verdict, small.area], ["small", MAX_AREA]);
  assert.equal((await checkFlashes(patch(MAX_AREA + 1))).verdict, "held");
});

test("only what fits in one view adds up", async () => {
  const corners = (gap) => ({
    ...blink(BLACK, WHITE, 100), width: 600, height: 150,
    frames: [BLACK, WHITE].map((colour) => ({ ms: 100, pixels: (x) => (x < 100 || (x >= gap && x < gap + 100) ? colour : GREY) })),
  });
  assert.equal(await verdict(corners(200)), "held");
  assert.equal(await verdict(corners(500)), "small");
});

test("a slow fade in small steps is one change", async () => {
  const steps = [0, 60, 85, 110, 130, 150, 130, 110, 85, 60];
  const fade = (ms) => ({ width: SIDE, height: SIDE, colours: steps.map((value) => [value, value, value]), frames: steps.map((_, pixels) => ({ ms, pixels })) });
  assert.equal(await verdict(fade(40)), "clear");
  assert.equal(await verdict(fade(20)), "held");
});

test("a fine checkerboard passes, squares of 4 pixels don't", async () => {
  const board = (square) => ({
    ...blink(BLACK, WHITE, 50),
    frames: [0, 1].map((turn) => ({ ms: 50, pixels: (x, y) => (Math.floor(x / square) + Math.floor(y / square) + turn) % 2 })),
  });
  for (const square of [1, 2, 3]) assert.equal(await verdict(board(square)), "clear", `squares of ${square}`);
  assert.equal(await verdict(board(4)), "held");
  // Fine, but not balanced: the whole of it gets brighter and darker.
  const dots = [0, 1].map((turn) => ({ ms: 50, pixels: (x, y) => (turn && (x + y) % 2 ? 1 : 0) }));
  assert.equal(await verdict({ ...blink(BLACK, WHITE, 50), frames: dots }), "held");
});

test("flashes in different places in one second add up", async () => {
  const at = (place) => ({ ms: 60, pixels: (x) => (place !== null && Math.floor(x / 160) === place ? WHITE : BLACK) });
  const frames = [0, null, 1, null, 2, null, 3, null].map(at);
  assert.equal(await verdict({ ...blink(BLACK, WHITE, 60), width: 640, frames }), "held");
  // One white square that jumps along gets as much darker as brighter.
  assert.equal(await verdict({ ...blink(BLACK, WHITE, 60), width: 1280, frames: [0, 1, 2, 3, 4, 5, 6, 7].map(at) }), "clear");
});

test("the jump back to the start counts when it repeats", async () => {
  const frames = [BLACK, WHITE, BLACK, WHITE, GREY].map((pixels, index) => ({ ms: index === 4 ? 400 : 100, pixels }));
  const gif = { ...blink(BLACK, WHITE, 100), frames };
  assert.equal(await verdict(gif), "clear");
  assert.equal(await verdict({ ...gif, frames: frames.map((frame) => ({ ...frame, ms: 60 })) }), "held");
  assert.equal(await verdict({ ...gif, loops: false, frames: frames.map((frame) => ({ ...frame, ms: 60 })) }), "clear");
});

test("frames without a time are measured the way a browser shows them", async () => {
  assert.equal(await verdict(blink(BLACK, WHITE, 0)), "held");
});

test("see-through parts are measured on white and on black", async () => {
  assert.equal(await verdict({ ...blink(WHITE, 9, 100), clear: 9, frames: [WHITE, 9].map((pixels) => ({ ms: 100, pixels, after: 2 })) }), "held");
  assert.equal(await verdict({ ...blink(BLACK, 9, 100), clear: 9, frames: [BLACK, 9].map((pixels) => ({ ms: 100, pixels, after: 2 })) }), "held");
  // Nothing is wiped here, so nothing changes.
  assert.equal(await verdict({ ...blink(BLACK, 9, 100), clear: 9 }), "clear");
});

test("a picture that can't be read isn't cleared", async () => {
  const gif = makeGif(blink(BLACK, BLACK, 100));
  assert.equal((await checkFlashes(gif)).verdict, "clear");
  assert.equal((await checkFlashes(gif.subarray(0, gif.length - 200))).verdict, "unreadable");
  const damaged = gif.slice();
  damaged.fill(0xff, gif.length - 300, gif.length - 100);
  assert.equal((await checkFlashes(damaged)).verdict, "unreadable");
});

test("a still is the first frame, byte for byte, and a picture that doesn't move stays the same", () => {
  const gif = makeGif({ ...blink(BLACK, WHITE, 100), width: 8, height: 4 });
  const still = stillOf(gif);
  const { frames, width, height, loops } = readMoving(still);
  assert.deepEqual([frames.length, width, height, loops], [1, 8, 4, false]);
  assert.ok(frames[0].pixels().every((pixel) => pixel === 0xff000000));
  assert.equal(stillOf(still), still);
  // Broken after the first frame: that one still shows. Broken before its end: nothing does.
  assert.deepEqual(stillOf(gif.subarray(0, gif.length - 4)), still);
  assert.equal(stillOf(gif.subarray(0, 830)), null);
  const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8);
  assert.equal(stillOf(jpeg), jpeg);
});
