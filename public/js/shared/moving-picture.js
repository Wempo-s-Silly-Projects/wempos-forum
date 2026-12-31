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

// What's inside a GIF, an animated PNG or an animated WebP, read from the
// bytes alone. The server makes stills with it, the browser measures frames.

const at4 = (bytes, at) => String.fromCharCode(...bytes.subarray(at, at + 4));
const be16 = (bytes, at) => (bytes[at] << 8) | bytes[at + 1];
const be32 = (bytes, at) => be16(bytes, at) * 65536 + be16(bytes, at + 2);
const le16 = (bytes, at) => bytes[at] | (bytes[at + 1] << 8);
const le24 = (bytes, at) => le16(bytes, at) | (bytes[at + 2] << 16);
const le32 = (bytes, at) => le24(bytes, at) + bytes[at + 3] * 2 ** 24;

function join(parts) {
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

const broken = (what) => new Error(`can't read this picture: ${what}`);

// ---- GIF -----------------------------------------------------------------------------

const tableSize = (flags) => (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);

function afterBlocks(bytes, from) {
  let at = from;
  while (at < bytes.length) {
    if (bytes[at] === 0) return at + 1;
    at += bytes[at] + 1;
  }
  throw broken("it ends too early");
}

/** The parts of a GIF, in order: { kind: "control" | "loop" | "image" | "other", start, end }. */
function* gifParts(bytes) {
  let at = 13 + tableSize(bytes[10]);
  while (at < bytes.length) {
    const start = at;
    if (bytes[at] === 0x3b) return;
    if (bytes[at] === 0x21) {
      at = afterBlocks(bytes, at + 2);
      const isLoop = bytes[start + 1] === 0xff && ["NETSCAPE2.0", "ANIMEXTS1.0"].includes(String.fromCharCode(...bytes.subarray(start + 3, start + 14)));
      yield { kind: bytes[start + 1] === 0xf9 ? "control" : isLoop ? "loop" : "other", start, end: at };
    } else if (bytes[at] === 0x2c) {
      at = afterBlocks(bytes, at + 10 + tableSize(bytes[at + 9]) + 1);
      yield { kind: "image", start, end: at };
    } else throw broken("an unknown part");
  }
}

function gifStill(bytes) {
  const keep = [bytes.subarray(0, 13 + tableSize(bytes[10]))];
  let first = null;
  try {
    for (const { kind, start, end } of gifParts(bytes)) {
      if (kind === "image") {
        if (first) return first;
        first = join([...keep, bytes.subarray(start, end), Uint8Array.of(0x3b)]);
      } else if (kind === "control" && !first) keep[1] = bytes.subarray(start, end);
    }
  } catch (error) {
    if (first) return first;
    throw error;
  }
  return bytes;
}

// The little pieces of 255 bytes as one.
function unblocked(bytes, from) {
  const parts = [];
  for (let at = from; bytes[at]; at += bytes[at] + 1) parts.push(bytes.subarray(at + 1, at + 1 + bytes[at]));
  return join(parts);
}

/** LZW. Throws unless it fills the frame exactly as it should. */
function unpackGif(data, minBits, pixels) {
  if (minBits < 1 || minBits > 11) throw broken("its colours are packed oddly");
  const out = new Uint8Array(pixels);
  const clear = 1 << minBits;
  const stop = clear + 1;
  const prefix = new Uint16Array(4096);
  const last = new Uint8Array(4096);
  const lengths = new Uint16Array(4096).fill(1, 0, clear);
  for (let code = 0; code < clear; code += 1) last[code] = code;
  let [bits, size, next, held, holding, previous, at] = [minBits + 1, 1 << (minBits + 1), stop + 1, 0, 0, -1, 0];
  for (let from = 0; at < pixels;) {
    while (holding < bits) {
      if (from >= data.length) throw broken("a frame ends too early");
      held |= data[from] << holding;
      holding += 8;
      from += 1;
    }
    const code = held & (size - 1);
    held >>>= bits;
    holding -= bits;
    if (code === clear) {
      [bits, size, next, previous] = [minBits + 1, 1 << (minBits + 1), stop + 1, -1];
      continue;
    }
    if (code === stop) throw broken("a frame ends too early");
    if (code > next || (code === next && previous < 0) || (code > stop && previous < 0)) throw broken("a frame is damaged");
    const isNew = code === next;
    const length = isNew ? lengths[previous] + 1 : lengths[code];
    // Written from its end, which is how the table is linked.
    let walk = isNew ? previous : code;
    let to = at + length - 1;
    if (isNew) to -= 1;
    for (; to >= at; to -= 1) {
      if (to < pixels) out[to] = last[walk];
      if (to > at) walk = prefix[walk];
    }
    const firstColour = last[walk];
    if (isNew && at + length - 1 < pixels) out[at + length - 1] = firstColour;
    at += length;
    if (previous >= 0 && next < 4096) {
      prefix[next] = previous;
      last[next] = firstColour;
      lengths[next] = lengths[previous] + 1;
      next += 1;
      if (next === size && bits < 12) {
        bits += 1;
        size <<= 1;
      }
    }
    previous = code;
  }
  return out;
}

const PASSES = [[0, 8], [4, 8], [2, 4], [1, 2]];

function straightened(pixels, width, height) {
  const out = new Uint8Array(pixels.length);
  let line = 0;
  for (const [from, step] of PASSES) {
    for (let y = from; y < height; y += step) {
      out.set(pixels.subarray(line * width, (line + 1) * width), y * width);
      line += 1;
    }
  }
  return out;
}

const packed = (r, g, b) => (0xff000000 | (b << 16) | (g << 8) | r) >>> 0;

const readPalette = (bytes, at, size) => Uint32Array.from({ length: 256 }, (_, index) => (
  index * 3 < size ? packed(bytes[at + index * 3], bytes[at + index * 3 + 1], bytes[at + index * 3 + 2]) : packed(0, 0, 0)));

function gifFrame(bytes, { start }, control, screenPalette) {
  const flags = bytes[start + 9];
  const [width, height] = [le16(bytes, start + 5), le16(bytes, start + 7)];
  const dataAt = start + 10 + tableSize(flags);
  const palette = tableSize(flags) ? readPalette(bytes, start + 10, tableSize(flags)) : screenPalette;
  if (!palette || !width || !height) throw broken("a frame has no colours or no size");
  const controlFlags = control ? bytes[control.start + 3] : 0;
  const see = controlFlags & 1 ? bytes[control.start + 6] : -1;
  return {
    x: le16(bytes, start + 1),
    y: le16(bytes, start + 3),
    width,
    height,
    ms: control ? le16(bytes, control.start + 4) * 10 : 0,
    after: [null, null, "clear", "back"][(controlFlags >> 2) & 7] ?? null,
    covers: false,
    // 0 is see-through.
    pixels() {
      const raw = unpackGif(unblocked(bytes, dataAt + 1), bytes[dataAt], width * height);
      const colours = flags & 0x40 ? straightened(raw, width, height) : raw;
      return Uint32Array.from(colours, (index) => (index === see ? 0 : palette[index]));
    },
  };
}

function readGif(bytes) {
  const screenPalette = tableSize(bytes[10]) ? readPalette(bytes, 13, tableSize(bytes[10])) : null;
  const frames = [];
  let loops = false;
  let control = null;
  for (const part of gifParts(bytes)) {
    if (part.kind === "loop") loops = true;
    else if (part.kind === "control") control = part;
    else if (part.kind === "image") {
      frames.push(gifFrame(bytes, part, control, screenPalette));
      control = null;
    }
  }
  if (!frames.length) throw broken("there is no frame in it");
  return {
    // Some have a screen smaller than their first frame. Browsers show all of it.
    width: Math.max(le16(bytes, 6), frames[0].x + frames[0].width),
    height: Math.max(le16(bytes, 8), frames[0].y + frames[0].height),
    loops,
    frames,
  };
}

// ---- PNG ------------------------------------------------------------------------------

const PNG_START = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
const MOVES = new Set(["acTL", "fcTL", "fdAT"]);

function pngChunks(bytes) {
  const chunks = [];
  for (let at = 8; at + 12 <= bytes.length;) {
    const end = at + 12 + be32(bytes, at);
    if (end > bytes.length) throw broken("it ends too early");
    chunks.push({ type: at4(bytes, at + 4), data: bytes.subarray(at + 8, end - 4), whole: bytes.subarray(at, end) });
    at = end;
  }
  return chunks;
}

function pngStill(bytes) {
  const chunks = pngChunks(bytes);
  return chunks.some(({ type }) => MOVES.has(type)) ? join([PNG_START, ...chunks.filter(({ type }) => !MOVES.has(type)).map(({ whole }) => whole)]) : bytes;
}

const CRC = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});

const crc32 = (bytes) => (~bytes.reduce((sum, byte) => CRC[(sum ^ byte) & 255] ^ (sum >>> 8), 0xffffffff)) >>> 0;
const as32 = (value) => Uint8Array.of(value >>> 24, value >>> 16, value >>> 8, value);

function pngChunk(type, data) {
  const body = join([Uint8Array.from(type, (letter) => letter.charCodeAt(0)), data]);
  return join([as32(data.length), body, as32(crc32(body))]);
}

function readPng(bytes) {
  const chunks = pngChunks(bytes);
  const header = chunks[0].data;
  const control = chunks.find(({ type }) => type === "acTL")?.data;
  const firstData = chunks.findIndex(({ type }) => type === "IDAT");
  if (!control || chunks.findIndex(({ type }) => type === "acTL") > firstData) throw broken("it says it moves too late");
  // Colours and such, which every frame needs.
  const shared = chunks.slice(1, firstData).filter(({ type }) => !MOVES.has(type)).map(({ whole }) => whole);
  const frames = [];
  let parts = null;
  for (const { type, data } of chunks) {
    if (type === "fcTL") {
      const [width, height] = [be32(data, 4), be32(data, 8)];
      const under = be16(data, 22) || 100;
      parts = [];
      const own = parts;
      frames.push({
        x: be32(data, 12), y: be32(data, 16), width, height, ms: (be16(data, 20) * 1000) / under,
        after: [null, "clear", "back"][data[24]] ?? null,
        covers: data[25] === 0,
        file: () => new Blob([PNG_START, pngChunk("IHDR", join([as32(width), as32(height), header.subarray(8)])), ...shared,
          pngChunk("IDAT", join(own)), pngChunk("IEND", new Uint8Array())], { type: "image/png" }),
      });
    } else if (type === "IDAT") parts?.push(data);
    else if (type === "fdAT") parts?.push(data.subarray(4));
  }
  if (!frames.length || frames.length !== be32(control, 0)) throw broken("frames are missing");
  if (frames[0].after === "back") frames[0].after = "clear";
  return { width: be32(header, 0), height: be32(header, 4), loops: be32(control, 4) !== 1, frames };
}

// ---- WebP -----------------------------------------------------------------------------

function webpChunks(bytes) {
  const chunks = [];
  for (let at = 0; at + 8 <= bytes.length;) {
    const size = le32(bytes, at + 4);
    if (at + 8 + size > bytes.length) throw broken("it ends too early");
    chunks.push({ type: at4(bytes, at), data: bytes.subarray(at + 8, at + 8 + size) });
    at += 8 + size + (size % 2);
  }
  return chunks;
}

const asLe = (value, count) => Uint8Array.from({ length: count }, (_, index) => (value / 2 ** (8 * index)) & 255);
const asLetters = (text) => Uint8Array.from(text, (letter) => letter.charCodeAt(0));
const webpChunk = ({ type, data }) => join([asLetters(type), asLe(data.length, 4), data, new Uint8Array(data.length % 2)]);

/** One frame of an animated WebP as a WebP of its own. */
function webpFrameFile(data, colours) {
  const inside = webpChunks(data.subarray(16)).filter(({ type }) => ["ALPH", "VP8 ", "VP8L"].includes(type));
  if (!inside.length) throw broken("a frame is empty");
  const flags = 0x10 | (colours ? 0x20 : 0);
  const head = { type: "VP8X", data: join([Uint8Array.of(flags, 0, 0, 0), data.subarray(6, 12)]) };
  const body = join([asLetters("WEBP"), ...[head, ...(colours ? [colours] : []), ...inside].map(webpChunk)]);
  return join([asLetters("RIFF"), asLe(body.length, 4), body]);
}

function webpStill(bytes) {
  const chunks = webpChunks(bytes.subarray(12));
  const first = chunks.find(({ type }) => type === "ANMF");
  return first ? webpFrameFile(first.data, chunks.find(({ type }) => type === "ICCP")) : bytes;
}

function readWebp(bytes) {
  const chunks = webpChunks(bytes.subarray(12));
  const head = chunks.find(({ type }) => type === "VP8X")?.data;
  const colours = chunks.find(({ type }) => type === "ICCP");
  const settings = chunks.find(({ type }) => type === "ANIM")?.data;
  const frames = chunks.filter(({ type }) => type === "ANMF").map(({ data }) => ({
    x: le24(data, 0) * 2, y: le24(data, 3) * 2, width: le24(data, 6) + 1, height: le24(data, 9) + 1, ms: le24(data, 12),
    after: data[15] & 1 ? "clear" : null,
    covers: (data[15] & 2) !== 0,
    file: () => new Blob([webpFrameFile(data, colours)], { type: "image/webp" }),
  }));
  if (!head || !settings || !frames.length) throw broken("frames are missing");
  return { width: le24(head, 4) + 1, height: le24(head, 7) + 1, loops: le16(settings, 4) !== 1, frames };
}

// ---- any of them -----------------------------------------------------------------------

function kindOf(bytes) {
  if (at4(bytes, 0) === "GIF8") return { still: gifStill, read: readGif };
  if (at4(bytes, 0) === "RIFF" && at4(bytes, 8) === "WEBP") return { still: webpStill, read: readWebp };
  return PNG_START.every((byte, index) => bytes[index] === byte) ? { still: pngStill, read: readPng } : null;
}

/** The first frame as a picture of its own, or the very same bytes when it doesn't move. Null when it can't be read. */
export function stillOf(bytes) {
  const kind = kindOf(bytes);
  if (!kind) return bytes;
  try {
    return kind.still(bytes);
  } catch {
    return null;
  }
}

/**
 * { width, height, loops, frames } of one that moves. A frame has its place,
 * `ms`, what happens `after` it (null, "clear" or "back") and `covers` (its
 * see-through parts wipe what was there). A GIF frame has `pixels()`; the
 * others have `file()`, a still picture a browser can draw. Throws on one that
 * can't be read.
 */
export const readMoving = (bytes) => kindOf(bytes).read(bytes);
