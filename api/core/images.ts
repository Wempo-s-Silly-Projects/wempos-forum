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

// v4.0 core leaf: image intake sanitization (polyglot / metadata payload
// defense), magic-byte sniffing, and egress re-verification. Imports the
// crypto leaf (random tokens), the http leaf (HttpError, securityHeaders) and
// two pure byte libraries (file-type, image-dimensions). Everything here is
// pure byte work — no D1 queries run here, no session.
import { type ForumDb, type ForumStatement } from "./forum-db.ts";
import { fileTypeFromBuffer } from "file-type";
import { imageDimensionsFromData } from "image-dimensions";
import { randomToken } from "./crypto.ts";
import { HttpError, securityHeaders } from "./http.ts";

type ImageMime = "image/jpeg" | "image/png" | "image/webp" | "image/gif";
type ByteRange = [start: number, end: number];

// Every caller reads inside a bounds check it has just made (see each
// parser's loop guard), so the ?? 0 never fires; it only satisfies
// noUncheckedIndexedAccess. Output bytes are unchanged.
function byteAt(bytes: Uint8Array, index: number): number {
  return bytes[index] ?? 0;
}

export function createAvatarVersion(): string {
  return randomToken(12);
}

export function blobToUint8Array(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  if (Array.isArray(value)) return Uint8Array.from(value);
  throw new HttpError(500, "stored picture data is invalid.");
}

export function sniffImageMime(bytes: unknown): ImageMime | null {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e &&
    bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a &&
    bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return "image/png";
  if (
    bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 &&
    bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 &&
    bytes[10] === 0x42 && bytes[11] === 0x50
  ) return "image/webp";
  if (
    bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 &&
    bytes[3] === 0x38 && (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) return "image/gif";
  return null;
}

// ---- Intake sanitization (polyglot / metadata payload defense) ----
//
// A magic-byte prefix says "this starts as an image", not "this is only an
// image". Classic smuggle vectors: a script payload appended AFTER the
// format's logical end (post-IEND/post-EOI bytes ride along because the
// header still sniffs clean), and payload text hidden in metadata segments
// (JPEG APPn/COM — EXIF, XMP, comments; PNG tEXt/zTXt/iTXt/eXIf; GIF
// comment extensions; WebP EXIF/XMP chunks). None of that executes inside a
// Worker (bytes are served, never interpreted) — but stored payloads are
// hygiene debt for anyone who later downloads or re-hosts the file, and they
// break content-addressed dedup (the same photo plus a hidden payload hashes
// differently). So intake now structurally PARSES each format: drop the
// metadata segments, truncate at the logical end, and REJECT anything that
// never reaches one (a truncated or malformed file fails even though its
// prefix sniffs fine). Kept bytes are copied verbatim — chunk CRCs, entropy
// data, animation extensions, and color profiles all survive untouched, so
// no re-encode (no WASM dependency) and no valid image is altered.
//
// Returns { bytes, mime } on success (bytes is the ORIGINAL object when
// nothing needed stripping) or null when the structure is invalid — callers
// translate that into their own 400.

// Rebuilds the byte set from the kept [start, end) slices. Returns the
// original object when nothing was dropped, so clean uploads cost no copy.
function assembleSanitized(bytes: Uint8Array, keep: readonly ByteRange[]): Uint8Array {
  let total = 0;
  for (const [start, end] of keep) total += end - start;
  if (total === bytes.length) return bytes;
  const output = new Uint8Array(total);
  let at = 0;
  for (const [start, end] of keep) {
    output.set(bytes.subarray(start, end), at);
    at += end - start;
  }
  return output;
}

// PNG: chunk walk. First chunk must be IHDR; text/EXIF-carrying ancillary
// chunks are dropped; everything else (IDAT, PLTE, tRNS, iCCP, gAMA, pHYs…)
// passes through with its CRC intact; the file must reach IEND, and any
// bytes after IEND (the classic append vector) are truncated away.
const PNG_DROP_CHUNKS = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);

function sanitizePng(bytes: Uint8Array): Uint8Array | null {
  const keep: ByteRange[] = [[0, 8]];
  let offset = 8;
  let seenIhdr = false;
  while (offset + 12 <= bytes.length) {
    const length = byteAt(bytes, offset) * 2 ** 24 + byteAt(bytes, offset + 1) * 2 ** 16 +
      byteAt(bytes, offset + 2) * 2 ** 8 + byteAt(bytes, offset + 3);
    if (length > bytes.length - offset - 12) return null;
    const type = String.fromCharCode(byteAt(bytes, offset + 4), byteAt(bytes, offset + 5), byteAt(bytes, offset + 6), byteAt(bytes, offset + 7));
    if (!/^[A-Za-z]{4}$/.test(type)) return null;
    if (type !== "IHDR" && !seenIhdr) return null;
    seenIhdr = true;
    const total = 12 + length;
    if (type === "IEND") {
      keep.push([offset, offset + total]);
      return assembleSanitized(bytes, keep);
    }
    if (!PNG_DROP_CHUNKS.has(type)) keep.push([offset, offset + total]);
    offset += total;
  }
  return null; // never reached IEND
}

// JPEG: marker walk. APPn (EXIF/XMP/...) and COM segments are dropped; SOF,
// DHT, DQT, DRI, SOS and entropy data pass through with byte stuffing (FF 00)
// and restart markers respected; the scan must reach EOI, and bytes after it
// are truncated. Handles progressive JPEGs (multiple SOS scans).
function jpegEntropyEnd(bytes: Uint8Array, from: number): number {
  let at = from;
  while (at + 1 < bytes.length) {
    if (bytes[at] === 0xff) {
      const next = byteAt(bytes, at + 1);
      if (next === 0x00 || (next >= 0xd0 && next <= 0xd7)) {
        at += 2;
        continue;
      }
      return at; // index of the 0xFF starting the next real marker
    }
    at += 1;
  }
  return -1; // stream ends without a marker: no EOI anywhere
}

function sanitizeJpeg(bytes: Uint8Array): Uint8Array | null {
  const keep: ByteRange[] = [[0, 2]]; // SOI
  let offset = 2;
  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    const marker = byteAt(bytes, offset + 1);
    if (marker === 0xff) {
      offset += 1; // fill bytes before a marker are legal
      continue;
    }
    if (marker === 0xd9) {
      keep.push([offset, offset + 2]); // EOI: the logical end of the image
      return assembleSanitized(bytes, keep);
    }
    if (marker === 0xd8 || marker < 0xc0) return null; // second SOI / marker invalid at this position
    if (offset + 4 > bytes.length) return null;
    const segmentLength = (byteAt(bytes, offset + 2) << 8) | byteAt(bytes, offset + 3);
    if (segmentLength < 2 || offset + 2 + segmentLength > bytes.length) return null;
    if (marker === 0xda) {
      // SOS: keep the header segment, then the entropy-coded scan up to the
      // next real marker (EOI, or the next scan's DHT/SOS in progressive).
      keep.push([offset, offset + 2 + segmentLength]);
      const entropyStart = offset + 2 + segmentLength;
      const stop = jpegEntropyEnd(bytes, entropyStart);
      if (stop === -1) return null;
      keep.push([entropyStart, stop]);
      offset = stop;
      continue;
    }
    const drop = (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe; // APPn + COM
    if (!drop) keep.push([offset, offset + 2 + segmentLength]);
    offset += 2 + segmentLength;
  }
  return null; // ran out of bytes before EOI
}

// GIF: block walk. Comment (0x21 0xFE) and plaintext (0x21 0x01) extensions
// are dropped; graphic control (0x21 0xF9) and application extensions
// (0x21 0xFF — the animation loop) survive, as do image descriptors with
// their color tables and LZW data; the file must reach its trailer (0x3B),
// and bytes after it are truncated.
function gifSubBlocksEnd(bytes: Uint8Array, from: number): number {
  let at = from;
  while (at < bytes.length) {
    const size = byteAt(bytes, at);
    at += 1;
    if (size === 0) return at;
    at += size;
  }
  return -1; // sub-block chain never terminated
}

function sanitizeGif(bytes: Uint8Array): Uint8Array | null {
  const packed = byteAt(bytes, 10);
  const colorTableBytes = (packed & 0x80) ? 3 * 2 ** ((packed & 0x07) + 1) : 0;
  let offset = 13 + colorTableBytes;
  const keep: ByteRange[] = [[0, offset]]; // header + logical screen descriptor (+ global color table)
  while (offset < bytes.length) {
    const block = bytes[offset];
    if (block === 0x3b) {
      keep.push([offset, offset + 1]); // trailer: the logical end
      return assembleSanitized(bytes, keep);
    }
    if (block === 0x21) {
      if (offset + 1 >= bytes.length) return null;
      const label = bytes[offset + 1];
      const end = gifSubBlocksEnd(bytes, offset + 2);
      if (end === -1) return null;
      if (label !== 0xfe && label !== 0x01) keep.push([offset, end]);
      offset = end;
      continue;
    }
    if (block === 0x2c) {
      if (offset + 10 > bytes.length) return null;
      const localTable = (byteAt(bytes, offset + 9) & 0x80) ? 3 * 2 ** ((byteAt(bytes, offset + 9) & 0x07) + 1) : 0;
      // Image data = LZW minimum-code-size byte, THEN the sub-block chain —
      // the +1 skips that bare code-size byte before the first size byte.
      const end = gifSubBlocksEnd(bytes, offset + 10 + localTable + 1);
      if (end === -1) return null;
      keep.push([offset, end]);
      offset = end;
      continue;
    }
    return null; // unknown block byte
  }
  return null; // never reached the trailer
}

// WebP: RIFF chunk walk bounded by the declared RIFF size. EXIF/XMP chunks
// are dropped; frame/animation chunks (VP8, VP8L, VP8X, ANIM/ANMF, ALPH)
// survive; at least one frame chunk must be present, and bytes past the RIFF
// end are truncated.
function sanitizeWebp(bytes: Uint8Array): Uint8Array | null {
  const riffSize = byteAt(bytes, 4) + byteAt(bytes, 5) * 2 ** 8 + byteAt(bytes, 6) * 2 ** 16 + byteAt(bytes, 7) * 2 ** 24;
  const riffEnd = 8 + riffSize;
  if (riffSize < 4 || riffEnd > bytes.length) return null;
  const keep: ByteRange[] = [[0, 12]];
  let offset = 12;
  let sawFrame = false;
  while (offset + 8 <= riffEnd) {
    const tag = String.fromCharCode(byteAt(bytes, offset), byteAt(bytes, offset + 1), byteAt(bytes, offset + 2), byteAt(bytes, offset + 3));
    const size = byteAt(bytes, offset + 4) + byteAt(bytes, offset + 5) * 2 ** 8 +
      byteAt(bytes, offset + 6) * 2 ** 16 + byteAt(bytes, offset + 7) * 2 ** 24;
    const total = 8 + size + (size % 2); // RIFF chunks are padded to even sizes
    if (offset + total > riffEnd) return null;
    if (tag === "VP8 " || tag === "VP8L" || tag === "VP8X") sawFrame = true;
    if (tag !== "EXIF" && tag !== "XMP ") keep.push([offset, offset + total]);
    offset += total;
  }
  if (offset !== riffEnd || !sawFrame) return null;
  const output = assembleSanitized(bytes, keep);
  if (output === bytes) return output;
  // Bytes were dropped: rewrite the RIFF size field to match, or the
  // container would claim more data than it holds.
  const newSize = output.length - 8;
  output[4] = newSize & 255;
  output[5] = (newSize >>> 8) & 255;
  output[6] = (newSize >>> 16) & 255;
  output[7] = (newSize >>> 24) & 255;
  return output;
}

export function sanitizeImage(bytes: Uint8Array): { bytes: Uint8Array; mime: ImageMime } | null {
  const mime = sniffImageMime(bytes);
  if (!mime) return null;
  const sanitized = mime === "image/png" ? sanitizePng(bytes)
    : mime === "image/jpeg" ? sanitizeJpeg(bytes)
    : mime === "image/gif" ? sanitizeGif(bytes)
    : sanitizeWebp(bytes);
  if (!sanitized) return null;
  return { bytes: sanitized, mime };
}

// ---- Authoritative intake inspection (upload safety pipeline) ----
//
// Every image intake route calls inspectImageUpload on the raw upload bytes.
// Two independent detectors must agree before anything is stored: the
// structural sniffer above (which the sanitizer walks) and the file-type
// library's signature table. A renamed .exe/.html/.svg, a PDF, or anything
// the two disagree on is refused. The client's own checks are a courtesy;
// this is the gate. file-type reports an animated PNG as image/apng — the
// same PNG container, so it maps back to image/png.
const FILE_TYPE_ALIASES: Readonly<Record<string, string>> = Object.freeze({ "image/apng": "image/png" });
// file-type readme: set a finite maxBufferSize for untrusted input (CWE-789),
// so a forged length field can't ask for a huge read buffer. 16 MiB sits above
// every upload cap (attachments are 10 MiB), so an honest image never hits it.
const FILE_TYPE_MAX_BUFFER_BYTES = 16 * 1024 * 1024;

async function detectedMime(bytes: Uint8Array): Promise<string | null> {
  try {
    const detected = await fileTypeFromBuffer(bytes, { maxBufferSize: FILE_TYPE_MAX_BUFFER_BYTES });
    if (!detected) return null;
    return FILE_TYPE_ALIASES[detected.mime] ?? detected.mime;
  } catch {
    // A parser hard-limit or malformed-structure error from the library is a
    // "could not identify" answer, never a pass.
    return null;
  }
}

// Width/height from the header bytes alone (image-dimensions), or null when
// the header does not carry them. Used for <img width/height> so attachments
// reserve their box before the bytes arrive (no layout shift).
export function imageDimensions(bytes: unknown): { width: number; height: number } | null {
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) return null;
  let size: ReturnType<typeof imageDimensionsFromData>;
  try {
    size = imageDimensionsFromData(bytes);
  } catch {
    return null;
  }
  if (!size || !Number.isSafeInteger(size.width) || !Number.isSafeInteger(size.height)) return null;
  if (size.width < 1 || size.height < 1) return null;
  return { width: size.width, height: size.height };
}

// Returns { mime, bytes, width, height } (bytes sanitized; width/height null
// when the header lacks them) or null when the upload is not an allowed image.
export async function inspectImageUpload(
  bytes: Uint8Array,
): Promise<{ mime: ImageMime; bytes: Uint8Array; width: number | null; height: number | null } | null> {
  const mime = sniffImageMime(bytes);
  if (!mime) return null;
  if (await detectedMime(bytes) !== mime) return null;
  const sanitized = sanitizeImage(bytes);
  if (!sanitized) return null;
  const size = imageDimensions(sanitized.bytes);
  return { mime, bytes: sanitized.bytes, width: size?.width ?? null, height: size?.height ?? null };
}

// Content-addressed dimensions row (migration 0080). INSERT OR IGNORE: the
// same clean bytes always have the same size, so the first writer wins.
// Returns null when there is nothing to record.
export function imageDimensionsStatement(
  db: ForumDb,
  hash: string,
  image: { readonly width?: number | null; readonly height?: number | null } | null | undefined,
): ForumStatement | null {
  if (!image?.width || !image?.height) return null;
  return db.prepare("INSERT OR IGNORE INTO image_dimensions (hash, width, height) VALUES (?, ?, ?)")
    .bind(hash, image.width, image.height);
}

// Egress for stored image bytes. The row's claimed MIME is re-verified
// against the bytes' magic signature at serve time — a mismatch (corrupt or
// tampered storage) fails SAFE as null, which every serving route turns into
// its own 404. Matched bytes get the full defensive set: the sniffed
// Content-Type (never a stored string alone), nosniff so browsers cannot
// guess the type, and Content-Disposition: inline with a fixed ASCII
// filename so no execution context is ever inherited from the path.
export function imageResponse(bytes: Uint8Array, claimedMime: unknown, cacheControl: string): Response | null {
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

// Edge cache for stored image bytes (the Workers Cache API, per data centre).
// D1 hands BLOB columns back as plain arrays of numbers, so rebuilding a big
// image from D1 is expensive: one attachment measured 224 ms of CPU in prod
// on 2026-12-17, against the Free plan's 10 ms. Callers still run their cheap
// metadata query (status, revocation, version) on EVERY request and only ask
// this cache for public, approved bytes, under a key that changes whenever
// the bytes may (content hash or avatar version). So a cached copy can never
// outlive a moderation decision. Where there is no Cache API (tests,
// workers.dev) every call is a miss, and a cache fault is a miss too.
export async function cachedImageResponse(
  request: Request, cacheKeyPath: string, build: () => Promise<Response | null>,
): Promise<Response | null> {
  // Workers' default cache; Node (tests) has none unless a test stubs one.
  const cache: Cache | undefined = typeof caches === "undefined" ? undefined : caches.default;
  if (!cache) return build();
  const key = new Request(new URL(cacheKeyPath, request.url).toString());
  try {
    const hit = await cache.match(key);
    if (hit) return hit;
  } catch {
    // Fall through to D1.
  }
  const response = await build();
  if (response && response.status === 200) {
    try {
      await cache.put(key, response.clone());
    } catch {
      // Serving matters more than caching.
    }
  }
  return response;
}
