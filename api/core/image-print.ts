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

// Image fingerprints that find ALTERED copies of one picture (TAKE IT DOWN Act
// removals): resized, re-encoded, cropped, screenshotted, mirrored, recoloured,
// captioned, slightly rotated or turned. Pure maths: no network, no storage, no
// randomness. A full print holds a tiny greyscale thumbnail, so it is as
// private as the picture itself; sealPrint takes the thumbnail out.
//
// Over the usual 800 lines on purpose: making and matching share the print
// layout, the pyramid constants and the turn tables, and have to change (and
// bump PRINT_VERSION) together.
//
// How it works (own code, published ideas):
// 1. makePrint finds blob/corner points on an image pyramid (determinant of
//    Hessian, Lindeberg 1998 / Bay et al. "SURF" 2006), spread over a grid, and
//    describes each with an upright 256-bit BRIEF (Calonder et al. 2010).
//    The sampling pattern is closed under the 8 flips and quarter turns, so a
//    mirrored or turned picture is the same bits with its 32-bit words swapped.
// 2. A matcher looks up near-equal descriptors in hash tables (locality
//    sensitive hashing, Indyk & Motwani 1998), then looks for one shift + scale
//    + small rotation that many of them agree on (RANSAC, Fischler & Bolles
//    1981, but trying pairs in a fixed order).
// 3. The two thumbnails are laid over each other with that transform and
//    correlated block by block. Two screenshots of one app share their buttons
//    but not the photo in the middle; a whole patch that disagrees (a "hole")
//    rules out "copy". Sealed prints use the points alone for this.
//
// Known limit: two screenshots of one page that differ only in a small photo
// (under about a fifth of the frame) can still come out as "copy".

/* eslint-disable @typescript-eslint/no-non-null-assertion --
   typed-array reads in hot per-pixel loops; every index is bounded by its loop
   or by the length check in parse(), and a runtime check per read costs speed */

/** The caller scales pictures down (never up) to fit in this square. */
export const PRINT_SIZE = 256;
/** First byte of every print; other versions never match. */
export const PRINT_VERSION = 1;

export type PrintVerdict = "copy" | "maybe" | "none";
export interface PrintMatch {
  readonly verdict: PrintVerdict;
  /** 0 (nothing in common) to 1 (certain); only for sorting and showing. */
  readonly score: number;
}

// Print layout: version, width-1, height-1, point count, thumbnail width,
// thumbnail height, 2 spare bytes; then 32 bytes per point (descriptor), 3
// bytes per point (x, y, pyramid level), then the thumbnail.
const HEADER = 8;
const WORDS = 8;
const DESCRIPTOR_BYTES = WORDS * 4;
const POINT_BYTES = 3;
const THUMB_SIZE = 56;

const MIN_SIDE = 32;
const MIN_LONG_SIDE = 64;
const MIN_DEVIATION = 2.5;

const LEVEL_STEP = 2 ** (1 / 3);
/** How many points each pyramid level may keep; the sum must stay <= 255. */
const LEVEL_QUOTA = [60, 55, 45, 38, 27, 18, 12] as const;
const PATCH_RADIUS = 12;
const GRID = 8;
const PER_CELL = 4;
const MIN_RESPONSE = 6;

/** The 8 flips and quarter turns as [xx, xy, yx, yy] matrices. */
const TURNS: readonly (readonly [number, number, number, number])[] = [
  [1, 0, 0, 1], [-1, 0, 0, 1], [0, -1, 1, 0], [-1, 0, 0, -1],
  [0, 1, -1, 0], [1, 0, 0, -1], [0, 1, 1, 0], [0, -1, -1, 0],
];

/**
 * 32 base point pairs [ax, ay, bx, by], picked greedily from 1500 random ones
 * for bits that are balanced and independent (as in ORB, Rublee et al. 2011),
 * measured on ordinary landscape, building and object photos.
 */
const BASE_PAIRS: readonly (readonly [number, number, number, number])[] = [
  [-5, -1, -11, 2], [-2, 7, -8, 6], [1, -11, -5, -12], [-5, -4, 1, -3],
  [-11, -12, -3, -12], [-5, 5, -11, 6], [10, 1, 0, 4], [9, 9, -5, 5],
  [12, 8, 4, 10], [-12, 3, -6, 6], [12, 2, 5, 2], [-2, -1, 12, 2],
  [-2, -7, 6, -3], [-7, 7, -1, 4], [2, 10, 8, 12], [-10, 10, -4, 8],
  [-10, 8, 3, 12], [-12, -7, -2, -2], [-3, -2, -9, -2], [11, 0, 6, -4],
  [5, 1, -7, 3], [6, 7, -1, 7], [-3, 7, 2, 1], [-10, -4, 3, -5],
  [-3, 12, 5, 11], [-12, 6, 3, 3], [12, 12, 1, 5], [-2, 12, 8, 2],
  [0, 2, -8, 2], [12, 6, 3, -3], [-9, -7, -1, -6], [-6, 1, 6, -7],
];

/** 256 point pairs (ax, ay, bx, by): the base pairs under each of the 8 turns. */
function buildPattern(): Int8Array {
  const flat = TURNS.flatMap(([xx, xy, yx, yy]) => BASE_PAIRS.flatMap(([ax, ay, bx, by]) => [
    xx * ax + xy * ay, yx * ax + yy * ay, xx * bx + xy * by, yx * bx + yy * by,
  ]));
  return Int8Array.from(flat);
}

/** WORD_FROM[turn * 8 + word]: where a turned descriptor finds that word. */
function buildWordSwaps(): Uint8Array {
  const swaps = new Uint8Array(TURNS.length * WORDS);
  TURNS.forEach(([hx, hxy, hyx, hy], turn) => {
    TURNS.forEach(([gx, gxy, gyx, gy], word) => {
      // The turn's inverse is its transpose.
      const m = [hx * gx + hyx * gyx, hx * gxy + hyx * gy, hxy * gx + hy * gyx, hxy * gxy + hy * gy];
      swaps[turn * WORDS + word] = TURNS.findIndex((t) => t.every((v, i) => v === m[i]));
    });
  });
  return swaps;
}

const PATTERN = buildPattern();
const WORD_FROM = buildWordSwaps();

interface Layer {
  readonly pixels: Float32Array;
  readonly width: number;
  readonly height: number;
}

function toGrey(rgba: Uint8Array, width: number, height: number): Layer {
  const pixels = new Float32Array(width * height);
  for (let i = 0, p = 0; i < pixels.length; i++, p += 4) {
    pixels[i] = rgba[p]! * 0.299 + rgba[p + 1]! * 0.587 + rgba[p + 2]! * 0.114;
  }
  return { pixels, width, height };
}

/** Standard deviation, read from every third pixel: plenty for "is it blank". */
function deviation(pixels: Float32Array): number {
  const count = Math.ceil(pixels.length / 3);
  let sum = 0;
  let squares = 0;
  for (let i = 0; i < pixels.length; i += 3) {
    const v = pixels[i]!;
    sum += v;
    squares += v * v;
  }
  const mean = sum / count;
  return Math.sqrt(Math.max(0, squares / count - mean * mean));
}

/** Bilinear resize; steps are small (1.26x) so nothing aliases. */
function shrink(from: Layer, width: number, height: number): Layer {
  const pixels = new Float32Array(width * height);
  const stepX = from.width / width;
  const stepY = from.height / height;
  const left = new Int32Array(width);
  const part = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const sx = Math.max(0, Math.min(from.width - 1.001, (x + 0.5) * stepX - 0.5));
    left[x] = sx;
    part[x] = sx - Math.floor(sx);
  }
  const source = from.pixels;
  for (let y = 0, i = 0; y < height; y++) {
    const sy = Math.max(0, Math.min(from.height - 1.001, (y + 0.5) * stepY - 0.5));
    const row = Math.floor(sy) * from.width;
    const fy = sy - Math.floor(sy);
    for (let x = 0; x < width; x++, i++) {
      const p = row + left[x]!;
      const fx = part[x]!;
      const top = source[p]! + (source[p + 1]! - source[p]!) * fx;
      const q = p + from.width;
      const bottom = source[q]! + (source[q + 1]! - source[q]!) * fx;
      pixels[i] = top + (bottom - top) * fy;
    }
  }
  return { pixels, width, height };
}

/** 5x5 binomial blur; the 2-pixel edge is left at 0 (points never go there). */
function blur(layer: Layer, scratch: Float32Array): Float32Array {
  const { pixels: s, width: w, height: h } = layer;
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let i = y * w + 2, end = y * w + w - 2; i < end; i++) {
      scratch[i] = (s[i - 2]! + s[i + 2]! + 4 * (s[i - 1]! + s[i + 1]!) + 6 * s[i]!) * 0.0625;
    }
  }
  const w2 = 2 * w;
  for (let y = 2; y < h - 2; y++) {
    for (let i = y * w + 2, end = y * w + w - 2; i < end; i++) {
      out[i] = (scratch[i - w2]! + scratch[i + w2]! + 4 * (scratch[i - w]! + scratch[i + w]!) + 6 * scratch[i]!) * 0.0625;
    }
  }
  return out;
}

/** Determinant of the Hessian per pixel: high on blobs and corners. */
function respond(smooth: Float32Array, width: number, height: number, out: Float32Array): void {
  const w2 = 2 * width;
  const edge = PATCH_RADIUS;
  for (let y = edge; y < height - edge; y++) {
    for (let i = y * width + edge, end = (y + 1) * width - edge; i < end; i++) {
      const twice = 2 * smooth[i]!;
      const xx = smooth[i - 2]! + smooth[i + 2]! - twice;
      const yy = smooth[i - w2]! + smooth[i + w2]! - twice;
      const xy = smooth[i - width - 1]! + smooth[i + width + 1]! - smooth[i - width + 1]! - smooth[i + width - 1]!;
      out[i] = xx * yy - xy * xy;
    }
  }
}

interface Peaks {
  /** GRID * GRID cells of PER_CELL slots, best first; score 0 = empty. */
  readonly score: Float32Array;
  readonly at: Int32Array;
}

/** Local maxima, the best few per grid cell, so one busy corner can't take all. */
function findPeaks(r: Float32Array, width: number, height: number): Peaks {
  const score = new Float32Array(GRID * GRID * PER_CELL);
  const at = new Int32Array(score.length);
  const lo = PATCH_RADIUS + 1;
  const cellW = GRID / (width - 2 * lo);
  const cellH = GRID / (height - 2 * lo);
  for (let y = lo; y < height - lo; y++) {
    const row = Math.floor((y - lo) * cellH) * GRID;
    for (let x = lo, i = y * width + lo; x < width - lo; x++, i++) {
      const v = r[i]!;
      if (v < MIN_RESPONSE || v <= r[i - 1]! || v < r[i + 1]! || v <= r[i - width]! || v < r[i + width]!) continue;
      if (v <= r[i - width - 1]! || v <= r[i - width + 1]! || v < r[i + width - 1]! || v < r[i + width + 1]!) continue;
      const first = (row + Math.floor((x - lo) * cellW)) * PER_CELL;
      let slot = first + PER_CELL - 1;
      if (v <= score[slot]!) continue;
      for (; slot > first && score[slot - 1]! < v; slot--) {
        score[slot] = score[slot - 1]!;
        at[slot] = at[slot - 1]!;
      }
      score[slot] = v;
      at[slot] = i;
    }
  }
  return { score, at };
}

/** Every cell's best point, then every cell's second best, ... up to quota. */
function pickPoints(peaks: Peaks, quota: number): number[] {
  const picked: number[] = [];
  for (let rank = 0; rank < PER_CELL && picked.length < quota; rank++) {
    const slots: number[] = [];
    for (let s = rank; s < peaks.score.length; s += PER_CELL) if (peaks.score[s]! > 0) slots.push(s);
    slots.sort((a, b) => peaks.score[b]! - peaks.score[a]! || a - b);
    for (const s of slots.slice(0, quota - picked.length)) picked.push(peaks.at[s]!);
  }
  return picked;
}

function describe(smooth: Float32Array, at: number, offsets: Int32Array, out: Uint32Array, start: number): void {
  for (let word = 0, p = 0; word < WORDS; word++) {
    let bits = 0;
    for (let bit = 0; bit < 32; bit++, p += 2) {
      bits = (bits << 1) | (smooth[at + offsets[p]!]! < smooth[at + offsets[p + 1]!]! ? 1 : 0);
    }
    out[start + word] = bits;
  }
}

interface Points {
  count: number;
  readonly words: Uint32Array;
  readonly places: Uint8Array;
}

function addLevel(layer: Layer, level: number, scratch: Float32Array, points: Points, full: Layer): void {
  const { width, height } = layer;
  const smooth = blur(layer, scratch);
  scratch.fill(0, 0, width * height);
  respond(smooth, width, height, scratch);
  const offsets = new Int32Array(PATTERN.length / 2);
  for (let i = 0; i < offsets.length; i++) offsets[i] = PATTERN[2 * i + 1]! * width + PATTERN[2 * i]!;
  for (const at of pickPoints(findPeaks(scratch, width, height), LEVEL_QUOTA[level]!)) {
    describe(smooth, at, offsets, points.words, points.count * WORDS);
    const place = points.count * POINT_BYTES;
    points.places[place] = Math.round((((at % width) + 0.5) * full.width) / width - 0.5);
    points.places[place + 1] = Math.round(((Math.floor(at / width) + 0.5) * full.height) / height - 0.5);
    points.places[place + 2] = level;
    points.count++;
  }
}

/** Area-averaged greyscale thumbnail that fits THUMB_SIZE. */
function makeThumb(grey: Layer): { data: Uint8Array; width: number; height: number } {
  const scale = Math.min(1, THUMB_SIZE / Math.max(grey.width, grey.height));
  const width = Math.max(1, Math.round(grey.width * scale));
  const height = Math.max(1, Math.round(grey.height * scale));
  const sums = new Float32Array(width * height);
  const counts = new Float32Array(width * height);
  const column = Uint8Array.from({ length: grey.width }, (_, x) => Math.floor(((x + 0.5) * width) / grey.width));
  for (let y = 0, i = 0; y < grey.height; y++) {
    const row = Math.floor(((y + 0.5) * height) / grey.height) * width;
    for (let x = 0; x < grey.width; x++, i++) {
      const cell = row + column[x]!;
      sums[cell] = sums[cell]! + grey.pixels[i]!;
      counts[cell] = counts[cell]! + 1;
    }
  }
  return { data: Uint8Array.from(sums, (sum, i) => Math.round(sum / counts[i]!)), width, height };
}

/**
 * Fingerprint a picture that was already scaled down to fit PRINT_SIZE.
 * Returns null when it's too small or too flat (blank) to recognise.
 */
export function makePrint(rgba: Uint8Array, width: number, height: number): Uint8Array | null {
  if (!Number.isInteger(width) || !Number.isInteger(height)) return null;
  if (Math.min(width, height) < MIN_SIDE || Math.max(width, height) < MIN_LONG_SIDE) return null;
  if (Math.max(width, height) > PRINT_SIZE || rgba.length < width * height * 4) return null;
  const grey = toGrey(rgba, width, height);
  if (deviation(grey.pixels) < MIN_DEVIATION) return null;
  const most = LEVEL_QUOTA.reduce((sum, n) => sum + n, 0);
  const points: Points = { count: 0, words: new Uint32Array(most * WORDS), places: new Uint8Array(most * POINT_BYTES) };
  const scratch = new Float32Array(width * height);
  let layer = grey;
  for (let level = 0; level < LEVEL_QUOTA.length; level++) {
    const w = Math.round(width / LEVEL_STEP ** level);
    const h = Math.round(height / LEVEL_STEP ** level);
    if (Math.min(w, h) < 2 * PATCH_RADIUS + 6) break;
    if (level > 0) layer = shrink(layer, w, h);
    addLevel(layer, level, scratch, points, grey);
  }
  return pack(grey, points);
}

function pack(grey: Layer, points: Points): Uint8Array {
  const { count } = points;
  const thumb = makeThumb(grey);
  const out = new Uint8Array(HEADER + count * (DESCRIPTOR_BYTES + POINT_BYTES) + thumb.data.length);
  out.set([PRINT_VERSION, grey.width - 1, grey.height - 1, count, thumb.width, thumb.height]);
  out.set(new Uint8Array(points.words.buffer, 0, count * DESCRIPTOR_BYTES), HEADER);
  out.set(points.places.subarray(0, count * POINT_BYTES), HEADER + count * DESCRIPTOR_BYTES);
  out.set(thumb.data, HEADER + count * (DESCRIPTOR_BYTES + POINT_BYTES));
  return out;
}

/**
 * The same print without its thumbnail, for keeping after a picture is removed.
 * What's left is yes/no light comparisons around up to 255 points: nothing to
 * look at. (Researchers can guess blurry outlines back from such bits, so still
 * keep it private.) Broken prints come back as an empty array.
 */
export function sealPrint(print: Uint8Array): Uint8Array {
  const parsed = parse(print);
  if (!parsed) return new Uint8Array(0);
  const sealed = print.slice(0, HEADER + parsed.count * (DESCRIPTOR_BYTES + POINT_BYTES));
  sealed.fill(0, 4, HEADER);
  return sealed;
}

interface Parsed {
  readonly width: number;
  readonly height: number;
  readonly count: number;
  readonly words: Uint32Array;
  readonly places: Uint8Array;
  readonly thumb: Uint8Array;
  readonly thumbW: number;
  readonly thumbH: number;
}

/** Read a print back; null when it's another version or broken. */
function parse(print: Uint8Array): Parsed | null {
  if (!(print instanceof Uint8Array) || print.length < HEADER || print[0] !== PRINT_VERSION) return null;
  const [, w = 0, h = 0, count = 0, thumbW = 0, thumbH = 0] = print;
  const places = HEADER + count * DESCRIPTOR_BYTES;
  const thumb = places + count * POINT_BYTES;
  const sealed = thumbW === 0 && thumbH === 0;
  if ((!sealed && (thumbW < 2 || thumbH < 2)) || print.length !== thumb + thumbW * thumbH) return null;
  const copy = print.slice(); // own buffer, so the 32-bit view is aligned
  if (copy.byteOffset !== 0) return null;
  return {
    width: w + 1, height: h + 1, count, thumbW, thumbH,
    words: new Uint32Array(copy.buffer, HEADER, count * WORDS),
    places: copy.subarray(places, thumb),
    thumb: copy.subarray(thumb),
  };
}

// Each hash table's key is three 5-bit chunks from three different words, so
// one common edge shape can't fill a bucket, squeezed into KEY_BITS.
const TABLES = 16;
const CHUNKS = 3;
const KEY_BITS = 13;
const KEYS = 1 << KEY_BITS;
const CHUNK_WORD = Uint8Array.from({ length: TABLES * CHUNKS }, (_, i) => (i * 3 + (i >> 3)) % WORDS);
const CHUNK_SHIFT = Uint8Array.from({ length: TABLES * CHUNKS }, (_, i) => ((i >> 3) % 6) * 5);
const MAX_DISTANCE = 62;
/** A pair that already differs this much in 2 of 8 words is given up on. */
const EARLY_DISTANCE = 20;
const MIN_MATCHES = 4;
const SCALES = Float64Array.from({ length: 16 }, (_, level) => LEVEL_STEP ** level);

function onesIn(v: number): number {
  let n = v - ((v >>> 1) & 0x55555555);
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333);
  return Math.imul((n + (n >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24;
}

function hashKey(words: Uint32Array, at: number, table: number): number {
  const c = table * CHUNKS;
  const key = (((words[at + CHUNK_WORD[c]!]! >>> CHUNK_SHIFT[c]!) & 31) << 10)
    | (((words[at + CHUNK_WORD[c + 1]!]! >>> CHUNK_SHIFT[c + 1]!) & 31) << 5)
    | ((words[at + CHUNK_WORD[c + 2]!]! >>> CHUNK_SHIFT[c + 2]!) & 31);
  return Math.imul(key, 0x9e3779b1) >>> (32 - KEY_BITS);
}

/** The query side: every point in all 8 turns, hashed. item = point * 8 + turn. */
interface Index {
  readonly query: Parsed;
  readonly words: Uint32Array;
  readonly starts: Uint16Array;
  readonly items: Uint16Array;
}

function buildIndex(query: Parsed): Index {
  const total = query.count * TURNS.length;
  const words = new Uint32Array(total * WORDS);
  for (let item = 0; item < total; item++) {
    const from = (item >> 3) * WORDS;
    for (let k = 0; k < WORDS; k++) words[item * WORDS + k] = query.words[from + WORD_FROM[(item & 7) * WORDS + k]!]!;
  }
  // One counting sort per table; each table's items sit at table * total.
  const starts = new Uint16Array(TABLES * (KEYS + 1));
  const items = new Uint16Array(TABLES * total);
  for (let table = 0; table < TABLES; table++) {
    const base = table * (KEYS + 1);
    for (let item = 0; item < total; item++) {
      const slot = base + hashKey(words, item * WORDS, table);
      starts[slot] = starts[slot]! + 1;
    }
    for (let k = 1; k <= KEYS; k++) starts[base + k] = starts[base + k]! + starts[base + k - 1]!;
    for (let item = total - 1; item >= 0; item--) {
      const key = base + hashKey(words, item * WORDS, table);
      const slot = starts[key]! - 1;
      starts[key] = slot;
      items[table * total + slot] = item;
    }
  }
  return { query, words, starts, items };
}

/** Working memory for one matcher; reset for each candidate. */
interface Workspace {
  readonly seen: Uint16Array;
  readonly itemDistance: Uint8Array;
  readonly itemPartner: Uint8Array;
  readonly pointDistance: Uint8Array;
  readonly pointPartner: Uint16Array;
}

function makeWorkspace(index: Index): Workspace {
  const total = index.query.count * TURNS.length;
  return {
    seen: new Uint16Array(total),
    itemDistance: new Uint8Array(total),
    itemPartner: new Uint8Array(total),
    pointDistance: new Uint8Array(256 * TURNS.length),
    pointPartner: new Uint16Array(256 * TURNS.length),
  };
}

/** Fill the workspace with every item's and every candidate point's nearest. */
function findNearest(index: Index, candidate: Parsed, space: Workspace): void {
  const { words, starts, items } = index;
  const { seen, itemDistance, itemPartner, pointDistance, pointPartner } = space;
  const total = index.query.count * TURNS.length;
  seen.fill(0);
  itemDistance.fill(255);
  pointDistance.fill(255);
  const theirs = candidate.words;
  for (let point = 0; point < candidate.count; point++) {
    const at = point * WORDS;
    for (let table = 0; table < TABLES; table++) {
      const base = table * (KEYS + 1) + hashKey(theirs, at, table);
      for (let s = table * total + starts[base]!, end = table * total + starts[base + 1]!; s < end; s++) {
        const item = items[s]!;
        if (seen[item] === point + 1) continue;
        seen[item] = point + 1;
        const q = item * WORDS;
        let distance = onesIn(words[q]! ^ theirs[at]!) + onesIn(words[q + 1]! ^ theirs[at + 1]!);
        if (distance > EARLY_DISTANCE) continue;
        for (let k = 2; k < WORDS; k++) distance += onesIn(words[q + k]! ^ theirs[at + k]!);
        if (distance > MAX_DISTANCE) continue;
        if (distance < itemDistance[item]!) {
          itemDistance[item] = distance;
          itemPartner[item] = point;
        }
        const seat = point * TURNS.length + (item & 7);
        if (distance < pointDistance[seat]!) {
          pointDistance[seat] = distance;
          pointPartner[seat] = item;
        }
      }
    }
  }
}

/** Matched points as [qx, qy, qLevel, cx, cy, cLevel] rows, closest first. */
type Matches = readonly (readonly [number, number, number, number, number, number])[];

/** Pairs that are each other's nearest, per turn, in the turned query's frame. */
function mutualMatches(index: Index, candidate: Parsed, space: Workspace): Matches[] {
  const found: { item: number; distance: number }[][] = TURNS.map(() => []);
  const { itemDistance, itemPartner, pointPartner } = space;
  for (let item = 0; item < itemDistance.length; item++) {
    const distance = itemDistance[item]!;
    if (distance > MAX_DISTANCE) continue;
    const turn = item & 7;
    if (pointPartner[itemPartner[item]! * TURNS.length + turn] === item) found[turn]!.push({ item, distance });
  }
  return found.map((list, turn) => {
    if (list.length < MIN_MATCHES) return [];
    const [xx, xy, yx, yy] = TURNS[turn]!;
    list.sort((a, b) => a.distance - b.distance || a.item - b.item);
    return list.map(({ item }) => {
      const q = (item >> 3) * POINT_BYTES;
      const c = itemPartner[item]! * POINT_BYTES;
      const x = index.query.places[q]!;
      const y = index.query.places[q + 1]!;
      return [
        xx * x + xy * y, yx * x + yy * y, index.query.places[q + 2]!,
        candidate.places[c]!, candidate.places[c + 1]!, candidate.places[c + 2]!,
      ] as const;
    });
  });
}

/** x' = a x - b y + tx, y' = b x + a y + ty, from turned query to candidate. */
interface Fit {
  readonly a: number;
  readonly b: number;
  readonly tx: number;
  readonly ty: number;
}

const MAX_TILT = 0.16; // tan of about 9 degrees
const MIN_ZOOM = 0.2;
const MAX_ZOOM = 5;
const MIN_PAIR_GAP = 14;
const SEEDS = 32;
const MAX_TRIES = 80;
const TOLERANCE = 2.2;

function sane(a: number, b: number): boolean {
  return a >= MIN_ZOOM && a <= MAX_ZOOM && Math.abs(b) <= MAX_TILT * a;
}

/** Does this zoom agree with the pyramid levels the two points came from? */
function levelsAgree(zoom: number, m: Matches[number]): boolean {
  const ratio = (zoom * SCALES[m[2]]!) / SCALES[m[5]]!;
  return ratio > 0.62 && ratio < 1.62;
}

function agreeing(matches: Matches, fit: Fit): Matches {
  return matches.filter((m) => {
    const slack = TOLERANCE * SCALES[m[5]]!;
    const dx = fit.a * m[0] - fit.b * m[1] + fit.tx - m[3];
    const dy = fit.b * m[0] + fit.a * m[1] + fit.ty - m[4];
    return dx * dx + dy * dy <= slack * slack && levelsAgree(fit.a, m);
  });
}

function fitPair(m: Matches[number], n: Matches[number]): Fit | null {
  const dx = n[0] - m[0];
  const dy = n[1] - m[1];
  const ex = n[3] - m[3];
  const ey = n[4] - m[4];
  const length = dx * dx + dy * dy;
  if (length < MIN_PAIR_GAP ** 2 || ex * ex + ey * ey < MIN_PAIR_GAP ** 2) return null;
  const a = (dx * ex + dy * ey) / length;
  const b = (dx * ey - dy * ex) / length;
  if (!sane(a, b) || !levelsAgree(a, m) || !levelsAgree(a, n)) return null;
  return { a, b, tx: m[3] - a * m[0] + b * m[1], ty: m[4] - b * m[0] - a * m[1] };
}

/** Least squares over all agreeing matches. */
function refit(matches: Matches): Fit | null {
  const mean = [0, 1, 2, 3, 4].map((k) => matches.reduce((sum, m) => sum + m[k]!, 0) / matches.length);
  const [qx = 0, qy = 0, , cx = 0, cy = 0] = mean;
  let dot = 0;
  let cross = 0;
  let size = 0;
  for (const m of matches) {
    const dx = m[0] - qx;
    const dy = m[1] - qy;
    dot += dx * (m[3] - cx) + dy * (m[4] - cy);
    cross += dx * (m[4] - cy) - dy * (m[3] - cx);
    size += dx * dx + dy * dy;
  }
  const a = dot / size;
  const b = cross / size;
  if (!sane(a, b)) return null;
  return { a, b, tx: cx - a * qx + b * qy, ty: cy - b * qx - a * qy };
}

interface Agreement {
  readonly turn: number;
  readonly fit: Fit;
  readonly matches: Matches;
}

/** The transform most matches agree on, for one turn. */
function bestFit(matches: Matches, turn: number): Agreement | null {
  const seeds = Math.min(SEEDS, matches.length);
  let best: Agreement | null = null;
  let tries = 0;
  for (let j = 1; j < seeds && tries < MAX_TRIES; j++) {
    for (let i = 0; i < j && tries < MAX_TRIES; i++) {
      const fit = fitPair(matches[i]!, matches[j]!);
      if (!fit) continue;
      tries++;
      const agreed = agreeing(matches, fit);
      if (agreed.length > (best?.matches.length ?? 2)) best = { turn, fit, matches: agreed };
    }
    if (best && best.matches.length > 0.6 * matches.length && best.matches.length > 12) break;
  }
  for (let round = 0; best && round < 2; round++) {
    const fit = refit(best.matches);
    const agreed = fit ? agreeing(matches, fit) : [];
    if (!fit || agreed.length < best.matches.length) break;
    best = { turn, fit, matches: agreed };
  }
  return best;
}

const BOX_MARGIN = 6;
const CELLS = 6;

interface HoleLimits {
  /** Fewest wrong marks, and the least share of the window they must fill. */
  readonly least: number;
  readonly fill: number;
  /** Right marks allowed per wrong one. */
  readonly noise: number;
  readonly shapes: readonly (readonly [number, number])[];
}
const BLOCK_HOLE: HoleLimits = { least: 3, fill: 0.7, noise: 0.21, shapes: [[3, 2], [2, 3]] };
const POINT_HOLE: HoleLimits = { least: 10, fill: 0, noise: 0.1, shapes: [[3, 1], [1, 3], [2, 2]] };
/** Stricter, because a sealed print has no thumbnail to back it up. */
const SEALED_HOLE: HoleLimits = { least: 8, fill: 0, noise: 0.2, shapes: [[3, 1], [1, 3], [2, 2]] };
const FLAT_DEVIATION = 5;
const MIN_CORRELATION = 0.6;

/** A rectangle in the candidate's coordinates. */
interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** The part of the candidate that the agreeing points cover, plus a margin. */
function boxAround(matches: Matches, candidate: Parsed): Box {
  const xs = matches.map((m) => m[3]);
  const ys = matches.map((m) => m[4]);
  return {
    x0: Math.max(0, Math.min(...xs) - BOX_MARGIN),
    y0: Math.max(0, Math.min(...ys) - BOX_MARGIN),
    x1: Math.min(candidate.width, Math.max(...xs) + BOX_MARGIN),
    y1: Math.min(candidate.height, Math.max(...ys) + BOX_MARGIN),
  };
}

/** Where the two pictures overlap at all once the query is laid over. */
function overlapOf(query: Parsed, candidate: Parsed, { fit, turn }: Agreement): Box {
  const [xx, xy, yx, yy] = TURNS[turn]!;
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [x, y] of [[0, 0], [query.width, 0], [0, query.height], [query.width, query.height]] as const) {
    const tx = xx * x + xy * y;
    const ty = yx * x + yy * y;
    xs.push(fit.a * tx - fit.b * ty + fit.tx);
    ys.push(fit.b * tx + fit.a * ty + fit.ty);
  }
  return {
    x0: Math.max(0, Math.min(...xs)),
    y0: Math.max(0, Math.min(...ys)),
    x1: Math.min(candidate.width, Math.max(...xs)),
    y1: Math.min(candidate.height, Math.max(...ys)),
  };
}

/** What one part of the overlap says. */
interface Region {
  /** Agreeing points out of those both pyramids could have seen there. */
  readonly ratio: number;
  /** Textured thumbnail blocks that look alike; null when a print is sealed. */
  readonly look: number | null;
  /** A whole patch disagrees: another photo inside the same app or template. */
  readonly hole: boolean;
}

interface Evidence {
  /** Agreeing points, and how many separate spots of the candidate they cover. */
  readonly points: number;
  readonly spots: number;
  /** The matched box as a share of whichever picture it fills most. */
  readonly share: number;
  readonly box: Region;
  readonly overlap: Region;
}

/** Does a w x h window with plenty wrong and next to nothing right exist? */
function holeOf(good: Uint16Array, bad: Uint16Array, columns: number, w: number, h: number, limits: HoleLimits): boolean {
  const rows = good.length / columns;
  for (let y = 0; y + h <= rows; y++) {
    for (let x = 0; x + w <= columns; x++) {
      let fine = 0;
      let wrong = 0;
      for (let k = 0; k < w * h; k++) {
        const cell = (y + Math.floor(k / w)) * columns + x + (k % w);
        fine += good[cell]!;
        wrong += bad[cell]!;
      }
      if (wrong >= Math.max(limits.least, w * h * limits.fill) && fine <= wrong * limits.noise) return true;
    }
  }
  return false;
}

/** Look for a hole of a third by a third, then for the listed smaller shapes. */
function hasHole(good: Uint16Array, bad: Uint16Array, columns: number, limits: HoleLimits): boolean {
  const rows = good.length / columns;
  const third = (n: number): number => Math.max(2, Math.round(n / 3));
  if (holeOf(good, bad, columns, third(columns), third(rows), limits)) return true;
  return limits.shapes.some(([w, h]) => w <= columns / 1.4 && h <= rows / 1.4 && holeOf(good, bad, columns, w, h, limits));
}

/** Count the points of both prints and the agreeing ones over a small grid. */
function census(query: Parsed, candidate: Parsed, found: Agreement, box: Box, limits: HoleLimits): Pick<Region, "ratio" | "hole"> {
  const { fit, turn, matches } = found;
  const [xx, xy, yx, yy] = TURNS[turn]!;
  const shift = Math.log(fit.a) / Math.log(LEVEL_STEP);
  const tally = (counts: Uint16Array, x: number, y: number, level: number): void => {
    if (x < box.x0 || x >= box.x1 || y < box.y0 || y >= box.y1 || level <= -0.5 || level >= LEVEL_QUOTA.length - 0.5) return;
    const cell = Math.floor(((y - box.y0) * CELLS) / (box.y1 - box.y0)) * CELLS + Math.floor(((x - box.x0) * CELLS) / (box.x1 - box.x0));
    counts[cell] = counts[cell]! + 1;
  };
  const [ours, theirs, agreed] = [new Uint16Array(CELLS * CELLS), new Uint16Array(CELLS * CELLS), new Uint16Array(CELLS * CELLS)];
  for (let i = 0; i < query.places.length; i += POINT_BYTES) {
    const x = xx * query.places[i]! + xy * query.places[i + 1]!;
    const y = yx * query.places[i]! + yy * query.places[i + 1]!;
    tally(ours, fit.a * x - fit.b * y + fit.tx, fit.b * x + fit.a * y + fit.ty, query.places[i + 2]! + shift);
  }
  for (let i = 0; i < candidate.places.length; i += POINT_BYTES) {
    tally(theirs, candidate.places[i]!, candidate.places[i + 1]!, candidate.places[i + 2]! - shift);
  }
  for (const m of matches) tally(agreed, m[3], m[4], 0);
  const sum = (counts: Uint16Array): number => counts.reduce((total, n) => total + n, 0);
  const missed = ours.map((n, i) => Math.max(0, Math.min(n, theirs[i]!) - agreed[i]!));
  return {
    ratio: matches.length / Math.max(matches.length, Math.min(sum(ours), sum(theirs))),
    hole: hasHole(agreed, missed, CELLS, limits),
  };
}

function study(query: Parsed, candidate: Parsed, found: Agreement, box: Box): Region {
  const sealed = query.thumbW === 0 || candidate.thumbW === 0;
  const points = census(query, candidate, found, box, sealed ? SEALED_HOLE : POINT_HOLE);
  if (sealed) return { ...points, look: null };
  const blocks = overlay(query, candidate, found, box);
  return { ratio: points.ratio, look: blocks.look, hole: points.hole || blocks.hole };
}

function weigh(query: Parsed, candidate: Parsed, found: Agreement): Evidence {
  const { fit, matches } = found;
  const box = boxAround(matches, candidate);
  const smaller = Math.min(candidate.width * candidate.height, query.width * query.height * fit.a * fit.a);
  const cell = 12 * Math.max(1, fit.a);
  return {
    points: matches.length,
    spots: new Set(matches.map((m) => Math.floor(m[3] / cell) * 64 + Math.floor(m[4] / cell))).size,
    share: Math.min(1, ((box.x1 - box.x0) * (box.y1 - box.y0)) / smaller),
    box: study(query, candidate, found, box),
    overlap: study(query, candidate, found, overlapOf(query, candidate, found)),
  };
}

/** Bilinear thumbnail read at full-print coordinates. */
function sample(p: Parsed, x: number, y: number): number {
  const sx = Math.max(0, Math.min(p.thumbW - 1.001, ((x + 0.5) * p.thumbW) / p.width - 0.5));
  const sy = Math.max(0, Math.min(p.thumbH - 1.001, ((y + 0.5) * p.thumbH) / p.height - 0.5));
  const left = Math.floor(sx);
  const row = Math.floor(sy) * p.thumbW + left;
  const fx = sx - left;
  const t = p.thumb;
  const top = t[row]! + (t[row + 1]! - t[row]!) * fx;
  const bottom = t[row + p.thumbW]! + (t[row + p.thumbW + 1]! - t[row + p.thumbW]!) * fx;
  return top + (bottom - top) * (sy - Math.floor(sy));
}

/** Average of 4 reads r apart, so both sides are equally blurry. */
function soft(p: Parsed, x: number, y: number, r: number): number {
  return (sample(p, x - r, y - r) + sample(p, x + r, y - r) + sample(p, x - r, y + r) + sample(p, x + r, y + r)) / 4;
}

/** Do these two lists of brightnesses go up and down together? null = both flat. */
function sameTexture(p: readonly number[], q: readonly number[]): boolean | null {
  const n = p.length;
  const meanP = p.reduce((sum, v) => sum + v, 0) / n;
  const meanQ = q.reduce((sum, v) => sum + v, 0) / n;
  let pp = 0;
  let qq = 0;
  let pq = 0;
  for (let i = 0; i < n; i++) {
    const dp = p[i]! - meanP;
    const dq = q[i]! - meanQ;
    pp += dp * dp;
    qq += dq * dq;
    pq += dp * dq;
  }
  if (Math.max(pp, qq) < n * FLAT_DEVIATION ** 2) return null;
  return pq > MIN_CORRELATION * Math.sqrt(pp * qq);
}

const PER_BLOCK = 4;

/**
 * Lay the query's thumbnail over the candidate's inside the box and compare
 * block by block: the share of textured blocks that show the same thing.
 */
function overlay(query: Parsed, candidate: Parsed, found: Agreement, box: Box): { look: number; hole: boolean } {
  const { fit } = found;
  const [xx, xy, yx, yy] = TURNS[found.turn]!;
  const zoom = fit.a * fit.a + fit.b * fit.b;
  const dot = Math.max(candidate.width / candidate.thumbW, (fit.a * query.width) / query.thumbW);
  const across = (length: number): number => Math.max(3, Math.min(9, Math.round(length / (dot * 5))));
  const columns = across(box.x1 - box.x0);
  const rows = across(box.y1 - box.y0);
  const stepX = (box.x1 - box.x0) / (columns * PER_BLOCK);
  const stepY = (box.y1 - box.y0) / (rows * PER_BLOCK);
  const good = new Uint16Array(columns * rows);
  const bad = new Uint16Array(columns * rows);
  for (let block = 0; block < columns * rows; block++) {
    const ours: number[] = [];
    const theirs: number[] = [];
    for (let s = 0; s < PER_BLOCK * PER_BLOCK; s++) {
      const cx = box.x0 + ((block % columns) * PER_BLOCK + (s % PER_BLOCK) + 0.5) * stepX;
      const cy = box.y0 + (Math.floor(block / columns) * PER_BLOCK + Math.floor(s / PER_BLOCK) + 0.5) * stepY;
      const ux = cx - fit.tx;
      const uy = cy - fit.ty;
      const tx = (fit.a * ux + fit.b * uy) / zoom;
      const ty = (fit.a * uy - fit.b * ux) / zoom;
      const qx = xx * tx + yx * ty;
      const qy = xy * tx + yy * ty;
      if (qx < 0 || qy < 0 || qx > query.width || qy > query.height) continue;
      ours.push(soft(query, qx, qy, (dot * 0.3) / fit.a));
      theirs.push(soft(candidate, cx, cy, dot * 0.3));
    }
    if (ours.length < 8) continue;
    const verdict = sameTexture(ours, theirs);
    if (verdict) good[block] = 1;
    if (verdict === false) bad[block] = 1;
  }
  const same = good.reduce((sum, n) => sum + n, 0);
  const textured = same + bad.reduce((sum, n) => sum + n, 0);
  return { look: textured ? same / textured : 0, hole: hasHole(good, bad, columns, BLOCK_HOLE) };
}

const NOTHING: PrintMatch = { verdict: "none", score: 0 };

/**
 * Is it the same picture? Three ways to be sure, because each alone has a hole:
 * the whole overlap agrees; most of it does under captions or stickers; or one
 * big part agrees and the rest is app around it (a screenshot of a crop).
 * Shared buttons or meme text agree in small or scattered places only.
 */
function isCopy({ points, spots, share, box, overlap }: Evidence): boolean {
  if (points < 10 || spots < 6) return false;
  if (box.look === null || overlap.look === null) {
    if (points < 14 || spots < 8) return false;
    return (overlap.ratio >= 0.28 && !overlap.hole) || (box.ratio >= 0.4 && share >= 0.35 && !box.hole);
  }
  if (!overlap.hole && overlap.ratio >= 0.28 && overlap.look >= 0.85) return true;
  if (!overlap.hole && overlap.ratio >= 0.24 && overlap.look >= 0.94) return true;
  if (box.hole) return false;
  if (points >= 30 && spots >= 20 && box.ratio >= 0.45 && share >= 0.4 && box.look >= 0.45) return true;
  if (box.look < 0.85) return false;
  return (box.ratio >= 0.32 && share >= 0.4) || (box.ratio >= 0.4 && share >= 0.3) || (box.ratio >= 0.5 && share >= 0.2 && overlap.ratio >= 0.3);
}

function isMaybe({ points, spots, share, box }: Evidence): boolean {
  if (points < 8 || spots < 6 || share < 0.15) return false;
  return box.look === null ? box.ratio >= 0.26 && (share >= 0.2 || points < 14) : box.ratio >= 0.2 && box.look >= 0.6;
}

function decide(e: Evidence): PrintMatch {
  const strength = (1 - Math.exp((-e.points * e.box.ratio) / 6)) * (0.5 + 0.5 * (e.box.look ?? e.box.ratio));
  if (isCopy(e)) return { verdict: "copy", score: 0.5 + strength / 2 };
  return isMaybe(e) ? { verdict: "maybe", score: 0.2 + strength * 0.3 } : NOTHING;
}

function judge(index: Index, candidate: Parsed, space: Workspace): PrintMatch {
  findNearest(index, candidate, space);
  let best: Agreement | null = null;
  for (const [turn, matches] of mutualMatches(index, candidate, space).entries()) {
    const found = matches.length < MIN_MATCHES ? null : bestFit(matches, turn);
    if (found && found.matches.length > (best?.matches.length ?? 0)) best = found;
  }
  if (!best || best.matches.length < 8) return NOTHING;
  const evidence = weigh(index.query, candidate, best);
  return decide(evidence);
}

/** Prepare one print for comparing against many others. */
export function printMatcher(query: Uint8Array): (candidate: Uint8Array) => PrintMatch {
  const parsed = parse(query);
  if (!parsed) return () => NOTHING;
  const index = buildIndex(parsed);
  const space = makeWorkspace(index);
  return (candidate) => {
    const other = parse(candidate);
    return other ? judge(index, other, space) : NOTHING;
  };
}

/** Compare two prints. Broken or other-version prints are "none", never a throw. */
export function comparePrints(a: Uint8Array, b: Uint8Array): PrintMatch {
  return printMatcher(a)(b);
}
