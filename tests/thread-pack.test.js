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

import assert from "node:assert/strict";
import { test } from "node:test";
import { gzipBytes } from "../public/js/import-readers/upload-format.js";
import { PACK_TEXT_BYTES, PackWriter, numberThread, openPack } from "../public/js/shared/thread-pack.js";

const NAMES = { 7: "mossy", 8: "fern_2" };
const raw = (key, parentKey, body = `post ${key}`, authorId = 7) => ({ key, parentKey, authorId, createdAt: 1_000 + Number(key), editedAt: null, body });
const threadOf = (posts, firstId, more = {}) => ({ board: "general", tags: [], names: NAMES, posts: numberThread(posts, firstId), ...more });

async function packAll(threads) {
  const writer = new PackWriter();
  const packs = [];
  for (const thread of threads) packs.push(...await writer.add(thread));
  return [...packs, ...await writer.finish()];
}

test("replies to a reply come right after it, and siblings keep their order", () => {
  const posts = numberThread([raw("1", null), raw("2", "1"), raw("3", "1"), raw("4", "2"), raw("5", "1"), raw("6", "2")], 100);
  assert.deepEqual(posts.map(({ key, id, parentId }) => [key, id, parentId]),
    [["1", 100, null], ["2", 101, 100], ["4", 102, 101], ["6", 103, 101], ["3", 104, 100], ["5", 105, 100]]);
});

test("a reply under nothing is refused, never dropped", () => {
  assert.throws(() => numberThread([raw("1", null), raw("2", "9")], 1), /hangs under nothing/);
});

test("very deep threads are numbered too", () => {
  const posts = Array.from({ length: 50_000 }, (_, n) => raw(String(n), n ? String(n - 1) : null, "x"));
  assert.equal(numberThread(posts, 1).at(-1).parentId, 49_999);
});

test("every post comes back as it went in, whichever id asks", async () => {
  const bodies = ["", "line\none", "emoji 🦊 and שלום", "\ufeffstarts with a BOM", "\u2028\"quotes\"\\", "{\"v\":1}\n"];
  const written = bodies.map((body, n) => ({ ...raw(String(n), n ? "0" : null, body, n % 2 ? 8 : 7), pictures: n === 2 ? [41, 42] : [] }));
  const thread = threadOf(written, 10, { tags: [3, 4], locked: true });
  const [pack] = await packAll([thread, threadOf([raw("9", null, "another")], 16)]);
  assert.deepEqual([pack.first, pack.last], [10, 16]);
  const opened = await openPack(pack.bytes);
  for (const id of [10, 13, 15]) {
    const part = opened.part(id);
    assert.deepEqual(part.posts.map(({ body }) => body), bodies);
    assert.deepEqual(part.posts.map(({ pictures }) => pictures.length), [0, 0, 2, 0, 0, 0]);
    assert.deepEqual([part.root, part.last, part.count, part.tags, part.locked, part.names], [10, 15, 6, [3, 4], true, NAMES]);
  }
  assert.equal(opened.part(16).posts[0].body, "another");
  assert.equal(opened.part(17), null);
});

test("a long thread is cut into parts that each know the whole", async () => {
  const thread = threadOf(Array.from({ length: 3_000 }, (_, n) => raw(String(n), n ? "0" : null, "word ".repeat(80))), 1);
  const packs = await packAll([thread]);
  assert.ok(packs.length > 5);
  const seen = [];
  for (const pack of packs) {
    const opened = await openPack(pack.bytes);
    for (const [first] of opened.parts) {
      const part = opened.part(first);
      assert.deepEqual([part.root, part.last, part.count], [1, 3_000, 3_000]);
      seen.push(...part.posts.map(({ id }) => id));
    }
  }
  assert.deepEqual(seen, Array.from({ length: 3_000 }, (_, n) => n + 1));
});

test("one huge post still fits in a pack", async () => {
  const [pack] = await packAll([threadOf([raw("1", null, "é".repeat(PACK_TEXT_BYTES * 2))], 5)]);
  assert.equal((await openPack(pack.bytes)).part(5).posts[0].body.length, PACK_TEXT_BYTES * 2);
});

test("a damaged or lying pack is refused", async () => {
  const encode = (parts, lines) => {
    const bytes = lines.map((line) => new TextEncoder().encode(JSON.stringify(line) + "\n"));
    const header = JSON.stringify({ v: 1, parts: parts.map(([first, last], n) => [first, last, bytes[n].length]) }) + "\n";
    return gzipBytes(Buffer.concat([Buffer.from(header), ...bytes]));
  };
  const line = (post, more = {}) => ({ root: 5, last: 5, count: 1, board: "general", names: NAMES, posts: [post], ...more });
  const good = await openPack(await encode([[5, 5]], [line([5, 0, 7, 1, 0, "hi"])]));
  assert.equal(good.part(5).posts[0].body, "hi");
  for (const bad of [line([1, 0, 7, 1, 0, "not its id"]), line([5, 4, 7, 1, 0, "a parent elsewhere"]), line([5, 0, 7, 1, 0, 12]), line([5, 0, "x", 1, 0, "hi"])]) {
    const opened = await openPack(await encode([[5, 5]], [bad]));
    assert.throws(() => opened.part(5), /damaged/);
  }
  await assert.rejects(openPack(new Uint8Array([1, 2, 3])), /damaged/);
  await assert.rejects(openPack(await gzipBytes(new TextEncoder().encode('{"v":2,"parts":[]}\n'))), /version 2/);
});
