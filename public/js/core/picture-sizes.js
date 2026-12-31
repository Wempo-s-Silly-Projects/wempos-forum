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

// Smaller copies of a picture, made here before it goes up, so a phone doesn't
// have to fetch the big one (docs/picture-sizes.md). The server checks every
// copy against the picture and only offers the ones that show the same. When
// something can't be done here (an old browser, an odd file), there are just
// no copies, and everybody gets the picture itself.
import { COPY_SIDES, copySize, difference, frameTime, premultiplied, reduce, toBytes } from "../shared/picture-match.js";
import { imageTypeOf } from "./upload-prep.js";

// Drawn things (screenshots, pixel art) are often smallest, and sharpest, when nothing is lost.
const LOSSLESS = 1;
const FEW_COLOURS = 4096;
// Smaller than this and a copy isn't worth its place.
const WORTH_IT = 0.9;
// Bigger or longer than this takes a phone too long, and the server won't check it either.
export const MAX_DOTS = 2560 * 2560;
export const MAX_MOVING_DOTS = 60_000_000;
export const MAX_FRAMES = 400;
// Somebody is waiting for their post to go out.
const MAX_WAIT_MS = 10_000;

const canvasOf = (width, height) => {
  if (typeof OffscreenCanvas === "function") return new OffscreenCanvas(width, height);
  return Object.assign(document.createElement("canvas"), { width, height });
};

const blobOf = (canvas, type, quality) => (canvas.convertToBlob ? canvas.convertToBlob({ type, quality })
  : new Promise((done) => { canvas.toBlob(done, type, quality); }));

function dotsOf(source, width, height) {
  const page = canvasOf(width, height).getContext("2d", { willReadFrequently: true });
  page.drawImage(source, 0, 0);
  return page.getImageData(0, 0, width, height);
}

function hasFewColours({ data }) {
  const seen = new Set();
  const dots = new Uint32Array(data.buffer, data.byteOffset, data.length / 4);
  const step = Math.max(1, Math.floor(dots.length / 200_000));
  for (let at = 0; at < dots.length; at += step) {
    seen.add(dots[at]);
    if (seen.size > FEW_COLOURS) return false;
  }
  return true;
}

function isSolid({ data }) {
  for (let at = 3; at < data.length; at += 4) if (data[at] !== 255) return false;
  return true;
}

// ---- WebP files --------------------------------------------------------------------

const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer());
const little = (value, size) => Array.from({ length: size }, (_, at) => Math.floor(value / 256 ** at) % 256);
const letters = (text) => [...text].map((letter) => letter.charCodeAt(0));

function chunk(name, ...parts) {
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  return [Uint8Array.from([...letters(name), ...little(size, 4)]), ...parts, ...(size % 2 ? [new Uint8Array(1)] : [])];
}

function webpFile(parts) {
  const size = parts.reduce((sum, part) => sum + part.length, 4);
  return new Blob([Uint8Array.from([...letters("RIFF"), ...little(size, 4), ...letters("WEBP")]), ...parts], { type: "image/webp" });
}

const HAS_HOLES = 0x10;
const MOVES = 0x02;
const pageSize = (flags, width, height) => chunk("VP8X", Uint8Array.from([flags, 0, 0, 0, ...little(width - 1, 3), ...little(height - 1, 3)]));

// The picture itself, out of a WebP file with one picture in it. Chrome adds a
// colour profile that says "the usual colours", which is only weight.
function insides(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  const kept = [];
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = view.getUint32(at + 4, true);
    const end = at + 8 + size + (size % 2);
    if (["ALPH", "VP8 ", "VP8L"].includes(String.fromCharCode(...bytes.subarray(at, at + 4)))) kept.push(bytes.subarray(at, end));
    at = end;
  }
  return kept;
}

async function plainWebp(blob, width, height) {
  if (blob?.type !== "image/webp") return null;
  const parts = insides(await bytesOf(blob));
  return webpFile(parts.length > 1 ? [...pageSize(HAS_HOLES, width, height), ...parts] : parts);
}

// ---- still pictures ------------------------------------------------------------------

// Saving at a low quality first, and a better one when it shows. The server
// asks the same question (difference), and refuses from 1.
const QUALITIES = Object.freeze([0.8, 0.9, 0.96]);
// Nobody can study a frame that's gone in a blink.
const MOVING_QUALITIES = Object.freeze([0.6, 0.75, 0.9]);
const GOOD_ENOUGH = 0.85;

const looksRight = async (blob, wanted) => {
  const seen = await createImageBitmap(blob);
  const { width, height } = seen;
  const far = difference(wanted, premultiplied(dotsOf(seen, width, height)));
  seen.close();
  return far <= GOOD_ENOUGH;
};

// The smallest file that still looks right, or null.
async function saved(dots, drawn, qualities = QUALITIES) {
  const { data, width, height } = dots;
  const canvas = canvasOf(width, height);
  const page = canvas.getContext("2d");
  page.putImageData(new ImageData(data, width, height), 0, 0);
  const wanted = premultiplied(dots);
  const webp = async (quality) => plainWebp(await blobOf(canvas, "image/webp", quality), width, height);
  const first = await webp(qualities[0]);
  // Safari can't make WebP. A JPEG can't be see-through.
  if (!first && !isSolid(dots)) return null;
  const make = first ? webp : async (quality) => {
    const jpeg = await blobOf(canvas, "image/jpeg", quality);
    return jpeg?.type === "image/jpeg" ? jpeg : null;
  };
  let lossy = null;
  for (const quality of qualities) {
    const blob = quality === qualities[0] && first ? first : await make(quality);
    if (blob && await looksRight(blob, wanted)) { lossy = blob; break; }
  }
  if (!first || (lossy && !drawn)) return lossy;
  const exact = await webp(LOSSLESS);
  return exact && (!lossy || exact.size <= lossy.size * 1.15) ? exact : lossy;
}

const sidesFor = (width, height) => [...new Set(COPY_SIDES.map((side) => Math.min(side, Math.max(width, height))))];

async function stillCopies(file) {
  const picture = await createImageBitmap(file);
  const { width, height } = picture;
  try {
    if (width * height > MAX_DOTS) return [];
    const whole = dotsOf(picture, width, height);
    const drawn = hasFewColours(whole);
    const copies = [];
    for (const side of sidesFor(width, height)) {
      const size = copySize(width, height, side);
      const blob = await saved(toBytes(reduce(whole, size)), drawn);
      if (blob) copies.push({ ...size, blob });
    }
    return copies;
  } finally {
    picture.close();
  }
}

// ---- moving pictures ------------------------------------------------------------

/** One moving WebP out of the drawn frames: { left, top, width, height, time, webp }. */
export function movingWebp({ width, height, loops, frames }) {
  const NO_BLENDING = 2;
  return webpFile([
    ...pageSize(HAS_HOLES | MOVES, width, height),
    ...chunk("ANIM", Uint8Array.from([0, 0, 0, 0, ...little(loops, 2)])),
    ...frames.flatMap((frame) => chunk("ANMF", Uint8Array.from([
      ...little(frame.left / 2, 3), ...little(frame.top / 2, 3), ...little(frame.width - 1, 3), ...little(frame.height - 1, 3),
      ...little(frame.time, 3), NO_BLENDING,
    ]), ...insides(frame.webp))),
  ]);
}

// The part of a frame that isn't what was there before, or null when nothing is.
function changedPart(before, now) {
  const [old, dots] = [before, now].map(({ data }) => new Uint32Array(data.buffer, data.byteOffset, data.length / 4));
  const { width, height } = now;
  let [left, top, right, bottom] = [width, height, -1, -1];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (old[y * width + x] === dots[y * width + x]) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = y;
    }
  }
  if (right < 0) return null;
  // A frame can only start on an even dot.
  left -= left % 2;
  top -= top % 2;
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

function cut({ data, width }, part) {
  const out = new Uint8ClampedArray(part.width * part.height * 4);
  for (let y = 0; y < part.height; y += 1) {
    const from = ((part.top + y) * width + part.left) * 4;
    out.set(data.subarray(from, from + part.width * 4), y * part.width * 4);
  }
  return { data: out, width: part.width, height: part.height };
}

async function movingCopies(file, type) {
  if (typeof ImageDecoder !== "function" || !await ImageDecoder.isTypeSupported(type)) return [];
  const decoder = new ImageDecoder({ data: await file.arrayBuffer(), type });
  try {
    await decoder.tracks.ready;
    await decoder.completed;
    const { frameCount, repetitionCount, animated } = decoder.tracks.selectedTrack;
    if (!animated || frameCount < 2) return null;
    if (frameCount > MAX_FRAMES) return [];
    const loops = Number.isFinite(repetitionCount) ? repetitionCount + 1 : 0;
    let copies = null;
    const started = performance.now();
    for (let frameIndex = 0; frameIndex < frameCount; frameIndex += 1) {
      if (performance.now() - started > MAX_WAIT_MS) return [];
      const { image } = await decoder.decode({ frameIndex });
      const time = frameTime((image.duration ?? 0) / 1000);
      const { displayWidth: width, displayHeight: height } = image;
      if (width * height * frameCount > MAX_MOVING_DOTS) { image.close(); return []; }
      const whole = dotsOf(image, width, height);
      image.close();
      copies ??= sidesFor(width, height).map((side) => ({ ...copySize(width, height, side), drawn: hasFewColours(whole), frames: [], last: null }));
      for (const copy of copies) {
        const now = toBytes(reduce(whole, copy));
        const part = copy.last ? changedPart(copy.last, now) : { left: 0, top: 0, width: copy.width, height: copy.height };
        copy.last = now;
        if (!part) { copy.frames.at(-1).time += time; continue; }
        const blob = await saved(cut(now, part), copy.drawn, MOVING_QUALITIES);
        if (blob?.type !== "image/webp") return [];
        copy.frames.push({ ...part, time, webp: await bytesOf(blob) });
      }
    }
    return copies.map(({ width, height, frames }) => ({ width, height, blob: movingWebp({ width, height, loops, frames }) }));
  } finally {
    decoder.close();
  }
}

/** The smaller copies of one picture that's ready to go: [{ width, height, blob }], smallest first, or none. */
export async function smallerCopies(file) {
  try {
    const type = imageTypeOf(new Uint8Array(await file.slice(0, 12).arrayBuffer()));
    if (!type) return [];
    // Null: it could have moved, but it's a still picture.
    const copies = (type === "image/jpeg" ? null : await movingCopies(file, type)) ?? await stillCopies(file);
    const worth = [];
    for (const copy of copies) {
      if (copy.blob.size < file.size * WORTH_IT) worth.push(copy);
    }
    return worth;
  } catch (error) {
    console.warn("no smaller copies of this picture:", error?.message ?? error);
    return [];
  }
}
