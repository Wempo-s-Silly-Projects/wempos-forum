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

// The WCAG 2.2 rule for general and red flashes, on frames of plain pixels.
// docs/flash-check.md has the rule and how we read it. No page and no network
// in here, so the tests and the browser's worker run the very same code.

/** What stands for 10 degrees of sight. */
const VIEW_WIDTH = 341;
const VIEW_HEIGHT = 256;
/** A quarter of it may flash. */
export const MAX_AREA = (VIEW_WIDTH * VIEW_HEIGHT) / 4;
/** Three flashes are six changes. */
export const MAX_CHANGES = 6;
/** Goes up when the rule, or how we read it, changes. Older answers don't count then. */
export const RULE_VERSION = 1;

// Under 1% of that is a glint, and nobody has to count it.
const GLINT = MAX_AREA / 100;
const SECOND = 1000;
const STEP = 0.1;
const DARK = 0.8;
const RED_SHARE = 0.8;
const RED_DISTANCE = 0.2;
// So 0.1 stays 0.1 after rounding.
const TINY = 1e-6;
// A fine pattern has nothing as big as 4 pixels, and is even over 12: squares
// of 1, 2 and 3 pixels all fit in there a whole number of times.
const COARSE = 4;
const AROUND = 12;

const UP = 1;
const DOWN = 2;

// ---- areas ---------------------------------------------------------------------

/** Sums from the top left corner: rectangle() reads any rectangle's sum from it. */
function summed(width, height, values) {
  const row = width + 1;
  const sums = new Float64Array(row * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let line = 0;
    for (let x = 0; x < width; x += 1) {
      line += values[y * width + x];
      sums[(y + 1) * row + x + 1] = sums[y * row + x + 1] + line;
    }
  }
  return sums;
}

const rectangle = (sums, row, x0, y0, x1, y1) => sums[y1 * row + x1] - sums[y0 * row + x1] - sums[y1 * row + x0] + sums[y0 * row + x0];

/** The most of it that is on one 341 by 256 part of the screen. */
function busiestView(width, height, values) {
  const sums = summed(width, height, values);
  const w = Math.min(width, VIEW_WIDTH);
  const h = Math.min(height, VIEW_HEIGHT);
  let most = 0;
  for (let y = 0; y + h <= height; y += 1) {
    for (let x = 0; x + w <= width; x += 1) most = Math.max(most, rectangle(sums, width + 1, x, y, x + w, y + h));
  }
  return most;
}

// Near an edge the 12 by 12 around a pixel moves in, so it stays that big.
const aroundFrom = (at, length) => Math.max(0, Math.min(at - AROUND / 2, length - AROUND));

// A solid 4 by 4 block that goes one way is a real patch, not a fine pattern.
function solidPatches(width, height, fired) {
  const patch = new Uint8Array(width * height);
  // How many rows up to here had 4 pixels in a row going the same way.
  const rows = new Uint8Array(width);
  for (let y = 0; y < height; y += 1) {
    let run = 0;
    for (let x = 0; x < width; x += 1) {
      const at = y * width + x;
      const way = fired[at];
      run = way && x > 0 && fired[at - 1] === way ? run + 1 : Number(way > 0);
      if (run < COARSE) {
        rows[x] = 0;
        continue;
      }
      rows[x] = rows[x] && fired[at - width] === way ? Math.min(COARSE, rows[x] + 1) : 1;
      if (rows[x] < COARSE) continue;
      for (let up = 0; up < COARSE; up += 1) {
        const end = at - up * width;
        for (let back = 0; back < COARSE; back += 1) patch[end - back] = 1;
      }
    }
  }
  return patch;
}

/** Fills gaps of up to 3 pixels between two changes the same way, along one direction, where `belongs` says so. */
function fillGaps(fired, lines, length, lineStep, step, belongs) {
  for (let line = 0; line < lines; line += 1) {
    let last = -COARSE - 1;
    for (let place = 0; place < length; place += 1) {
      const at = line * lineStep + place * step;
      if (!fired[at]) continue;
      const gap = place - last - 1;
      if (gap > 0 && gap < COARSE && fired[at] === fired[at - (gap + 1) * step]) {
        for (let back = 1; back <= gap; back += 1) if (belongs(at - back * step) === fired[at]) fired[at - back * step] = fired[at];
      }
      last = place;
    }
  }
}

/**
 * Small dots, by what they look like together. Changes that are a fine,
 * balanced pattern go, and the gaps in a dithered patch come in. `size` says
 * how far each one went; down is negative.
 */
function blendDots(width, height, fired, size, step) {
  const patch = solidPatches(width, height, fired);
  const dots = [];
  for (let at = 0; at < fired.length; at += 1) if (fired[at] && !patch[at]) dots.push(at);
  if (dots.length === 0) return;
  const changes = new Uint8Array(fired.length);
  const sizes = new Float32Array(fired.length);
  for (let at = 0; at < fired.length; at += 1) {
    if (!fired[at]) continue;
    changes[at] = 1;
    sizes[at] = size[at];
  }
  const changed = summed(width, height, changes);
  const net = summed(width, height, sizes);
  const around = (sums, at) => {
    const x = aroundFrom(at % width, width);
    const y = aroundFrom(Math.floor(at / width), height);
    return rectangle(sums, width + 1, x, y, Math.min(width, x + AROUND), Math.min(height, y + AROUND));
  };
  const enough = (step - TINY) * Math.min(width, AROUND) * Math.min(height, AROUND);
  const belongs = (at) => {
    const together = around(net, at);
    if (Math.abs(together) < enough) return 0;
    return together > 0 ? UP : DOWN;
  };
  for (const at of dots) if (Math.abs(around(net, at)) < step * around(changed, at)) fired[at] = 0;
  fillGaps(fired, height, width, width, 1, belongs);
  fillGaps(fired, width, height, 1, width, belongs);
}

// ---- counting --------------------------------------------------------------------

/** One kind of flash: how often each pixel changed in the last second. */
function createTally(width, height) {
  const pixels = width * height;
  const counts = new Uint8Array(pixels);
  // How many pixels have at least that many changes.
  const atLeast = new Float64Array(256);
  const found = { held: false, area: 0, share: 0, changes: 0 };
  let recent = [];
  let wide = [];
  let lastWay = 0;

  function forget({ bits }) {
    for (let word = 0; word < bits.length; word += 1) {
      for (let left = bits[word]; left; left &= left - 1) {
        const at = word * 32 + 31 - Math.clz32(left & -left);
        atLeast[counts[at]] -= 1;
        counts[at] -= 1;
      }
    }
  }

  function count(now, fired) {
    const bits = new Int32Array(Math.ceil(pixels / 32));
    let net = 0;
    for (let at = 0; at < pixels; at += 1) {
      if (!fired[at]) continue;
      net += fired[at] === UP ? 1 : -1;
      if (counts[at] === 255) continue;
      bits[at >> 5] |= 1 << (at & 31);
      counts[at] += 1;
      atLeast[counts[at]] += 1;
    }
    recent.push({ at: now, bits });
    return net;
  }

  // A big change counts wherever it is, so flashes in different places add up.
  // Something that moves gets as much darker as brighter, and isn't one.
  function countWide(now, fired, net) {
    const way = net > 0 ? UP : DOWN;
    if (Math.abs(net) <= MAX_AREA || way === lastWay) return;
    const signed = new Int8Array(pixels);
    for (let at = 0; at < pixels; at += 1) if (fired[at]) signed[at] = fired[at] === way ? 1 : -1;
    if (busiestView(width, height, signed) <= MAX_AREA) return;
    wide.push(now);
    lastWay = way;
  }

  function judge() {
    const over = atLeast[MAX_CHANGES + 1];
    const inOneView = found.held || over <= MAX_AREA || (width <= VIEW_WIDTH && height <= VIEW_HEIGHT);
    const area = inOneView ? over : busiestView(width, height, counts.map((each) => (each > MAX_CHANGES ? 1 : 0)));
    found.area = Math.max(found.area, area);
    found.share = Math.max(found.share, over / pixels);
    let changes = wide.length;
    while (changes < 255 && atLeast[changes + 1] > MAX_AREA) changes += 1;
    found.changes = Math.max(found.changes, changes);
    found.held ||= area > MAX_AREA || wide.length > MAX_CHANGES;
  }

  return {
    found,
    add(now, fired) {
      const tooOld = ({ at }) => at <= now - SECOND;
      recent.filter(tooOld).forEach(forget);
      recent = recent.filter((change) => !tooOld(change));
      wide = wide.filter((at) => at > now - SECOND);
      countWide(now, fired, count(now, fired));
      judge();
    },
  };
}

// ---- light and colour --------------------------------------------------------------

const LINEAR = Float64Array.from({ length: 256 }, (_, value) => {
  const share = value / 255;
  return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
});

// sRGB to CIE XYZ (IEC 61966-2-1), as the two sums u' and v' need.
const WHITE = Object.freeze({ u: 0.1978, v: 0.4683 });
const PURE_RED = Object.freeze({ u: 0.4507, v: 0.5229 });
// Further from red than any colour is.
const NO_RED = 9;

/** Follows one picture, frame by frame. `paper` is what's behind its see-through parts, 0 to 255. */
function createMeter(width, height, paper) {
  const pixels = width * height;
  const general = createTally(width, height);
  const red = createTally(width, height);
  const fired = new Uint8Array(pixels);
  const firedRed = new Uint8Array(pixels);
  const size = new Float32Array(pixels);
  const sizeRed = new Float32Array(pixels);
  const before = new Uint32Array(pixels);
  // The valley and the peak since the last change, and which way that one went.
  const low = new Float32Array(pixels);
  const high = new Float32Array(pixels);
  const went = new Uint8Array(pixels);
  // The colour furthest from red and the reddest one since the last change.
  const [farU, farV, redU, redV] = Array.from({ length: 4 }, () => new Float32Array(pixels));
  // How far those two are from pure red.
  const [far, near] = Array.from({ length: 2 }, () => new Float32Array(pixels));
  const wentRed = new Uint8Array(pixels);
  let isFirst = true;
  let [ups, downs, redUps, redDowns] = [0, 0, 0, 0];

  function light(at, value) {
    if (isFirst) {
      low[at] = value;
      high[at] = value;
      return;
    }
    const rise = value - low[at];
    const fall = high[at] - value;
    if (went[at] !== UP && rise >= STEP - TINY && low[at] < DARK - TINY) {
      fired[at] = UP;
      size[at] = rise;
      ups += 1;
    } else if (went[at] !== DOWN && fall >= STEP - TINY && value < DARK - TINY) {
      fired[at] = DOWN;
      size[at] = -fall;
      downs += 1;
    } else {
      if (value < low[at]) low[at] = value;
      if (value > high[at]) high[at] = value;
      return;
    }
    went[at] = fired[at];
    low[at] = value;
    high[at] = value;
  }

  const apart = (u, v, otherU, otherV) => Math.sqrt((u - otherU) * (u - otherU) + (v - otherV) * (v - otherV));

  function colour(at, r, g, b) {
    const sum = r + g + b;
    const isRed = sum > 0 && r >= (RED_SHARE - TINY) * sum;
    const x = 0.4124 * r + 0.3576 * g + 0.1805 * b;
    const y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const under = x + 15 * y + 3 * (0.0193 * r + 0.1192 * g + 0.9505 * b);
    const u = under > 0 ? (4 * x) / under : WHITE.u;
    const v = under > 0 ? (9 * y) / under : WHITE.v;
    const away = apart(u, v, PURE_RED.u, PURE_RED.v);
    const toRed = isFirst || !isRed || wentRed[at] === UP ? 0 : apart(u, v, farU[at], farV[at]);
    const fromRed = isFirst || near[at] === NO_RED || wentRed[at] === DOWN ? 0 : apart(u, v, redU[at], redV[at]);
    if (toRed > RED_DISTANCE) {
      firedRed[at] = UP;
      sizeRed[at] = toRed;
      redUps += 1;
    } else if (fromRed > RED_DISTANCE) {
      firedRed[at] = DOWN;
      sizeRed[at] = -fromRed;
      redDowns += 1;
    }
    const startsOver = isFirst || firedRed[at] !== 0;
    if (firedRed[at]) wentRed[at] = firedRed[at];
    if (startsOver) near[at] = NO_RED;
    if (startsOver || away > far[at]) {
      far[at] = away;
      farU[at] = u;
      farV[at] = v;
    }
    if (isRed && away < near[at]) {
      near[at] = away;
      redU[at] = u;
      redV[at] = v;
    }
  }

  return {
    /** `picture` holds each pixel's four bytes, red first, as one number. */
    frame(now, picture) {
      [ups, downs, redUps, redDowns] = [0, 0, 0, 0];
      for (let at = 0; at < pixels; at += 1) {
        const pixel = picture[at];
        if (pixel === before[at] && !isFirst) continue;
        before[at] = pixel;
        const shown = (pixel >>> 24) / 255;
        const through = paper * (1 - shown);
        const r = LINEAR[Math.round((pixel & 255) * shown + through)];
        const g = LINEAR[Math.round(((pixel >>> 8) & 255) * shown + through)];
        const b = LINEAR[Math.round(((pixel >>> 16) & 255) * shown + through)];
        light(at, 0.2126 * r + 0.7152 * g + 0.0722 * b);
        colour(at, r, g, b);
      }
      isFirst = false;
      if (ups || downs) blendDots(width, height, fired, size, STEP);
      if (redUps || redDowns) blendDots(width, height, firedRed, sizeRed, RED_DISTANCE);
      if (ups || downs) {
        general.add(now, fired);
        fired.fill(0);
      }
      if (redUps || redDowns) {
        red.add(now, firedRed);
        firedRed.fill(0);
      }
    },
    found: () => ({ general: general.found, red: red.found }),
  };
}

// ---- a whole picture ------------------------------------------------------------------

// Browsers show a frame this short for a tenth of a second.
const TOO_SHORT = 10;
const SHOWN_INSTEAD = 100;
const TIMINGS = [(ms) => (ms <= TOO_SHORT ? SHOWN_INSTEAD : ms), (ms) => Math.max(ms, TOO_SHORT)];

function playOnce({ width, height, times, loops, draw }, paper, timing) {
  const meter = createMeter(width, height, paper);
  const lengths = times.map(timing);
  const once = lengths.reduce((sum, ms) => sum + ms, 0);
  // Over the seam and two seconds on: after that it's all the same again.
  const end = loops ? once + 2 * SECOND : once;
  let now = 0;
  while (now < end) {
    for (const [index, ms] of lengths.entries()) {
      if (now >= end) break;
      meter.frame(now, draw(index));
      now += ms;
    }
  }
  return meter.found();
}

const flashes = ({ changes }) => changes / 2;

/**
 * Measures { width, height, times, loops, isSeeThrough, draw }: `times` is how
 * long each frame shows in ms, `draw(index)` answers its pixels and is always
 * asked in order.
 *   verdict: "held" (over the limit), "small" (flashes, on an area that's
 *            allowed) or "clear"
 *   general, red: the most flashes in one second, over more than the area
 *   area: how many pixels flash too often, in one view; share: of the whole picture
 */
export function measureFlashes(picture) {
  const runs = [];
  for (const paper of picture.isSeeThrough ? [255, 0] : [255]) {
    for (const timing of picture.times.some((ms) => ms <= TOO_SHORT) ? TIMINGS : [TIMINGS[1]]) runs.push(playOnce(picture, paper, timing));
  }
  const both = runs.flatMap((run) => [run.general, run.red]);
  const worst = (read, from = both) => Math.max(...from.map(read));
  const area = worst((found) => found.area);
  return {
    verdict: both.some(({ held }) => held) ? "held" : area > GLINT ? "small" : "clear",
    general: worst(flashes, runs.map((run) => run.general)),
    red: worst(flashes, runs.map((run) => run.red)),
    area,
    share: worst((found) => found.share),
  };
}
