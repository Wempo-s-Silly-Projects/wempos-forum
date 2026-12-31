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

// Uploaded pictures: sniff the real type, strip metadata (EXIF, text chunks,
// comments) without re-encoding, and serve stored bytes only when they still
// sniff as the type we saved. Nothing here trusts a filename or a header.
import { fileTypeFromBuffer } from "file-type";
import { imageDimensionsFromData } from "image-dimensions";
import { randomToken } from "./crypto.js";
import { HttpError } from "./errors.js";
import { securityHeaders } from "./http.js";

const at = (bytes, index) => bytes[index] ?? 0;
const tag4 = (bytes, offset) => String.fromCharCode(at(bytes, offset), at(bytes, offset + 1), at(bytes, offset + 2), at(bytes, offset + 3));
const be32 = (bytes, offset) => at(bytes, offset) * 2 ** 24 + at(bytes, offset + 1) * 2 ** 16 + at(bytes, offset + 2) * 2 ** 8 + at(bytes, offset + 3);
const le32 = (bytes, offset) => at(bytes, offset) + at(bytes, offset + 1) * 2 ** 8 + at(bytes, offset + 2) * 2 ** 16 + at(bytes, offset + 3) * 2 ** 24;

/** A fresh cache-busting version for a new avatar. */
export function createAvatarVersion() {
  return randomToken(12);
}

/** A stored BLOB as bytes, whatever shape the driver hands back. */
export function blobToUint8Array(value) {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (Array.isArray(value)) return Uint8Array.from(value);
  throw new HttpError(500, "stored picture data is invalid.");
}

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

const FILE_TYPE_ALIASES = Object.freeze({ "image/apng": "image/png" });
const FILE_TYPE_MAX_BUFFER_BYTES = 16 * 1024 * 1024;

async function detectedMime(bytes) {
  try {
    const detected = await fileTypeFromBuffer(bytes, { maxBufferSize: FILE_TYPE_MAX_BUFFER_BYTES });
    if (!detected) return null;
    return FILE_TYPE_ALIASES[detected.mime] ?? detected.mime;
  } catch {
    return null; // a parser crash means "not an image we take"
  }
}

/** { width, height } when the header says so, else null. */
export function imageDimensions(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return null;
  let size;
  try {
    size = imageDimensionsFromData(bytes);
  } catch {
    return null;
  }
  if (!size || !Number.isSafeInteger(size.width) || !Number.isSafeInteger(size.height)) return null;
  if (size.width < 1 || size.height < 1) return null;
  return { width: size.width, height: size.height };
}

/**
 * Checks an upload two ways (our magic bytes and file-type must agree), then
 * strips its metadata. Null means "refuse it".
 */
export async function inspectImageUpload(bytes) {
  const mime = sniffImageMime(bytes);
  if (!mime) return null;
  if (await detectedMime(bytes) !== mime) return null;
  const sanitized = sanitizeImage(bytes);
  if (!sanitized) return null;
  const size = imageDimensions(sanitized.bytes);
  return { mime, bytes: sanitized.bytes, width: size?.width ?? null, height: size?.height ?? null };
}

// A D1 row holds 2,000,000 bytes at most.
export const CHUNK_BYTES = 1_900_000;

/** The bytes cut into pieces that each fit in one row. */
export const imageChunks = (bytes) => Array.from({ length: Math.ceil(bytes.length / CHUNK_BYTES) },
  (_, seq) => bytes.subarray(seq * CHUNK_BYTES, (seq + 1) * CHUNK_BYTES));

/** The INSERT that records an image's size, or null when we don't know it. */
export function imageDimensionsStatement(database, hash, image) {
  if (!image?.width || !image?.height) return null;
  return database.prepare("INSERT OR IGNORE INTO image_dimensions (hash, width, height) VALUES (?, ?, ?)")
    .bind(hash, image.width, image.height);
}

/** For a picture only some people may see: ask again every time. */
export const PRIVATE_PICTURE = "private, no-store";

/** Stored bytes as an image reply, or null when they no longer sniff as the saved type. */
export function imageResponse(bytes, claimedMime, cacheControl) {
  const sniffed = sniffImageMime(bytes);
  if (!sniffed || sniffed !== claimedMime) return null;
  const headers = securityHeaders();
  headers.set("Content-Type", sniffed);
  headers.set("Cache-Control", cacheControl);
  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Content-Disposition", 'inline; filename="image"');
  headers.set("Content-Length", String(bytes.length));
  return new Response(bytes, { status: 200, headers });
}

/**
 * An image reply through the edge cache under a versioned key, so a new
 * upload never serves the old bytes. Cache errors fall back to a fresh build.
 */
export async function cachedImageResponse(request, cacheKeyPath, build) {
  const cache = typeof caches === "undefined" ? undefined : caches.default;
  if (!cache) return build();
  const key = new Request(new URL(cacheKeyPath, request.url).toString());
  try {
    const hit = await cache.match(key);
    if (hit) return hit;
  } catch {
    // a cache miss is fine; build it fresh
  }
  const response = await build();
  if (response && response.status === 200) {
    try {
      await cache.put(key, response.clone());
    } catch {
      // caching is best-effort
    }
  }
  return response;
}
