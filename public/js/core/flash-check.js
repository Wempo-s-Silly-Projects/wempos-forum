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

// Checks one picture for dangerous flashing (docs/flash-check.md): takes it
// apart, puts the frames on top of each other the way a browser does, and
// measures them. It never shows anything.
import { measureFlashes } from "../shared/flash-rule.js";
import { readMoving, stillOf } from "../shared/moving-picture.js";

// More than this isn't worth a member of staff's battery: it stays a still.
const MOST_PIXELS = 4096 * 2160;
const MOST_FRAME_PIXELS = 400_000_000;
const ALPHA = 0xff000000;

const NOTHING = Object.freeze({ verdict: "clear", general: 0, red: 0, area: 0, share: 0 });
const UNREADABLE = Object.freeze({ ...NOTHING, verdict: "unreadable" });

/** A browser draws the frames of a PNG or WebP. */
async function drawFile(file, width, height) {
  const bitmap = await createImageBitmap(file, { premultiplyAlpha: "none" });
  if (bitmap.width !== width || bitmap.height !== height) throw new Error("a frame has another size");
  const pen = new OffscreenCanvas(width, height).getContext("2d", { willReadFrequently: true });
  pen.drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Uint32Array(pen.getImageData(0, 0, width, height).data.buffer);
}

const mix = (over, under) => {
  const a = over >>> 24;
  if (a === 255 || under >>> 24 === 0) return over;
  if (a === 0) return under;
  const share = a / 255;
  const rest = (under >>> 24) / 255 * (1 - share);
  const all = share + rest;
  const part = (shift) => Math.round((((over >>> shift) & 255) * share + ((under >>> shift) & 255) * rest) / all);
  return ((Math.round(all * 255) << 24) | (part(16) << 16) | (part(8) << 8) | part(0)) >>> 0;
};

/** Answers draw(index): the whole picture as it looks when that frame shows. */
function stack({ width, height, frames }) {
  const canvas = new Uint32Array(width * height);
  let kept = null;
  const inside = ({ x, y, width: w, height: h }, each) => {
    for (let line = 0; line < h && y + line < height; line += 1) {
      const to = (y + line) * width + x;
      if (x < width) each(to, line * w, Math.min(w, width - x));
    }
  };
  return (index) => {
    if (index === 0) canvas.fill(0);
    else {
      const last = frames[index - 1];
      if (last.after === "clear") inside(last, (to, from, count) => canvas.fill(0, to, to + count));
      else if (last.after === "back" && kept) canvas.set(kept);
    }
    const frame = frames[index];
    kept = frame.after === "back" ? canvas.slice() : null;
    inside(frame, (to, from, count) => {
      for (let step = 0; step < count; step += 1) {
        const pixel = frame.drawn[from + step];
        canvas[to + step] = frame.covers ? pixel : mix(pixel, canvas[to + step]);
      }
    });
    return canvas;
  };
}

/**
 * What measureFlashes() says about these bytes. "clear" without measuring when
 * it doesn't move, "unreadable" when it's broken or too big to check.
 */
export async function checkFlashes(bytes) {
  try {
    const still = stillOf(bytes);
    if (still === bytes) return { ...NOTHING };
    const picture = readMoving(bytes);
    const { width, height, loops, frames } = picture;
    if (width * height > MOST_PIXELS) return { ...UNREADABLE };
    if (frames.reduce((sum, frame) => sum + Math.max(frame.width * frame.height, width * height / 4), 0) > MOST_FRAME_PIXELS) return { ...UNREADABLE };
    for (const frame of frames) frame.drawn = frame.pixels ? frame.pixels() : await drawFile(frame.file(), frame.width, frame.height);
    // The first frame leaves nothing open, and nothing gets wiped later.
    const fills = ({ x, y, width: w, height: h }) => x === 0 && y === 0 && w >= width && h >= height;
    const solid = (frame) => frame.drawn.every((pixel) => pixel >= ALPHA);
    const isSeeThrough = !(fills(frames[0]) && solid(frames[0]) && frames.every(({ after }) => after !== "clear") && frames.every((frame) => !frame.covers || solid(frame)));
    return measureFlashes({ width, height, loops, isSeeThrough, times: frames.map(({ ms }) => ms), draw: stack(picture) });
  } catch {
    return { ...UNREADABLE };
  }
}
