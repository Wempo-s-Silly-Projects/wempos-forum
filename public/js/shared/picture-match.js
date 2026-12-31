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

// Smaller copies of a picture: how one is drawn, and whether it still shows
// the same picture. The writer's browser and the Worker both run this file:
// the browser to make copies that will pass, the Worker to not have to believe
// it (docs/picture-sizes.md).
//
// Pictures here are { data, width, height }: RGBA bytes, not premultiplied,
// the way a canvas hands them over.

/** The longest side of each copy, in dots. */
export const COPY_SIDES = Object.freeze([640, 960, 1600]);

/** The width and height of a copy whose longest side is `side`. */
export function copySize(width, height, side) {
  const scale = Math.min(1, side / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

// ---- drawing it smaller -------------------------------------------------------

// Which old dots each new dot covers, and how much of each.
function shares(from, to) {
  const step = from / to;
  const starts = new Int32Array(to + 1);
  const index = [];
  const share = [];
  for (let at = 0; at < to; at += 1) {
    starts[at] = index.length;
    const [begin, end] = [at * step, Math.min(from, (at + 1) * step)];
    for (let old = Math.floor(begin); old < end; old += 1) {
      const covered = Math.min(end, old + 1) - Math.max(begin, old);
      if (covered <= 1e-9) continue;
      index.push(old);
      share.push(covered / step);
    }
  }
  starts[to] = index.length;
  return { starts, index: Int32Array.from(index), share: Float32Array.from(share) };
}

/**
 * The picture at a smaller size, premultiplied, as { data: Float32Array,
 * width, height }. Every new dot is the average of all the old dots under it,
 * so nothing in the big one can hide between the dots of the small one.
 */
export function reduce({ data, width, height }, to) {
  const across = shares(width, to.width);
  const down = shares(height, to.height);
  const out = new Float32Array(to.width * to.height * 4);
  const row = new Float32Array(to.width * 4);
  let ready = -1;
  for (let y = 0; y < to.height; y += 1) {
    for (let d = down.starts[y]; d < down.starts[y + 1]; d += 1) {
      const old = down.index[d];
      if (old !== ready) {
        ready = old;
        const base = old * width * 4;
        for (let x = 0; x < to.width; x += 1) {
          let [r, g, b, a] = [0, 0, 0, 0];
          for (let s = across.starts[x]; s < across.starts[x + 1]; s += 1) {
            const i = base + across.index[s] * 4;
            const seen = across.share[s] * data[i + 3];
            r += data[i] * seen;
            g += data[i + 1] * seen;
            b += data[i + 2] * seen;
            a += seen;
          }
          row[x * 4] = r / 255;
          row[x * 4 + 1] = g / 255;
          row[x * 4 + 2] = b / 255;
          row[x * 4 + 3] = a;
        }
      }
      const part = down.share[d];
      const start = y * to.width * 4;
      for (let i = 0; i < row.length; i += 1) out[start + i] += row[i] * part;
    }
  }
  return { data: out, width: to.width, height: to.height };
}

/** Back to plain RGBA bytes, for a canvas. */
export function toBytes({ data, width, height }) {
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3];
    if (alpha <= 0) continue;
    const back = 255 / alpha;
    out[i] = data[i] * back;
    out[i + 1] = data[i + 1] * back;
    out[i + 2] = data[i + 2] * back;
    out[i + 3] = alpha;
  }
  return { data: out, width, height };
}

// ---- is it the same picture? ---------------------------------------------------

// Saving a picture changes it a little everywhere, like noise. Showing
// something else changes neighbouring dots together. So the check looks at
// blocks of several sizes: the bigger the block, the less its average may move.
// The numbers are steps of brightness out of 255; tests/picture-match.test.js
// and docs/picture-sizes.md say where they come from.
const BLOCK = 4;
const LIMITS = Object.freeze([
  // [blocks across, brightness, colour, extra where the picture itself is busy]
  { across: 1, light: 7, colour: 14, busy: 0.3 },
  { across: 2, light: 3.5, colour: 8, busy: 0.12 },
  { across: 4, light: 2, colour: 5, busy: 0.05 },
  { across: 8, light: 1.5, colour: 4, busy: 0.02 },
]);
// Single dots inside a block. Colour gets more room: photo formats keep it at half the size.
const NOISE = Object.freeze({ light: 6, colour: 28, busy: 0.4, colourBusy: 0.7 });


const hasHoles = ({ data }) => {
  for (let i = 3; i < data.length; i += 4) if (data[i] < 254.5) return true;
  return false;
};

function blockSums(wanted, copy, white) {
  const { width, height } = wanted;
  const cols = Math.ceil(width / BLOCK);
  const rows = Math.ceil(height / BLOCK);
  // Per block: dots, the change of light, blue and red, and what it takes to know how busy it is.
  const field = () => new Float32Array(cols * rows);
  const sums = { cols, rows, n: field(), light: field(), blue: field(), red: field(), value: field(), square: field() };
  const [lightNoise, colourNoise] = [field(), field()];
  const [a, b] = [wanted.data, copy.data];
  for (let y = 0; y < height; y += 1) {
    const line = Math.floor(y / BLOCK) * cols;
    for (let x = 0; x < width; x += 1) {
      const at = line + Math.floor(x / BLOCK);
      const i = (y * width + x) * 4;
      const addA = white ? 255 - a[i + 3] : 0;
      const addB = white ? 255 - b[i + 3] : 0;
      const light = 0.299 * a[i] + 0.587 * a[i + 1] + 0.114 * a[i + 2] + addA;
      const lightB = 0.299 * b[i] + 0.587 * b[i + 1] + 0.114 * b[i + 2] + addB;
      const change = lightB - light;
      const blue = 0.564 * (b[i + 2] + addB - lightB - a[i + 2] - addA + light);
      const red = 0.713 * (b[i] + addB - lightB - a[i] - addA + light);
      sums.n[at] += 1;
      sums.light[at] += change;
      sums.blue[at] += blue;
      sums.red[at] += red;
      sums.value[at] += light;
      sums.square[at] += light * light;
      lightNoise[at] += change * change;
      colourNoise[at] += blue * blue + red * red;
    }
  }
  return { ...sums, lightNoise, colourNoise };
}

// How far over its limit the worst block is: up to 1 is fine.
function worstAverage(sums, { across, light, colour, busy }) {
  const { cols, rows } = sums;
  const step = Math.max(1, across / 2);
  let worst = 0;
  for (let top = 0; top === 0 || top + across <= rows + step - 1; top += step) {
    for (let left = 0; left === 0 || left + across <= cols + step - 1; left += step) {
      let [n, l, b, r, value, square] = [0, 0, 0, 0, 0, 0];
      for (let y = top; y < Math.min(rows, top + across); y += 1) {
        for (let x = left; x < Math.min(cols, left + across); x += 1) {
          const at = y * cols + x;
          n += sums.n[at];
          l += sums.light[at];
          b += sums.blue[at];
          r += sums.red[at];
          value += sums.value[at];
          square += sums.square[at];
        }
      }
      if (!n) continue;
      const spread = Math.sqrt(Math.max(0, square / n - (value / n) ** 2));
      const over = Math.max(Math.abs(l / n) / (light + busy * spread), Math.max(Math.abs(b), Math.abs(r)) / n / (colour + busy * spread));
      if (over > worst) worst = over;
    }
  }
  return worst;
}

function worstNoise({ n, value, square, lightNoise, colourNoise, cols, rows }) {
  let worst = 0;
  // The busiest neighbour counts too: an edge next door leaves ripples here.
  const spread = new Float32Array(n.length);
  for (let at = 0; at < n.length; at += 1) spread[at] = Math.sqrt(Math.max(0, square[at] / n[at] - (value[at] / n[at]) ** 2));
  for (let y = 0; y < rows; y += 1) {
    for (let x = 0; x < cols; x += 1) {
      let busy = 0;
      for (let v = Math.max(0, y - 1); v <= Math.min(rows - 1, y + 1); v += 1) {
        for (let u = Math.max(0, x - 1); u <= Math.min(cols - 1, x + 1); u += 1) busy = Math.max(busy, spread[v * cols + u]);
      }
      const at = y * cols + x;
      const over = Math.max(
        Math.sqrt(lightNoise[at] / n[at]) / (NOISE.light + NOISE.busy * busy),
        Math.sqrt(colourNoise[at] / n[at]) / (NOISE.colour + NOISE.colourBusy * busy),
      );
      if (over > worst) worst = over;
    }
  }
  return worst;
}

/**
 * How different a copy is from what it should be (both premultiplied, from
 * reduce(), and the same size). Up to 1 it shows the same picture.
 */
export function difference(wanted, copy) {
  if (wanted.width !== copy.width || wanted.height !== copy.height) return Infinity;
  const pages = hasHoles(wanted) || hasHoles(copy) ? [false, true] : [false];
  return Math.max(...pages.flatMap((white) => {
    const sums = blockSums(wanted, copy, white);
    return [worstNoise(sums), ...LIMITS.map((limit) => worstAverage(sums, limit))];
  }));
}

/** Plain RGBA bytes as reduce() would have them. */
export const premultiplied = (picture) => reduce(picture, picture);

// ---- moving pictures --------------------------------------------------------------

// Browsers show a frame of 10 ms or less for 100 ms, so that's what it is.
export const frameTime = (ms) => (ms <= 10 ? 100 : Math.round(ms));

// ---- until it's there ----------------------------------------------------------------

const BLUR_SIDE = 6;

/** A few colours that stand in for a picture while it loads, as base64: width, height, then red, green, blue for each. Empty when you can see through it. */
export function blurOf(picture) {
  const size = copySize(picture.width, picture.height, BLUR_SIDE);
  const small = reduce(picture, size);
  if (hasHoles(small)) return "";
  const { data } = toBytes(small);
  const colours = Array.from({ length: size.width * size.height }, (_, dot) => [...data.subarray(dot * 4, dot * 4 + 3)]).flat();
  return btoa(String.fromCharCode(size.width, size.height, ...colours));
}
