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

// Takes out what a camera or an editor wrote in a picture, like where it was
// taken, before it leaves this computer. The code is the server's own
// (api/core/images.js), and it does it again there.
const at = (bytes, index) => bytes[index] ?? 0;
const tag4 = (bytes, offset) => String.fromCharCode(at(bytes, offset), at(bytes, offset + 1), at(bytes, offset + 2), at(bytes, offset + 3));
const be32 = (bytes, offset) => at(bytes, offset) * 2 ** 24 + at(bytes, offset + 1) * 2 ** 16 + at(bytes, offset + 2) * 2 ** 8 + at(bytes, offset + 3);
const le32 = (bytes, offset) => at(bytes, offset) + at(bytes, offset + 1) * 2 ** 8 + at(bytes, offset + 2) * 2 ** 16 + at(bytes, offset + 3) * 2 ** 24;

function startsWith(bytes, signature, from = 0) {
  return signature.every((byte, index) => bytes[from + index] === byte);
}

/** "image/jpeg" | "image/png" | "image/webp" | "image/gif" from magic bytes, or null. */
export function sniffImageMime(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) return null;
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38]) && (bytes[4] === 0x37 || bytes[4] === 0x39) && bytes[5] === 0x61) return "image/gif";
  return null;
}

/** Copies the kept [start, end) ranges; the same array back when nothing was dropped. */
function assemble(bytes, keep) {
  const total = keep.reduce((sum, [start, end]) => sum + end - start, 0);
  if (total === bytes.length) return bytes;
  const output = new Uint8Array(total);
  let offset = 0;
  for (const [start, end] of keep) {
    output.set(bytes.subarray(start, end), offset);
    offset += end - start;
  }
  return output;
}

// What a picture needs to look right. Anything else could carry a note, so it goes.
const PNG_KEEP_CHUNKS = new Set([
  "IHDR", "PLTE", "IDAT", "tRNS", "bKGD", "hIST", "sPLT", "pHYs", // the picture itself
  "gAMA", "cHRM", "sRGB", "iCCP", "sBIT", "cICP", "mDCV", "cLLI", // its colours
  "acTL", "fcTL", "fdAT", // its animation
]);

function sanitizePng(bytes) {
  const keep = [[0, 8]];
  let offset = 8;
  let seenHeader = false;
  while (offset + 12 <= bytes.length) {
    const length = be32(bytes, offset);
    if (length > bytes.length - offset - 12) return null;
    const type = tag4(bytes, offset + 4);
    if (!/^[A-Za-z]{4}$/.test(type)) return null;
    if (type !== "IHDR" && !seenHeader) return null;
    seenHeader = true;
    const end = offset + 12 + length;
    if (type === "IEND") return assemble(bytes, [...keep, [offset, end]]);
    if (PNG_KEEP_CHUNKS.has(type)) keep.push([offset, end]);
    offset = end;
  }
  return null; // never reached IEND
}

/** Index of the 0xFF that starts the next real marker after scan data, or -1. */
function jpegEntropyEnd(bytes, from) {
  let index = from;
  while (index + 1 < bytes.length) {
    if (bytes[index] === 0xff) {
      const next = at(bytes, index + 1);
      if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
        index += 2;
        continue;
      }
      return index;
    }
    index += 1;
  }
  return -1;
}

function sanitizeJpeg(bytes) {
  const keep = [[0, 2]]; // SOI
  let offset = 2;
  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    const marker = at(bytes, offset + 1);
    if (marker === 0xff) { offset += 1; continue; } // fill bytes are legal
    if (marker === 0xd9) return assemble(bytes, [...keep, [offset, offset + 2]]); // EOI
    if (marker === 0xd8 || marker < 0xc0) return null;
    if (offset + 4 > bytes.length) return null;
    const segment = (at(bytes, offset + 2) << 8) | at(bytes, offset + 3);
    if (segment < 2 || offset + 2 + segment > bytes.length) return null;
    const end = offset + 2 + segment;
    if (marker === 0xda) {
      const stop = jpegEntropyEnd(bytes, end);
      if (stop === -1) return null;
      keep.push([offset, end], [end, stop]);
      offset = stop;
      continue;
    }
    const isMetadata = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe; // APPn + COM
    if (!isMetadata) keep.push([offset, end]);
    offset = end;
  }
  return null; // ran out before EOI
}

function gifSubBlocksEnd(bytes, from) {
  let index = from;
  while (index < bytes.length) {
    const size = at(bytes, index);
    index += 1;
    if (size === 0) return index;
    index += size;
  }
  return -1;
}

const gifColorTable = (packed) => ((packed & 0x80) ? 3 * 2 ** ((packed & 0x07) + 1) : 0);

const GIF_LOOPS = new Set(["NETSCAPE2.0", "ANIMEXTS1.0"]);

// A frame's timing and the "play it again" note. Comments, text and other
// programs' notes (XMP) aren't needed to draw it.
function isGifExtensionNeeded(bytes, offset) {
  const label = at(bytes, offset + 1);
  if (label === 0xf9) return true;
  if (label !== 0xff || bytes[offset + 2] !== 11) return false;
  return GIF_LOOPS.has(String.fromCharCode(...bytes.subarray(offset + 3, offset + 14)));
}

function sanitizeGif(bytes) {
  let offset = 13 + gifColorTable(at(bytes, 10));
  const keep = [[0, offset]];
  while (offset < bytes.length) {
    const block = bytes[offset];
    if (block === 0x3b) return assemble(bytes, [...keep, [offset, offset + 1]]); // trailer
    if (block === 0x21) {
      if (offset + 1 >= bytes.length) return null;
      const end = gifSubBlocksEnd(bytes, offset + 2);
      if (end === -1) return null;
      if (isGifExtensionNeeded(bytes, offset)) keep.push([offset, end]);
      offset = end;
      continue;
    }
    if (block === 0x2c) {
      if (offset + 10 > bytes.length) return null;
      const end = gifSubBlocksEnd(bytes, offset + 10 + gifColorTable(at(bytes, offset + 9)) + 1);
      if (end === -1) return null;
      keep.push([offset, end]);
      offset = end;
      continue;
    }
    return null;
  }
  return null;
}

const WEBP_KEEP_CHUNKS = new Set(["VP8 ", "VP8L", "VP8X", "ALPH", "ANIM", "ANMF", "ICCP"]);

function sanitizeWebp(bytes) {
  const riffSize = le32(bytes, 4);
  const riffEnd = 8 + riffSize;
  if (riffSize < 4 || riffEnd > bytes.length) return null;
  const keep = [[0, 12]];
  let offset = 12;
  let sawFrame = false;
  while (offset + 8 <= riffEnd) {
    const tag = tag4(bytes, offset);
    const size = le32(bytes, offset + 4);
    const total = 8 + size + (size % 2); // chunks pad to even sizes
    if (offset + total > riffEnd) return null;
    if (tag === "VP8 " || tag === "VP8L" || tag === "VP8X") sawFrame = true;
    if (WEBP_KEEP_CHUNKS.has(tag)) keep.push([offset, offset + total]);
    offset += total;
  }
  if (offset !== riffEnd || !sawFrame) return null;
  const output = assemble(bytes, keep);
  if (output === bytes) return output;
  const newSize = output.length - 8;
  output.set([newSize & 255, (newSize >>> 8) & 255, (newSize >>> 16) & 255, (newSize >>> 24) & 255], 4);
  return output;
}

const SANITIZERS = { "image/png": sanitizePng, "image/jpeg": sanitizeJpeg, "image/gif": sanitizeGif, "image/webp": sanitizeWebp };

/** The image with its metadata stripped, or null when it doesn't parse. */
export function sanitizeImage(bytes) {
  const mime = sniffImageMime(bytes);
  if (!mime) return null;
  const sanitized = SANITIZERS[mime](bytes);
  return sanitized ? { bytes: sanitized, mime } : null;
}
