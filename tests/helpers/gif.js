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

// Makes small GIFs out of plain colours, for tests. Never open one to look at:
// some flash on purpose.
const le16 = (value) => [value & 255, value >> 8];

// LZW without a table: a clear code before it would grow keeps every code 9 bits.
function pack(pixels) {
  const out = [];
  let [held, holding] = [0, 0];
  const put = (code) => {
    held |= code << holding;
    holding += 9;
    while (holding >= 8) {
      out.push(held & 255);
      held >>>= 8;
      holding -= 8;
    }
  };
  pixels.forEach((pixel, index) => {
    if (index % 250 === 0) put(256);
    put(pixel);
  });
  put(257);
  if (holding) out.push(held & 255);
  const blocks = [];
  for (let at = 0; at < out.length; at += 255) {
    const block = out.slice(at, at + 255);
    blocks.push(block.length, ...block);
  }
  return [8, ...blocks, 0];
}

/**
 * colours: [[r, g, b]]. frames: [{ ms, pixels, x, y, width, height, after }], where
 * pixels is a function (x, y) or one colour number, and `after` the disposal number.
 */
export function makeGif({ width, height, colours, frames, loops = true, clear = null }) {
  const bytes = [...Buffer.from("GIF89a"), ...le16(width), ...le16(height), 0xf7, 0, 0];
  for (let index = 0; index < 256; index += 1) bytes.push(...(colours[index] ?? [0, 0, 0]));
  if (loops) bytes.push(0x21, 0xff, 11, ...Buffer.from("NETSCAPE2.0"), 3, 1, 0, 0, 0);
  for (const { ms = 100, pixels, x = 0, y = 0, width: w = width, height: h = height, after = 1 } of frames) {
    bytes.push(0x21, 0xf9, 4, (after << 2) | (clear === null ? 0 : 1), ...le16(Math.round(ms / 10)), clear ?? 0, 0);
    bytes.push(0x2c, ...le16(x), ...le16(y), ...le16(w), ...le16(h), 0);
    const read = typeof pixels === "function" ? pixels : () => pixels;
    for (const byte of pack(Array.from({ length: w * h }, (_, at) => read(at % w, Math.floor(at / w))))) bytes.push(byte);
  }
  return Uint8Array.from([...bytes, 0x3b]);
}
