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

// Opens a stored picture and gives back its dots, on the server, so a smaller
// copy can be compared with it (api/picture-sizes.js).
//
// It is picky on purpose. Two programs can read one odd file as two different
// pictures, and then a copy could match what we see here and not what staff
// saw. So anything unusual (a colour profile, a broken checksum, bytes left
// over, a rare format) is an error, and a picture with an error gets no copies.
import { frameTime } from "../../public/js/shared/picture-match.js";
import { sniffImageMime } from "./images.js";

/** A picture this file won't open. Not a fault: it just gets no copies. */
export class OddPicture extends Error {}
const odd = (why) => { throw new OddPicture(why); };
const need = (fine, why) => fine || odd(why);

const viewOf = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
const text = (bytes, at, length) => String.fromCharCode(...bytes.subarray(at, at + length));

// ---- the parts of a moving picture ------------------------------------------------

const KEEP = 0;
const CLEAR = 1;
const PUT_BACK = 2;

function draw(page, width, { left, top, picture, blend }) {
  for (let y = 0; y < picture.height; y += 1) {
    let to = ((top + y) * width + left) * 4;
    let from = y * picture.width * 4;
    if (!blend) {
      page.set(picture.data.subarray(from, from + picture.width * 4), to);
      continue;
    }
    for (let x = 0; x < picture.width; x += 1, to += 4, from += 4) {
      const alpha = picture.data[from + 3];
      if (alpha === 0) continue;
      if (alpha === 255 || page[to + 3] === 0) {
        for (let part = 0; part < 4; part += 1) page[to + part] = picture.data[from + part];
        continue;
      }
      const under = page[to + 3] * (1 - alpha / 255);
      const both = alpha + under;
      for (let part = 0; part < 3; part += 1) page[to + part] = Math.round((picture.data[from + part] * alpha + page[to + part] * under) / both);
      page[to + 3] = Math.round(both);
    }
  }
}

function clear(page, width, { left, top, picture }) {
  for (let y = 0; y < picture.height; y += 1) {
    const at = ((top + y) * width + left) * 4;
    page.fill(0, at, at + picture.width * 4);
  }
}

// Frames as a reader sees them, one at a time: a long one doesn't fit in memory whole.
// What comes out is only good until the next one.
async function* shown({ width, height }, parts) {
  const page = new Uint8ClampedArray(width * height * 4);
  for await (const part of parts) {
    need(part.left + part.picture.width <= width && part.top + part.picture.height <= height, "a frame outside the picture");
    const before = part.after === PUT_BACK ? page.slice() : null;
    draw(page, width, part);
    yield { time: frameTime(part.time), picture: { data: page, width, height } };
    if (part.after === CLEAR) clear(page, width, part);
    if (before) page.set(before);
  }
}

// ---- PNG ----------------------------------------------------------------------------

const CRC = Uint32Array.from({ length: 256 }, (_, start) => {
  let value = start;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value >>> 0;
});

function crcOf(bytes) {
  let value = 0xffffffff;
  for (const byte of bytes) value = CRC[(value ^ byte) & 255] ^ (value >>> 8);
  return (value ^ 0xffffffff) >>> 0;
}

const PNG_PLAIN = new Set(["IHDR", "PLTE", "tRNS", "IDAT", "IEND", "acTL", "fcTL", "fdAT", "sRGB", "pHYs", "sBIT", "bKGD", "hIST"]);
const PNG_CHANNELS = Object.freeze({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 });

function pngChunks(bytes) {
  const view = viewOf(bytes);
  const chunks = [];
  for (let at = 8; at < bytes.length;) {
    need(at + 12 <= bytes.length, "PNG: cut off");
    const size = view.getUint32(at);
    need(at + 12 + size <= bytes.length, "PNG: cut off");
    const name = text(bytes, at + 4, 4);
    need(PNG_PLAIN.has(name), `PNG: ${name}`);
    need(view.getUint32(at + 8 + size) === crcOf(bytes.subarray(at + 4, at + 8 + size)), "PNG: wrong checksum");
    chunks.push({ name, data: bytes.subarray(at + 8, at + 8 + size) });
    at += 12 + size;
  }
  need(chunks[0]?.name === "IHDR" && chunks.at(-1).name === "IEND", "PNG: wrong order");
  for (const name of ["IHDR", "PLTE", "tRNS", "acTL", "IEND"]) need(chunks.filter((one) => one.name === name).length <= 1, `PNG: two ${name}`);
  return chunks;
}

// Never more than was promised, so a small file can't unpack into a huge one.
async function unpacked(parts, size) {
  const out = new Uint8Array(size);
  let filled = 0;
  const stream = new Blob(parts).stream().pipeThrough(new DecompressionStream("deflate"));
  try {
    for await (const piece of stream) {
      need(filled + piece.length <= size, "PNG: too many dots");
      out.set(piece, filled);
      filled += piece.length;
    }
  } catch (error) {
    throw error instanceof OddPicture ? error : new OddPicture(`PNG: ${error.message}`);
  }
  need(filled === size, "PNG: too few dots");
  return out;
}

function unfilter(raw, stride, step) {
  const rows = raw.length / (stride + 1);
  for (let row = 0; row < rows; row += 1) {
    const start = row * (stride + 1) + 1;
    const filter = raw[start - 1];
    need(filter <= 4, "PNG: unknown filter");
    if (filter === 0) continue;
    for (let at = 0; at < stride; at += 1) {
      const left = at >= step ? raw[start + at - step] : 0;
      const up = row ? raw[start + at - stride - 1] : 0;
      let guess = left;
      if (filter === 2) guess = up;
      else if (filter === 3) guess = (left + up) >> 1;
      else if (filter === 4) {
        const corner = row && at >= step ? raw[start + at - stride - 1 - step] : 0;
        const [a, b, c] = [Math.abs(up - corner), Math.abs(left - corner), Math.abs(left + up - 2 * corner)];
        guess = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      raw[start + at] += guess;
    }
  }
}

async function pngDots({ depth, colour, palette, see }, width, height, parts) {
  const channels = PNG_CHANNELS[colour];
  const stride = Math.ceil((width * channels * depth) / 8);
  const raw = await unpacked(parts, (stride + 1) * height);
  unfilter(raw, stride, Math.max(1, (channels * depth) / 8));
  const data = new Uint8ClampedArray(width * height * 4);
  const most = 2 ** depth - 1;
  for (let y = 0; y < height; y += 1) {
    const start = y * (stride + 1) + 1;
    for (let x = 0; x < width; x += 1) {
      const to = (y * width + x) * 4;
      if (channels === 1) {
        const bit = x * depth;
        const value = (raw[start + (bit >> 3)] >> (8 - depth - (bit & 7))) & most;
        if (colour === 3) {
          need(value * 3 < palette.length, "PNG: a colour that isn't there");
          data.set(palette.subarray(value * 3, value * 3 + 3), to);
          data[to + 3] = see[value] ?? 255;
        } else {
          data.fill((value * 255) / most, to, to + 3);
          data[to + 3] = see.length && viewOf(see).getUint16(0) === value ? 0 : 255;
        }
        continue;
      }
      const from = start + x * channels;
      if (channels === 2) {
        data.fill(raw[from], to, to + 3);
        data[to + 3] = raw[from + 1];
        continue;
      }
      for (let part = 0; part < 3; part += 1) data[to + part] = raw[from + part];
      data[to + 3] = channels === 4 ? raw[from + 3] : 255;
      if (channels === 3 && see.length && [0, 1, 2].every((part) => viewOf(see).getUint16(part * 2) === raw[from + part])) data[to + 3] = 0;
    }
  }
  return { data, width, height };
}

function openPng(bytes) {
  const chunks = pngChunks(bytes);
  const one = (name) => chunks.find((chunk) => chunk.name === name)?.data ?? new Uint8Array(0);
  const head = viewOf(one("IHDR"));
  need(head.byteLength === 13, "PNG: no header");
  const [width, height] = [head.getUint32(0), head.getUint32(4)];
  const [depth, colour, packing, filter, interlaced] = [8, 9, 10, 11, 12].map((at) => head.getUint8(at));
  need(colour in PNG_CHANNELS && depth <= 8 && (depth === 8 || colour === 0 || colour === 3), "PNG: a rare kind of colour");
  need([1, 2, 4, 8].includes(depth) && packing === 0 && filter === 0 && interlaced === 0, "PNG: a rare kind");
  const see = one("tRNS");
  need(!see.length || (colour === 3 && see.length <= 256) || see.length === { 0: 2, 2: 6 }[colour], "PNG: odd see-through dots");
  const how = { depth, colour, palette: one("PLTE"), see };
  const still = chunks.filter(({ name }) => name === "IDAT").map(({ data }) => data);
  need(still.length, "PNG: empty");
  const moves = one("acTL");
  if (!moves.length) {
    need(!chunks.some(({ name }) => name === "fcTL" || name === "fdAT"), "PNG: half an animation");
    return { width, height, frames: 1, still: () => pngDots(how, width, height, still) };
  }

  // The still inside has to be the first frame: otherwise there are two pictures in here.
  const parts = [];
  for (const { name, data } of chunks) {
    const view = viewOf(data);
    if (name === "fcTL") {
      need(data.length === 26 && view.getUint32(0) === parts.reduce((sum, part) => sum + 1 + part.later, 0), "PNG: frames out of order");
      parts.push({
        width: view.getUint32(4), height: view.getUint32(8), left: view.getUint32(12), top: view.getUint32(16),
        time: (view.getUint16(20) / (view.getUint16(22) || 100)) * 1000, after: data[24], blend: data[25] === 1, later: 0, data: [],
      });
    } else if (name === "IDAT") {
      need(parts.length === 1, "PNG: a still that isn't a frame");
      parts[0].data.push(data);
    } else if (name === "fdAT") {
      need(parts.length > 1 && data.length > 4, "PNG: frames out of order");
      const part = parts.at(-1);
      need(view.getUint32(0) === parts.reduce((sum, each) => sum + 1 + each.later, 0), "PNG: frames out of order");
      part.later += 1;
      part.data.push(data.subarray(4));
    }
  }
  need(viewOf(moves).getUint32(0) === parts.length && parts.every(({ data, after }) => data.length && after <= 2), "PNG: frames missing");
  need(parts[0].width === width && parts[0].height === height && !parts[0].left && !parts[0].top, "PNG: an odd first frame");
  need(parts.every((part) => part.width && part.height && part.width <= width && part.height <= height), "PNG: a frame outside the picture");
  async function* frames() {
    for (const part of parts) yield { ...part, picture: await pngDots(how, part.width, part.height, part.data) };
  }
  return { width, height, frames: parts.length, moving: () => shown({ width, height }, frames()) };
}

// ---- GIF ----------------------------------------------------------------------------

// LZW, exactly as many dots as the frame has: no more, no fewer.
function gifDots(codes, least, count) {
  const out = new Uint8Array(count);
  const before = new Int16Array(4096);
  const last = new Uint8Array(4096);
  const stack = new Uint8Array(4097);
  const start = 1 << least;
  for (let code = 0; code < start; code += 1) last[code] = code;
  let [size, next, old, first, held, bits, filled, at] = [least + 1, start + 2, -1, 0, 0, 0, 0, 0];
  for (;;) {
    while (bits < size) {
      need(at < codes.length, "GIF: cut off");
      held |= codes[at] << bits;
      at += 1;
      bits += 8;
    }
    const code = held & ((1 << size) - 1);
    held >>>= size;
    bits -= size;
    if (code === start) { [size, next, old] = [least + 1, start + 2, -1]; continue; }
    if (code === start + 1) break;
    let high = 0;
    let now = code;
    if (old < 0) need(code < start, "GIF: a broken code");
    else if (code >= next) {
      need(code === next && next < 4096, "GIF: a broken code");
      stack[high] = first;
      high += 1;
      now = old;
    }
    while (now >= start) {
      stack[high] = last[now];
      high += 1;
      now = before[now];
    }
    first = last[now];
    stack[high] = first;
    high += 1;
    need(filled + high <= count, "GIF: too many dots");
    while (high > 0) {
      high -= 1;
      out[filled] = stack[high];
      filled += 1;
    }
    if (old >= 0 && next < 4096) {
      before[next] = old;
      last[next] = first;
      next += 1;
      if (next === 1 << size && size < 12) size += 1;
    }
    old = code;
  }
  need(filled === count, "GIF: too few dots");
  return out;
}

function gifPicture({ width, height, colours, clearColour, interlaced, codes, least }) {
  const dots = gifDots(codes, least, width * height);
  const rows = interlaced ? [[0, 8], [4, 8], [2, 4], [1, 2]].flatMap(([from, step]) => {
    const list = [];
    for (let y = from; y < height; y += step) list.push(y);
    return list;
  }) : null;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const line = (rows ? rows[y] : y) * width;
    for (let x = 0; x < width; x += 1) {
      const colour = dots[y * width + x];
      if (colour === clearColour) continue;
      need(colour * 3 < colours.length, "GIF: a colour that isn't there");
      const to = (line + x) * 4;
      data[to] = colours[colour * 3];
      data[to + 1] = colours[colour * 3 + 1];
      data[to + 2] = colours[colour * 3 + 2];
      data[to + 3] = 255;
    }
  }
  return { data, width, height };
}

function openGif(bytes) {
  const view = viewOf(bytes);
  const [width, height] = [view.getUint16(6, true), view.getUint16(8, true)];
  const table = (flags, at) => (flags & 0x80 ? bytes.subarray(at, at + 3 * 2 ** ((flags & 7) + 1)) : null);
  const shared = table(bytes[10], 13);
  let at = 13 + (shared?.length ?? 0);
  const pieces = () => {
    const list = [];
    for (;;) {
      need(at < bytes.length, "GIF: cut off");
      const size = bytes[at];
      at += 1;
      if (size === 0) return list;
      need(at + size <= bytes.length, "GIF: cut off");
      list.push(bytes.subarray(at, at + size));
      at += size;
    }
  };
  const parts = [];
  let note = null;
  for (;;) {
    need(at < bytes.length, "GIF: cut off");
    const kind = bytes[at];
    if (kind === 0x3b) break;
    if (kind === 0x21) {
      const label = bytes[at + 1];
      at += 2;
      const [data] = pieces();
      if (label === 0xf9) {
        need(!note && data?.length === 4, "GIF: odd timing");
        const after = (data[0] >> 2) & 7;
        need(after <= 3, "GIF: an odd way to clear up");
        note = { time: (data[1] | (data[2] << 8)) * 10, after: [KEEP, KEEP, CLEAR, PUT_BACK][after], clearColour: data[0] & 1 ? data[3] : -1 };
      } else need(label === 0xff, "GIF: an odd extra");
      continue;
    }
    need(kind === 0x2c && at + 11 < bytes.length, "GIF: an odd part");
    const [left, top, wide, high] = [1, 3, 5, 7].map((offset) => view.getUint16(at + offset, true));
    const flags = bytes[at + 9];
    const own = table(flags, at + 10);
    at += 10 + (own?.length ?? 0);
    const least = bytes[at];
    at += 1;
    need(least >= 2 && least <= 8 && (own ?? shared) && wide && high && left + wide <= width && top + high <= height, "GIF: an odd frame");
    const codes = pieces();
    parts.push({ ...(note ?? { time: 0, after: KEEP, clearColour: -1 }), left, top, width: wide, height: high, colours: own ?? shared, interlaced: Boolean(flags & 0x40), least, codes, blend: true });
    note = null;
  }
  need(at === bytes.length - 1 && !note && parts.length && width && height, "GIF: something left over");
  function* frames() {
    for (const part of parts) {
      const codes = new Uint8Array(part.codes.reduce((sum, piece) => sum + piece.length, 0));
      let filled = 0;
      for (const piece of part.codes) { codes.set(piece, filled); filled += piece.length; }
      yield { ...part, picture: gifPicture({ ...part, codes }) };
    }
  }
  const moving = () => shown({ width, height }, frames());
  if (parts.length > 1) return { width, height, frames: parts.length, moving };
  return { width, height, frames: 1, still: async () => (await moving().next()).value.picture };
}

// ---- JPEG and WebP -------------------------------------------------------------------

// Both decoders are WebAssembly builds of the libraries browsers use themselves
// (libwebp and mozjpeg). Loaded only when a picture is really checked.
const decoders = new Map();
function decoderFor(name, load) {
  if (!decoders.has(name)) {
    decoders.set(name, load().catch((error) => {
      decoders.delete(name);
      throw error;
    }));
  }
  return decoders.get(name);
}

const jpegDecoder = () => decoderFor("jpeg", async () => {
  const [code, wasm] = await Promise.all([import("@jsquash/jpeg/decode.js"), import("@jsquash/jpeg/codec/dec/mozjpeg_dec.wasm")]);
  await code.init(wasm.default);
  return code.default;
});

const webpDecoder = () => decoderFor("webp", async () => {
  const [code, wasm] = await Promise.all([import("@jsquash/webp/decode.js"), import("@jsquash/webp/codec/dec/webp_dec.wasm")]);
  await code.init(wasm.default);
  return code.default;
});

const exactly = (bytes) => (bytes.byteOffset === 0 && bytes.length === bytes.buffer.byteLength ? bytes.buffer : bytes.slice().buffer);

async function decoded(decoder, bytes, width, height) {
  let picture;
  try {
    picture = await (await decoder())(exactly(bytes));
  } catch (error) {
    throw new OddPicture(`can't be opened: ${error?.message ?? error}`);
  }
  need(picture.width === width && picture.height === height, "another size than it says");
  return { data: picture.data, width, height };
}

function openJpeg(bytes) {
  const view = viewOf(bytes);
  let size = null;
  for (let at = 2; at < bytes.length;) {
    need(bytes[at] === 0xff && at + 4 <= bytes.length || (at === bytes.length - 2 && bytes[at + 1] === 0xd9), "JPEG: an odd part");
    const kind = bytes[at + 1];
    if (kind === 0xd9) { need(at === bytes.length - 2, "JPEG: something after the end"); break; }
    const length = view.getUint16(at + 2);
    if (kind === 0xc0 || kind === 0xc1 || kind === 0xc2) {
      need(!size && bytes[at + 4] === 8, "JPEG: two pictures");
      const colours = Array.from({ length: bytes[at + 9] }, (_, index) => bytes[at + 10 + index * 3]);
      need(["1", "0", "1,2,3", "0,1,2"].includes(colours.join()), "JPEG: rare colours");
      size = { height: view.getUint16(at + 5), width: view.getUint16(at + 7) };
    } else need([0xc4, 0xda, 0xdb, 0xdd, 0xe0].includes(kind), "JPEG: a rare kind");
    at += 2 + length;
    if (kind !== 0xda) continue;
    while (at < bytes.length && !(bytes[at] === 0xff && bytes[at + 1] !== 0 && !(bytes[at + 1] >= 0xd0 && bytes[at + 1] <= 0xd7))) at += 1;
  }
  need(size?.width && size.height, "JPEG: no size");
  return { ...size, frames: 1, still: () => decoded(jpegDecoder, bytes, size.width, size.height) };
}

// The profile Chrome puts in every WebP it makes: "sRGB", the usual colours,
// so a decoder that skips it sees the same picture. Any other one is odd.
const USUAL_COLOURS = Object.freeze({ size: 456, crc: 2863509043 });
const isUsual = ({ name, data }) => name === "ICCP" && data.length === USUAL_COLOURS.size && crcOf(data) === USUAL_COLOURS.crc;

const three = (bytes, at) => bytes[at] | (bytes[at + 1] << 8) | (bytes[at + 2] << 16);

function webpChunks(bytes, from, to) {
  const view = viewOf(bytes);
  const chunks = [];
  for (let at = from; at < to;) {
    need(at + 8 <= to, "WebP: cut off");
    const size = view.getUint32(at + 4, true);
    const end = at + 8 + size + (size % 2);
    need(end <= to, "WebP: cut off");
    chunks.push({ name: text(bytes, at, 4), data: bytes.subarray(at + 8, at + 8 + size), whole: bytes.subarray(at, end) });
    at = end;
  }
  return chunks;
}

function webpFile(width, height, chunks) {
  const seeThrough = chunks.some(({ name }) => name === "ALPH");
  const head = new Uint8Array(seeThrough ? 30 : 12);
  const inside = chunks.reduce((sum, { whole }) => sum + whole.length, 0);
  head.set([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]);
  viewOf(head).setUint32(4, head.length - 8 + inside, true);
  if (seeThrough) {
    head.set([0x56, 0x50, 0x38, 0x58, 10, 0, 0, 0, 0x10], 12);
    for (let byte = 0; byte < 3; byte += 1) {
      head[24 + byte] = ((width - 1) >> (8 * byte)) & 255;
      head[27 + byte] = ((height - 1) >> (8 * byte)) & 255;
    }
  }
  const out = new Uint8Array(head.length + inside);
  out.set(head);
  let at = head.length;
  for (const { whole } of chunks) { out.set(whole, at); at += whole.length; }
  return out;
}

// One picture is "VP8L" alone, or "VP8 " with or without its see-through part before it.
const isOnePicture = (chunks) => ["VP8 ", "VP8L", "ALPH,VP8 "].includes(chunks.map(({ name }) => name).join());

function openWebp(bytes) {
  need(viewOf(bytes).getUint32(4, true) === bytes.length - 8, "WebP: another length than it says");
  const chunks = webpChunks(bytes, 12, bytes.length);
  if (chunks[0]?.name !== "VP8X") {
    need(chunks.length === 1 && isOnePicture(chunks) && chunks[0].name !== "ALPH", "WebP: an odd part");
    const { name, data } = chunks[0];
    const view = viewOf(data);
    need(data.length > 10, "WebP: cut off");
    const [width, height] = name === "VP8 " ? [view.getUint16(6, true) & 0x3fff, view.getUint16(8, true) & 0x3fff]
      : [(view.getUint32(1, true) & 0x3fff) + 1, ((view.getUint32(1, true) >>> 14) & 0x3fff) + 1];
    return { width, height, frames: 1, still: () => decoded(webpDecoder, bytes, width, height) };
  }
  const [{ data: head }, ...rest] = chunks;
  need(head.length === 10, "WebP: cut off");
  if (head[0] & 0x20) need(rest.length && isUsual(rest.shift()), "WebP: a colour profile");
  const [width, height] = [three(head, 4) + 1, three(head, 7) + 1];
  if (!(head[0] & 2)) {
    need(isOnePicture(rest), "WebP: an odd part");
    return { width, height, frames: 1, still: () => decoded(webpDecoder, bytes, width, height) };
  }
  need(rest[0]?.name === "ANIM" && rest.length > 1 && rest.slice(1).every(({ name, data }) => name === "ANMF" && data.length > 24), "WebP: an odd animation");
  const parts = rest.slice(1).map(({ data }) => ({
    left: three(data, 0) * 2, top: three(data, 3) * 2, width: three(data, 6) + 1, height: three(data, 9) + 1,
    time: three(data, 12), blend: !(data[15] & 2), after: data[15] & 1 ? CLEAR : KEEP, inside: webpChunks(data, 16, data.length),
  }));
  need(parts.every((part) => isOnePicture(part.inside) && part.left + part.width <= width && part.top + part.height <= height), "WebP: an odd frame");
  async function* frames() {
    for (const part of parts) yield { ...part, picture: await decoded(webpDecoder, webpFile(part.width, part.height, part.inside), part.width, part.height) };
  }
  return { width, height, frames: parts.length, moving: () => shown({ width, height }, frames()) };
}

const OPENERS = Object.freeze({ "image/png": openPng, "image/gif": openGif, "image/jpeg": openJpeg, "image/webp": openWebp });

/**
 * What a picture is, without drawing it yet: { mime, width, height, frames }
 * plus still(), which gives the dots, or for a moving one moving(), which gives
 * { time, picture } frame by frame. Throws OddPicture when it isn't plain.
 */
export function openPicture(bytes) {
  const mime = sniffImageMime(bytes);
  need(mime, "not a picture");
  try {
    return { mime, ...OPENERS[mime](bytes) };
  } catch (error) {
    // Reading past the end of a broken file.
    throw error instanceof RangeError ? new OddPicture(`${mime}: cut off`) : error;
  }
}
