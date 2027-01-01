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

// The pictures of a forum that is being packed (pack-forum.js). Each use of a
// picture gets a number, in the order of the posts, and a line that says where
// it comes from: an address on the old forum, or a place in the files a
// Discourse backup carries. The server fetches and checks them after the
// import opened (api/packed/picture-job.js).
//
// A line: { post, root, by, source, name, type?, size, url? | file?: [seq, start, length], left? },
// where `left` is the reason a file wasn't sent.
import { lineOf, PackWriter } from "../shared/thread-pack.js";
import { BACKUP_FILE_PREFIX } from "./discourse.js";
import { gunzipCapped, gzipBytes, MAX_UPLOAD_PIECE_BYTES } from "./upload-format.js";

/** The same as an ordinary import looks at (api/import/staged.js). The rest is listed. */
export const MAX_PICTURES_PER_POST = 2000;
const MAX_ADDRESS = 2000;
const MAX_NAME = 200;
const LINES_PER_PIECE = 5000;
const MAX_PIECE_BYTES = 64 * 1024 * 1024;

/** Numbers pictures and keeps their lines, zipped in Blobs: a big forum has millions. */
export class PictureLines {
  #lines = [];
  #pieces = [];
  count = 0;
  /** The files these pictures need, by their path in the backup. */
  paths = new Set();

  /** Answers the numbers of this post's pictures. */
  async add({ id, authorId }, root, images = []) {
    const numbers = [];
    for (const image of images.slice(0, MAX_PICTURES_PER_POST)) {
      this.count += 1;
      numbers.push(this.count);
      const isFile = image.url.startsWith(BACKUP_FILE_PREFIX);
      const path = isFile ? image.url.slice(BACKUP_FILE_PREFIX.length) : null;
      if (isFile) this.paths.add(path);
      this.#lines.push(JSON.stringify([this.count, path, {
        post: id, root, by: authorId, source: String(image.sourceId ?? "").slice(0, MAX_NAME), name: String(image.filename ?? "").slice(0, MAX_NAME),
        ...(image.contentType ? { type: image.contentType } : {}), size: Number(image.size) || 0, ...(isFile ? {} : { url: image.url.slice(0, MAX_ADDRESS) }),
      }]));
      if (this.#lines.length >= LINES_PER_PIECE) await this.#put();
    }
    return numbers;
  }

  async #put() {
    this.#pieces.push(new Blob([await gzipBytes(new TextEncoder().encode(this.#lines.join("\n")))]));
    this.#lines = [];
  }

  /** The lines as packs. `places` says where each file ended up: { file } or { left }. */
  async* packs(places) {
    if (this.#lines.length) await this.#put();
    const writer = new PackWriter();
    for (const piece of this.#pieces) {
      const text = new TextDecoder().decode(await gunzipCapped(new Uint8Array(await piece.arrayBuffer()), MAX_PIECE_BYTES));
      for (const line of text.split("\n")) {
        const [n, path, about] = JSON.parse(line);
        yield* await writer.addLines([lineOf(n, n, path === null ? about : { ...about, ...(places.get(path) ?? { left: "image_fetch_failed" }) })]);
      }
    }
    yield* await writer.finish();
  }
}

/**
 * Sends the backup's files that posts use, as many to a piece as fit.
 * `entries` are the backup's files, `put(seq, bytes)` answers false when the
 * forum has no more room. Answers where each one is, as packs() takes it.
 */
export async function sendPictureFiles(paths, entries, put) {
  const places = new Map();
  let waiting = [];
  let size = 0;
  let seq = 0;
  const flush = async () => {
    if (!waiting.length) return true;
    seq += 1;
    const piece = new Uint8Array(size);
    let at = 0;
    for (const { path, bytes } of waiting) {
      piece.set(bytes, at);
      places.set(path, { file: [seq, at, bytes.length] });
      at += bytes.length;
    }
    const hasRoom = await put(seq, piece);
    if (!hasRoom) for (const { path } of waiting) places.set(path, { left: "over_size_budget" });
    waiting = [];
    size = 0;
    return hasRoom;
  };
  const full = () => {
    for (const path of paths) if (!places.has(path)) places.set(path, { left: "over_size_budget" });
    return places;
  };
  for await (const { name: path, size: length, body } of entries) {
    if (!paths.has(path) || places.has(path) || waiting.some((file) => file.path === path)) continue;
    if (length > MAX_UPLOAD_PIECE_BYTES) {
      places.set(path, { left: "image_too_big" });
      continue;
    }
    if (size + length > MAX_UPLOAD_PIECE_BYTES && !(await flush())) return full();
    waiting.push({ path, bytes: await readFile(body, length) });
    size += length;
  }
  return await flush() ? places : full();
}

async function readFile(body, size) {
  const bytes = new Uint8Array(size);
  let at = 0;
  for await (const part of body) {
    const taken = part.subarray(0, size - at);
    bytes.set(taken, at);
    at += taken.length;
  }
  return bytes;
}
