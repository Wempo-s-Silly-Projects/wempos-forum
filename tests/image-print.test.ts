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

// Image prints (api/core/image-print.ts): altered copies of one picture match,
// other pictures don't. Every picture here is drawn by code, so no image files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { comparePrints, makePrint, printMatcher, sealPrint, PRINT_SIZE, PRINT_VERSION } from "../api/core/image-print.ts";

interface Picture {
  readonly rgba: Uint8Array;
  readonly width: number;
  readonly height: number;
}
/** Brightness 0..255 at any (fractional) spot. */
type Scene = (x: number, y: number) => number;

function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return state / 0x7fffffff;
  };
}

/** Overlapping soft blobs and hard-edged boxes on a W x H canvas. */
function scene(seed: number, { boxes = 45, blobs = 40, W = 240, H = 180 } = {}): Scene {
  const random = seeded(seed * 7919 + 13);
  random();
  const between = (lo: number, hi: number): number => lo + random() * (hi - lo);
  const soft = Array.from({ length: blobs }, () => ({ x: between(0, W), y: between(0, H), r: between(5, 22), v: between(-90, 90) }));
  const hard = Array.from({ length: boxes }, () => ({ x: between(0, W), y: between(0, H), w: between(4, 26), h: between(4, 26), v: between(-70, 70) }));
  return (x, y) => {
    let light = 128;
    for (const b of soft) light += b.v * Math.exp(-((x - b.x) ** 2 + (y - b.y) ** 2) / (b.r * b.r));
    for (const b of hard) if (Math.abs(x - b.x) < b.w / 2 && Math.abs(y - b.y) < b.h / 2) light += b.v;
    return Math.max(0, Math.min(255, light));
  };
}

function draw(width: number, height: number, light: Scene): Picture {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0, i = 0; y < height; y++) {
    for (let x = 0; x < width; x++, i += 4) {
      // 2x2 samples per pixel, like a real downscale.
      const v = (light(x + 0.25, y + 0.25) + light(x + 0.75, y + 0.25) + light(x + 0.25, y + 0.75) + light(x + 0.75, y + 0.75)) / 4;
      rgba.set([v, v, v, 255], i);
    }
  }
  return { rgba, width, height };
}

function print({ rgba, width, height }: Picture): Uint8Array {
  const made = makePrint(rgba, width, height);
  assert.ok(made, "expected a print");
  return made;
}

const base = scene(1);
const picture = draw(240, 180, base);
const original = print(picture);

/** Noise of +-size per pixel, about what strong JPEG compression does. */
function noisy(from: Picture, size: number, seed = 5): Picture {
  const random = seeded(seed);
  const rgba = from.rgba.map((v, i) => (i % 4 === 3 ? v : Math.max(0, Math.min(255, v + (random() - 0.5) * 2 * size))));
  return { ...from, rgba };
}

/** The picture inside an app-like frame: bars, a dark side, rows of "text". */
function framed(inside: Scene, seed: number): Picture {
  const random = seeded(seed);
  const ink = Array.from({ length: 60 * 256 }, () => random() < 0.45);
  return draw(256, 160, (x, y) => {
    if (x >= 60 && x < 188 && y >= 24 && y < 120) return inside((x - 60) * (240 / 128), (y - 24) * (180 / 96));
    if (y < 12) return 210;
    if (x < 44) return Math.floor(y / 5) % 3 === 0 && ink[Math.floor(y / 5) * 256 + Math.floor(x / 2)] ? 200 : 35;
    return Math.floor(y / 4) % 2 === 0 && ink[Math.floor(y / 4) * 256 + Math.floor(x / 2)] ? 40 : 250;
  });
}

const altered: Record<string, Picture> = {
  identical: picture,
  "resized to 60%": draw(144, 108, (x, y) => base(x / 0.6, y / 0.6)),
  "resized to 80% and darker": draw(192, 144, (x, y) => base(x / 0.8, y / 0.8) * 0.7),
  "cropped to half": draw(240, 180, (x, y) => base(40 + x * 0.71, 25 + y * 0.71)),
  "inside a larger frame": framed(base, 3),
  mirrored: draw(240, 180, (x, y) => base(240 - x, y)),
  "mirrored and cropped": draw(240, 180, (x, y) => base(220 - x * 0.75, 20 + y * 0.75)),
  "turned a quarter": draw(180, 240, (x, y) => base(y, 180 - x)),
  "tilted 4 degrees": draw(240, 180, (x, y) => {
    const [dx, dy, c, s] = [x - 120, y - 90, Math.cos(0.07), Math.sin(0.07)];
    return base(120 + dx * c + dy * s, 90 - dx * s + dy * c);
  }),
  "low contrast": draw(240, 180, (x, y) => 70 + base(x, y) * 0.5),
  noisy: noisy(picture, 14),
};

for (const [name, copy] of Object.entries(altered)) {
  test(`image print: ${name} is a copy, in either order`, () => {
    const other = print(copy);
    const there = comparePrints(original, other);
    const back = comparePrints(other, original);
    assert.equal(there.verdict, "copy");
    assert.equal(back.verdict, "copy");
    assert.ok(Math.abs(there.score - back.score) < 0.1, `${there.score} vs ${back.score}`);
    assert.deepEqual(printMatcher(original)(other), there);
  });
}

test("image print: a picture matches itself and a plain rescale, also when smooth and low in detail", () => {
  for (const seed of [21, 22, 23]) {
    const smooth = scene(seed, { boxes: 0, blobs: 50, W: 200, H: 150 });
    const whole = print(draw(200, 150, smooth));
    assert.equal(comparePrints(whole, whole).verdict, "copy");
    for (const k of [0.9, 0.8]) {
      const small = print(draw(200 * k, 150 * k, (x, y) => smooth(x / k, y / k) * k));
      assert.equal(comparePrints(whole, small).verdict, "copy", `seed ${seed}, scale ${k}`);
    }
  }
});

test("image print: unrelated pictures don't match, sealed or not", () => {
  const prints = Array.from({ length: 14 }, (_, i) => print(draw(200, 150, scene(100 + i, { boxes: i % 2 ? 40 : 0 }))));
  const seals = prints.map(sealPrint);
  prints.forEach((a, i) => prints.forEach((b, j) => {
    if (i === j) return;
    assert.deepEqual(comparePrints(a, b), { verdict: "none", score: 0 }, `${i} vs ${j}`);
    assert.equal(comparePrints(seals[i] ?? a, b).verdict, "none", `sealed ${i} vs ${j}`);
  }));
});

test("image print: two photos inside the same app frame are never a copy", () => {
  const one = print(framed(scene(31), 9));
  const two = print(framed(scene(32), 9));
  assert.notEqual(comparePrints(one, two).verdict, "copy");
  assert.notEqual(comparePrints(sealPrint(one), two).verdict, "copy");
});

test("image print: blank, tiny and mis-sized pictures have no print", () => {
  assert.equal(makePrint(draw(200, 150, () => 90).rgba, 200, 150), null);
  assert.equal(makePrint(noisy(draw(200, 150, () => 90), 1).rgba, 200, 150), null);
  assert.equal(makePrint(draw(20, 20, base).rgba, 20, 20), null);
  assert.equal(makePrint(picture.rgba, 240, 181), null);
  assert.equal(makePrint(picture.rgba, 240.5, 180), null);
  assert.equal(makePrint(new Uint8Array(300 * 100 * 4), 300, 100), null);
  assert.equal(makePrint(new Uint8Array(0), 0, 0), null);
});

test("image print: broken or other-version prints are 'none' and never throw", () => {
  const otherVersion = original.slice();
  otherVersion[0] = PRINT_VERSION + 1;
  const wrongCount = original.slice();
  wrongCount[3] = 1;
  const badLevels = original.slice();
  badLevels.fill(255, 8); // right length, nonsense inside
  const broken = [new Uint8Array(0), new Uint8Array(5), original.slice(0, -1), new Uint8Array([...original, 0]), otherVersion, wrongCount, badLevels];
  for (const bad of broken) {
    assert.equal(comparePrints(original, bad).verdict, "none");
    assert.equal(comparePrints(bad, original).verdict, "none");
  }
  assert.equal(sealPrint(otherVersion).length, 0);
});

test("image print: same pixels, same bytes, and small enough to store", () => {
  assert.deepEqual(print(picture), original);
  assert.equal(original[0], PRINT_VERSION);
  assert.ok(original.length <= 12 * 1024);
  const full = print(draw(PRINT_SIZE, PRINT_SIZE, scene(4, { boxes: 200, W: 256, H: 256 })));
  assert.ok(full.length <= 12 * 1024, String(full.length));
});

test("image print: a print can sit anywhere in a bigger buffer", () => {
  const shelf = new Uint8Array(original.length + 7);
  shelf.set(original, 3);
  assert.equal(comparePrints(shelf.subarray(3, 3 + original.length), original).verdict, "copy");
});

test("image print: a sealed print has no thumbnail left and still finds copies", () => {
  const sealed = sealPrint(original);
  const count = original[3] ?? 0;
  assert.equal(sealed.length, 8 + count * 35);
  assert.equal(original.length - sealed.length, (original[4] ?? 0) * (original[5] ?? 0));
  assert.deepEqual([...sealed.subarray(4, 8)], [0, 0, 0, 0]);
  assert.equal(sealed.buffer.byteLength, sealed.length, "the thumbnail isn't left behind in the buffer");
  assert.deepEqual(sealPrint(sealed), sealed);
  for (const name of ["identical", "resized to 60%", "resized to 80% and darker", "noisy", "mirrored"]) {
    const other = print(altered[name] ?? picture);
    assert.equal(comparePrints(sealed, other).verdict, "copy", name);
    assert.equal(comparePrints(other, sealed).verdict, "copy", name);
    assert.equal(comparePrints(sealed, sealPrint(other)).verdict, "copy", name);
  }
});
