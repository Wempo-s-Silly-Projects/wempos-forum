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

// Opens what people have left of a forum: .warc(.gz), .wacz, a mirrored
// folder in a .zip or .tar(.gz), .mht(ml) and single .html files. Pages come
// out one at a time, and no file is ever held whole. What can't be read is
// counted through `onSkip(reason, { from, url })` and the rest goes on.
//
// Reasons: damaged, cut-short, too-big, password, packing, revisit (its first
// copy is missing), no-pages (a file we can't use), br, zstd, compress.
import { zipBodies, zipList } from "../archive.js";
import { looksLikeTar, readTar } from "../tar.js";
import { addressFromPath, placePage, unwrapWayback, webAddress } from "./address.js";
import { decodePage } from "./charset.js";
import { Damaged, gunzip, inflateRaw, Lookahead, looksLikeGzip } from "./inflate.js";

const PAGE_MAX_BYTES = 32 * 1024 * 1024;
const PICTURE_MAX_BYTES = 1_800_000;
const HEADERS_MAX_BYTES = 256 * 1024;
const LINE_MAX_BYTES = 1024 * 1024;
const SNIFF_BYTES = 1024;
/** Archives in archives: a .warc.gz in a .wacz is two deep already. */
const MAX_DEPTH = 6;

const PICTURE = /\.(?:jpe?g|png|gif|webp)$/i;
/** Never a page, so not even looked at. wget -K keeps a second copy (.orig),
 *  and so does HTTrack (hts-cache), without saying which were error pages. */
const OTHER_FILE = /(?:^|\/)(?:__MACOSX\/|hts-cache\/|\._)|\.(?:css|js|mjs|json|jsonl|cdxj?|ico|bmp|svgz?|avif|woff2?|ttf|otf|eot|mp[34]|og[gv]|webm|avi|mov|wav|swf|pdf|exe|rar|7z|xml|rss|atom|idx|orig)$/i;
const PAGE_FILE = /\.(?:x?html?|php\d?|aspx?|cgi|jsp)$/i;
const PAGE_START = /<(?:!doctype\s+html|html|head|body)\b/i;
const MAIL_START = /^(?:from|subject|date|mime-version|message-id|content-type|content-location|snapshot-content-location|x-[\w-]+):/i;

const ZIP_FILE = [0x50, 0x4b, 3, 4];
const ZIP_EMPTY = [0x50, 0x4b, 5, 6];
const ZIP_FILE_BYTES = 30;
const STORED = 0;
const DEFLATED = 8;
const WARC = [..."WARC/"].map((c) => c.charCodeAt(0));
const WARC_START = [..."WARC/1."].map((c) => c.charCodeAt(0));

const startsWith = (b, start) => start.every((x, i) => b[i] === x);
const WINDOWS_1252 = new TextDecoder("windows-1252");
const UTF_8 = new TextDecoder("utf-8", { ignoreBOM: true });
const latin = (b) => WINDOWS_1252.decode(b);
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);

async function* once(bytes) {
  yield bytes;
}

/** Shared by one run: counts what's left out, and stays loud when the file
 *  itself can't be read (or our own code is wrong). */
class Run {
  failed = null;
  constructor({ onBytes, onSkip }) {
    this.onBytes = onBytes;
    this.onSkip = onSkip;
  }

  skip(error, place) {
    if (this.failed) throw this.failed;
    if (error instanceof TypeError || error instanceof ReferenceError) throw error;
    this.onSkip?.(error instanceof Damaged ? error.reason : "damaged", { from: place.from, url: place.url ?? "" });
  }

  async *bytes(file, counted) {
    const reader = file.stream().getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read().catch((error) => {
          this.failed = error;
          throw error;
        });
        if (done) return;
        if (counted) this.onBytes?.(value.length);
        yield value;
      }
    } finally {
      await reader.cancel().catch(() => undefined);
    }
  }
}

/** `size` bytes of `input` as a stream, then `atEnd`. */
function part(input, size, atEnd) {
  const state = { broken: false, left: size };
  const bytes = async function* () {
    try {
      while (state.left > 0) {
        const piece = await input.some(state.left);
        if (!piece) throw new Damaged("cut-short");
        state.left -= piece.length;
        // The end is checked before the last piece goes out.
        if (state.left === 0) await atEnd?.();
        yield piece;
      }
    } catch (error) {
      state.broken = true;
      throw error;
    }
  };
  state.stream = bytes();
  return state;
}

/** Reads the rest and forgets it. */
async function drain(stream) {
  while (!(await stream.next()).done);
}

async function readAll(input, max) {
  const parts = [];
  let size = 0;
  for (;;) {
    const piece = await input.some(max + 1);
    if (!piece) break;
    size += piece.length;
    if (size > max) throw new Damaged("too-big");
    parts.push(piece);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** Where the blank line after the headers ends, or -1. */
function headersEnd(b, from) {
  for (let nl = b.indexOf(10, Math.max(0, from - 2)); nl >= 0; nl = b.indexOf(10, nl + 1)) {
    if (nl === 0 || (nl === 1 && b[0] === 13)) return nl + 1;
    if (b[nl + 1] === 10) return nl + 2;
    if (b[nl + 1] === 13 && b[nl + 2] === 10) return nl + 3;
  }
  return -1;
}

/** No blank line in all that was read: nothing in it can be a record, so nobody
 *  has to go back and read it again (once for every "WARC/1.0" in there). */
async function noEnd(input, size) {
  await input.skip(size);
  throw Object.assign(new Damaged(), { isSpent: true });
}

/** Header lines up to the blank one, names in lower case. Null at the end. */
async function readHeaders(input, needsEnd = false) {
  let block = await input.atLeast(1);
  if (block.length === 0) return null;
  let end = headersEnd(block, 0);
  while (end < 0) {
    const had = block.length;
    if (had > HEADERS_MAX_BYTES) await noEnd(input, had);
    block = await input.atLeast(had + 1);
    if (block.length === had && needsEnd) await noEnd(input, had);
    if (block.length === had) end = had;
    else end = headersEnd(block, had);
  }
  const headers = new Map();
  for (const line of UTF_8.decode(await input.exact(end)).replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon > 0) headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }
  return headers;
}

const mimeOf = (type) => (type ?? "").split(";")[0].trim().toLowerCase();
const charsetOf = (type) => /\bcharset\s*=\s*["']?\s*([\w:.+-]+)/i.exec(type ?? "")?.[1];
const seconds = (text) => {
  const ms = Date.parse(text ?? "");
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
};

/** HTTP chunks -> the body. Some crawlers undo them and keep the header. */
function joinChunks(bytes) {
  const parts = [];
  let at = 0;
  while (at < bytes.length) {
    const nl = bytes.indexOf(10, at);
    const size = nl < 0 || nl - at > 200 ? null : /^([\da-f]{1,8})\s*(?:;.*)?\r?$/i.exec(latin(bytes.subarray(at, nl)));
    if (!size) {
      if (parts.length === 0) return bytes;
      break;
    }
    const n = parseInt(size[1], 16);
    if (n === 0) break;
    parts.push(bytes.subarray(nl + 1, nl + 1 + n));
    at = nl + 1 + n;
    if (bytes[at] === 13) at += 1;
    if (bytes[at] === 10) at += 1;
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let to = 0;
  for (const p of parts) {
    out.set(p, to);
    to += p.length;
  }
  return out;
}

/** Undoes Content-Encoding. A body that stops halfway keeps what there is. */
async function unpackBody(bytes, encodings, max) {
  let out = bytes;
  for (const name of encodings.toLowerCase().split(",").map((s) => s.trim()).reverse()) {
    if (name === "" || name === "identity" || out.length === 0) continue;
    const input = new Lookahead(once(out));
    let unpacked;
    if (name === "gzip" || name === "x-gzip") {
      if (!looksLikeGzip(out)) continue;
      unpacked = gunzip(input);
    } else if (name === "deflate") {
      if ((out[0] & 15) === 8 && ((out[0] << 8) | out[1]) % 31 === 0) await input.skip(2);
      unpacked = inflateRaw(input);
    } else {
      // Already undone by the crawler? Then it reads as a page.
      if (PAGE_START.test(latin(out.subarray(0, SNIFF_BYTES)))) continue;
      throw new Damaged(name);
    }
    const parts = [];
    let size = 0;
    try {
      for await (const p of unpacked) {
        size += p.length;
        if (size > max) throw new Damaged("too-big");
        parts.push(p);
      }
    } catch (error) {
      if (!(error instanceof Damaged && error.reason === "cut-short" && size > 0)) throw error;
    }
    out = await readAll(new Lookahead((async function* () {
      yield* parts;
    })()), max);
  }
  return out;
}

// --- .warc -------------------------------------------------------------

async function recordEnd(input) {
  const b = await input.atLeast(4);
  if (startsWith(b, [13, 10, 13, 10])) return;
  let i = 0;
  while (i < b.length && (b[i] === 13 || b[i] === 10)) i += 1;
  const rest = b.subarray(i, i + 4);
  if (rest.length > 0 && !WARC.slice(0, rest.length).every((x, k) => rest[k] === x)) throw new Damaged();
}

async function recordItem(headers, input, place) {
  const type = headers.get("warc-type");
  const url = webAddress((headers.get("warc-target-uri") ?? "").replace(/^<|>$/g, ""));
  if (!url || !["response", "resource", "revisit"].includes(type)) return null;
  const item = {
    ...place, path: null, url, at: seconds(headers.get("warc-date")), status: 200, body: input,
    ids: [headers.get("warc-payload-digest"), headers.get("warc-record-id")].filter(Boolean),
  };
  if (!/^application\/http/i.test(headers.get("content-type") ?? "") && type !== "revisit") {
    return { ...item, type: headers.get("content-type"), read: (max) => readAll(input, max) };
  }
  const start = latin((await input.line()) ?? new Uint8Array(0));
  const status = /^HTTP\/\d(?:\.\d)?\s+(\d{3})/.exec(start);
  if (!status && type === "response") throw new Damaged();
  const http = (status && (await readHeaders(input))) ?? new Map();
  const same = { status: status ? Number(status[1]) : 200, type: http.get("content-type") };
  if (type === "revisit") {
    const ids = [headers.get("warc-payload-digest"), headers.get("warc-refers-to")].filter(Boolean);
    return { ...item, ...same, ids, revisit: true };
  }
  const read = async (max) => {
    const raw = await readAll(input, max);
    const joined = /chunked/i.test(http.get("transfer-encoding") ?? "") ? joinChunks(raw) : raw;
    return unpackBody(joined, http.get("content-encoding") ?? "", max);
  };
  return { ...item, ...same, encoded: http.has("content-encoding") || http.has("transfer-encoding"), read };
}

async function* warcItems(input, place, run) {
  let lost = false;
  const lose = async (error, url) => {
    if (error) run.skip(error, { ...place, url });
    if (!error?.isSpent) input.rewind();
    lost = true;
  };
  for (;;) {
    let headers;
    let body;
    let item;
    try {
      if (lost) {
        if (!(await input.scan(WARC_START))) return;
        lost = false;
      }
      let line = await input.line();
      while (line && /^\s*$/.test(latin(line))) line = await input.line();
      if (!line) return;
      input.mark();
      if (!startsWith(line, WARC)) throw new Damaged();
      headers = await readHeaders(input, true);
      const length = headers?.get("content-length") ?? "";
      if (!/^\d{1,15}$/.test(length)) throw new Damaged(headers ? "damaged" : "cut-short");
      body = part(input, Number(length), () => recordEnd(input));
      item = await recordItem(headers, new Lookahead(body.stream), place);
    } catch (error) {
      await lose(error, headers?.get("warc-target-uri"));
      continue;
    }
    if (item) yield item;
    if (body.broken) {
      // Whoever was reading it has counted it.
      await lose(null);
      continue;
    }
    try {
      await body.stream.return();
      if (body.left > 0) {
        await input.skip(body.left - 1);
        if (!(await input.some(1))) throw new Damaged("cut-short");
        await recordEnd(input);
      }
    } catch (error) {
      await lose(error, item?.url);
    }
  }
}

// --- .mht --------------------------------------------------------------

function fromBase64(text) {
  try {
    return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  } catch {
    throw new Damaged();
  }
}

function fromQuoted(line) {
  let end = line.length;
  while (end > 0 && (line[end - 1] === 10 || line[end - 1] === 13)) end -= 1;
  const newline = line.subarray(end);
  while (end > 0 && (line[end - 1] === 32 || line[end - 1] === 9)) end -= 1;
  const soft = line[end - 1] === 61;
  const text = latin(line.subarray(0, end));
  const out = [];
  for (let i = 0; i < end - (soft ? 1 : 0); i += 1) {
    const hex = line[i] === 61 ? /^[\da-f]{2}$/i.exec(text.slice(i + 1, i + 3)) : null;
    out.push(hex ? parseInt(hex[0], 16) : line[i]);
    if (hex) i += 2;
  }
  return Uint8Array.from(soft ? out : [...out, ...newline]);
}

async function* mhtItems(input, place) {
  const top = (await readHeaders(input)) ?? new Map();
  const boundaries = new Set();
  const noteBoundary = (type) => {
    const m = /\bboundary\s*=\s*(?:"([^"]+)"|([^\s;]+))/i.exec(type ?? "");
    if (m) boundaries.add(`--${m[1] ?? m[2]}`);
  };
  const isBoundary = (line) => {
    if (line[0] !== 45 || line[1] !== 45) return false;
    const text = latin(line).trimEnd();
    return boundaries.has(text) || (text.endsWith("--") && boundaries.has(text.slice(0, -2)));
  };
  noteBoundary(top.get("content-type"));
  const at = seconds(top.get("date"));
  let first = true;
  let ended = false;
  const decoded = async function* (encoding) {
    let carry = "";
    let held = null;
    for (;;) {
      const line = await input.line(LINE_MAX_BYTES);
      if (!line || isBoundary(line)) {
        ended = !line;
        if (carry) yield fromBase64(carry);
        // The newline before a boundary belongs to the boundary.
        if (held) yield line ? held.subarray(0, held.length - (held[held.length - 2] === 13 ? 2 : held[held.length - 1] === 10 ? 1 : 0)) : held;
        return;
      }
      if (encoding === "base64") {
        carry += latin(line).replace(/\s+/g, "");
        const whole = carry.length - (carry.length % 4);
        if (whole > 0) yield fromBase64(carry.slice(0, whole));
        carry = carry.slice(whole);
        continue;
      }
      if (held) yield held;
      held = encoding === "quoted-printable" ? fromQuoted(line) : line;
    }
  };
  if (boundaries.size > 0) await drain(decoded("skip"));
  for (let headers = boundaries.size > 0 ? null : top; !ended; headers = null) {
    headers ??= await readHeaders(input);
    if (!headers) return;
    noteBoundary(headers.get("content-type"));
    const type = headers.get("content-type");
    const bytes = decoded((headers.get("content-transfer-encoding") ?? "").toLowerCase());
    const isPage = mimeOf(type).includes("html");
    const url = webAddress(headers.get("content-location") ?? "") || (isPage && first ? webAddress(top.get("snapshot-content-location") ?? top.get("content-location") ?? "") : "");
    // Frames without an address are adverts and the like.
    if (url || (isPage && first)) {
      const body = new Lookahead(bytes);
      yield { ...place, path: url ? null : place.path, url, at, status: 200, type: type ?? "", body, read: (max) => readAll(body, max) };
    }
    if (isPage) first = false;
    await drain(bytes);
  }
}

// --- archives and plain files ------------------------------------------

/** A .zip whose list is lost, file after file. */
async function* cutZip(input, place, run, depth) {
  while (await input.scan(ZIP_FILE)) {
    const head = view(await input.exact(ZIP_FILE_BYTES));
    if (head.byteLength < ZIP_FILE_BYTES) return;
    const name = UTF_8.decode(await input.exact(head.getUint16(26, true)));
    await input.skip(head.getUint16(28, true));
    const method = head.getUint16(8, true);
    const size = head.getUint32(18, true);
    if (name.endsWith("/") || (method !== DEFLATED && (method !== STORED || size === 0))) continue;
    const bytes = method === DEFLATED ? inflateRaw(input) : part(input, size).stream;
    const at = { ...place, from: `${place.from}/${name}`, path: name, at: null };
    try {
      yield* oneFile(bytes, at, run, depth);
      await drain(bytes);
    } catch (error) {
      run.skip(error, at);
    }
  }
}

async function* zipItems(place, reopen, run, depth) {
  let list;
  try {
    list = await zipList(reopen(false), () => reopen(false));
  } catch (error) {
    run.skip(error, place);
    yield* cutZip(new Lookahead(reopen(true)), place, run, depth);
    return;
  }
  const files = list.filter((f) => !f.name.endsWith("/") && !OTHER_FILE.test(f.name));
  for await (const { file, body } of zipBodies(reopen(true), files)) {
    const at = { ...place, from: `${place.from}/${file.name}`, path: file.name, at: file.time };
    try {
      if (file.locked) throw new Damaged("password");
      if (file.method !== STORED && file.method !== DEFLATED) throw new Damaged("packing");
      yield* oneFile(file.method === DEFLATED ? inflateRaw(new Lookahead(body)) : body, at, run, depth);
    } catch (error) {
      run.skip(error, at);
    }
  }
}

/** A file out of an archive: a picture as it is, anything else looked into. */
async function* oneFile(bytes, place, run, depth) {
  if (OTHER_FILE.test(place.path)) return;
  if (PICTURE.test(place.path)) yield plainItem(new Lookahead(bytes), place);
  else yield* itemsIn(new Lookahead(bytes), place, run, depth + 1);
}

const plainItem = (body, place) => ({ ...place, url: "", status: 200, body, read: (max) => readAll(body, max) });

/** Damage at the very start may only be a first page that's lost. */
async function firstBytes(inside, place, run) {
  for (;;) {
    try {
      await inside.atLeast(SNIFF_BYTES);
      return;
    } catch (error) {
      run.skip(error, place);
    }
  }
}

const TAR_BLOCK = 512;

/** The files of a .tar. After a damaged header it looks for the next good one. */
async function* tarItems(input, place, run, depth) {
  for (;;) {
    try {
      for await (const { name, time, body } of readTar(input)) {
        const at = { ...place, from: `${place.from}/${name}`, path: name, at: time };
        try {
          yield* oneFile(body, at, run, depth);
        } catch (error) {
          run.skip(error, at);
        }
      }
      return;
    } catch (error) {
      run.skip(error, place);
    }
    for (;;) {
      const head = await input.atLeast(TAR_BLOCK);
      if (head.length < TAR_BLOCK) return;
      if (looksLikeTar(head)) break;
      await input.skip(TAR_BLOCK);
    }
  }
}

async function* itemsIn(input, place, run, depth, reopen) {
  if (depth > MAX_DEPTH) throw new Damaged("packing");
  const head = await input.atLeast(SNIFF_BYTES);
  if (looksLikeGzip(head) || /\.warc\.gz$/i.test(place.path)) {
    const inside = new Lookahead(gunzip(input));
    await firstBytes(inside, place, run);
    yield* itemsIn(inside, { ...place, path: place.path.replace(/\.gz$/i, "") }, run, depth + 1);
  } else if (startsWith(head, ZIP_FILE) || startsWith(head, ZIP_EMPTY)) {
    if (reopen) {
      await input.close();
      yield* zipItems(place, reopen, run, depth);
    } else yield* cutZip(input, place, run, depth);
  } else if (startsWith(head, WARC)) {
    yield* warcItems(input, place, run);
  } else if (looksLikeTar(head) || /\.tar$/i.test(place.path)) {
    yield* tarItems(input, place, run, depth);
  } else {
    const text = latin(head);
    if (MAIL_START.test(text) && (/\.(?:mht|mhtml|eml)$/i.test(place.path) || /multipart\/related/i.test(text))) yield* mhtItems(input, place);
    else yield plainItem(input, place);
  }
}

async function* itemsOf(files, run) {
  for (const file of files) {
    const path = file.webkitRelativePath || file.name;
    const place = { from: path, path, at: null };
    if (OTHER_FILE.test(path)) continue;
    const input = new Lookahead(run.bytes(file, false));
    try {
      const zipped = startsWith(await input.atLeast(ZIP_FILE.length), ZIP_FILE);
      const reopen = (counted) => run.bytes(file, counted);
      yield* itemsIn(zipped ? input : new Lookahead(countBytes(input.rest(), run)), place, run, 0, reopen);
    } catch (error) {
      run.skip(error, place);
    } finally {
      await input.close();
    }
  }
}

/** A .zip is gone through once for its list, which isn't progress. */
async function* countBytes(source, run) {
  for await (const bytes of source) {
    run.onBytes?.(bytes.length);
    yield bytes;
  }
}

async function isPage(item) {
  const mime = mimeOf(item.type);
  if (mime.includes("html")) return true;
  if (mime !== "" && mime !== "application/octet-stream") return false;
  if (item.encoded) return true;
  const path = item.path ?? new URL(item.url).pathname;
  if (PICTURE.test(path) || OTHER_FILE.test(path)) return false;
  const start = latin(await item.body.atLeast(SNIFF_BYTES)).replace(/\0/g, "").slice(0, SNIFF_BYTES);
  return PAGE_START.test(start) || (item.path !== null && PAGE_FILE.test(path) && start.includes("<") && !start.trimStart().startsWith("<?php"));
}

const SHOWS_A_PAGE = new Set([200, 401, 403]);

function pageOf(item, bytes) {
  const { url, html, at } = placePage({ html: decodePage(bytes, charsetOf(item.type)), url: item.url, at: item.at, path: item.path });
  return { url, html, at, from: item.from, ...(item.status === 200 ? {} : { status: item.status }) };
}

/** Every saved page in `files` ([{ name, size, stream() }]), one at a time:
 *  { url, html, at, from }, and `status` when it was a 401 or 403.
 *  `onBytes(n)` hears how many more bytes were read. */
export async function* openSaved(files, { onBytes, onSkip } = {}) {
  const run = new Run({ onBytes, onSkip });
  const seen = new Set();
  const revisits = [];
  for await (const item of itemsOf(files, run)) {
    if (!SHOWS_A_PAGE.has(item.status)) continue;
    if (item.revisit) {
      if (!item.type || mimeOf(item.type).includes("html")) revisits.push(item);
      continue;
    }
    try {
      if (!(await isPage(item))) {
        if (item.path !== null && item.path === item.from && !PICTURE.test(item.path)) throw new Damaged("no-pages");
        continue;
      }
      const page = pageOf(item, await item.read(PAGE_MAX_BYTES));
      for (const id of item.ids ?? []) seen.add(`${id} ${item.url}`);
      yield page;
    } catch (error) {
      run.skip(error, item);
    }
  }
  yield* openRevisits(files, run, revisits.filter((r) => !r.ids.some((id) => seen.has(`${id} ${r.url}`))));
}

/** "Same as that other page" records: a second look for the pages they mean. */
async function* openRevisits(files, run, revisits) {
  const waiting = new Map();
  for (const r of revisits) for (const id of r.ids) waiting.set(id, [...(waiting.get(id) ?? []), r]);
  const done = new Set();
  if (waiting.size > 0) {
    const quiet = new Run({});
    for await (const item of itemsOf(files, quiet)) {
      if (item.revisit || !SHOWS_A_PAGE.has(item.status)) continue;
      const same = new Set((item.ids ?? []).flatMap((id) => waiting.get(id) ?? []).filter((r) => !done.has(r)));
      if (same.size === 0) continue;
      let bytes;
      try {
        if (!(await isPage(item))) continue;
        bytes = await item.read(PAGE_MAX_BYTES);
      } catch (error) {
        quiet.skip(error, item);
        continue;
      }
      for (const r of same) {
        done.add(r);
        yield pageOf({ ...item, url: r.url, at: r.at, from: r.from, status: r.status }, bytes);
      }
      if (done.size === revisits.length) break;
    }
  }
  for (const r of revisits) if (!done.has(r)) run.skip(new Damaged("revisit"), r);
}

// --- pictures ----------------------------------------------------------

function pictureType(b) {
  if (startsWith(b, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (startsWith(b, [0x89, 0x50, 0x4e, 0x47])) return "image/png";
  if (startsWith(b, [0x47, 0x49, 0x46, 0x38])) return "image/gif";
  if (startsWith(b, [0x52, 0x49, 0x46, 0x46]) && startsWith(b.subarray(8), [0x57, 0x45, 0x42, 0x50])) return "image/webp";
  return null;
}

/** http and https are one address here: a mirrored folder doesn't say. */
const pictureKey = (url) => url.replace(/^https?:/i, "").replace(/#.*$/, "");
/** "Topic_files/photo.jpg": where a browser puts a saved page's pictures. */
const besidePage = (path) => /([^/]+_files\/[^/]+)$/.exec(path)?.[1] ?? null;

/** The names one picture goes by, from its address or from its file in the archive. */
const namesFor = (url) => [pictureKey(url), besidePage(fileNameIn(url))].filter(Boolean);
function namesOf(item) {
  const address = item.url || addressFromPath(item.path);
  return [pictureKey(unwrapWayback(address)?.url ?? address), item.path === null ? null : besidePage(item.path)].filter(Boolean);
}

/** Every picture in `files`: { names, type, bytes }. What isn't one by its first
 *  bytes is passed over. type null: a "no" or a page came in that picture's place. */
async function* picturesIn(files, run, isWanted) {
  for await (const item of itemsOf(files, run)) {
    if (item.revisit) continue;
    const names = namesOf(item);
    if (item.url && ([401, 403].includes(item.status) || mimeOf(item.type).includes("html"))) { yield { names, type: null }; continue; }
    if (item.status !== 200 || !isWanted(names)) continue;
    try {
      const bytes = await item.read(PICTURE_MAX_BYTES);
      const type = pictureType(bytes);
      if (type) yield { names, type, bytes };
    } catch (error) {
      run.skip(error, item);
    }
  }
}

const isBeside = (name) => !name.startsWith("//");
/** Enough to tell two pictures apart (FNV-1a). */
function printOf(bytes) {
  let hash = 0x811c9dc5;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193);
  return `${bytes.length} ${hash >>> 0}`;
}

/** files -> names that stand for two different pictures there: a visitor's and
 *  a member's save of one page both have a "Topic_files/file.jpg". */
const clashes = new WeakMap();

/** Which pictures were saved along with the pages: a function that says so for
 *  an address. Not those an archive also has a "no" for: visitors got that. */
export async function savedMediaIn(files, { onBytes, onSkip } = {}) {
  const have = new Map();
  const unclear = new Set();
  const refused = new Set();
  const isNew = (names) => names.some((name) => isBeside(name) || !have.has(name));
  for await (const { names, type, bytes } of picturesIn(files, new Run({ onBytes, onSkip }), isNew)) {
    if (type === null) { refused.add(names[0]); continue; }
    const print = printOf(bytes);
    for (const name of names) {
      if (isBeside(name) && have.has(name) && have.get(name) !== print) unclear.add(name);
      have.set(name, print);
    }
  }
  clashes.set(files, unclear);
  return (url) => !refused.has(pictureKey(url)) && namesFor(url).some((name) => have.has(name) && !unclear.has(name));
}

/** The pictures of `wanted` (addresses) that are in `files`, each once:
 *  { url, type, bytes }. After savedMediaIn() with the same `files`. */
export async function* openSavedMedia(files, wanted, { onBytes, onSkip } = {}) {
  const left = new Map();
  for (const url of wanted) for (const name of namesFor(url)) if (!left.has(name) && !clashes.get(files)?.has(name)) left.set(name, url);
  const done = new Set();
  const wantedBy = (names) => left.get(names.find((name) => left.has(name)));
  const isWanted = (names) => { const url = wantedBy(names); return url !== undefined && !done.has(url); };
  for await (const { names, type, bytes } of picturesIn(files, new Run({ onBytes, onSkip }), isWanted)) {
    if (type === null) continue;
    const url = wantedBy(names);
    done.add(url);
    yield { url, type, bytes };
    if (done.size === wanted.size) return;
  }
}

function fileNameIn(url) {
  try {
    return decodeURIComponent(new URL(url).pathname);
  } catch {
    return url;
  }
}
