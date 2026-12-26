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

// The in-memory Cache API the self-hosted forum installs (deploy/host/cache.ts).
import { test } from "node:test";
import assert from "node:assert/strict";
import { installCaches, MemoryCache } from "../deploy/host/cache.ts";
import { cachedImageResponse } from "../api/core/images.ts";

const URL_A = "http://forum.test/a";
const reply = (body: string, control = "public, max-age=60", extra: Record<string, string> = {}): Response =>
  new Response(body, { headers: { "Cache-Control": control, ...extra } });

test("put, match and delete by URL, keeping headers", async () => {
  const cache = new MemoryCache();
  await cache.put(new Request(URL_A), reply("hello", "public, max-age=60", { "Content-Type": "text/x-test" }));
  for (let round = 0; round < 2; round += 1) {
    const hit = await cache.match(URL_A);
    assert.equal(hit?.headers.get("Content-Type"), "text/x-test");
    assert.equal(await hit?.text(), "hello");
  }
  assert.equal(await cache.match(new Request(URL_A, { method: "HEAD" })), undefined);
  assert.equal(await cache.delete(URL_A), true);
  assert.equal(await cache.delete(URL_A), false);
  assert.equal(await cache.match(URL_A), undefined);
});

test("max-age and s-maxage decide how long an entry lives", async () => {
  let now = 0;
  const cache = new MemoryCache({ now: () => now });
  await cache.put(URL_A, reply("a", "public, max-age=10"));
  await cache.put(URL_A + "s", reply("s", "public, max-age=10, s-maxage=100"));
  now = 9_999;
  assert.ok(await cache.match(URL_A));
  now = 10_000;
  assert.equal(await cache.match(URL_A), undefined);
  assert.ok(await cache.match(URL_A + "s"));
  now = 100_000;
  assert.equal(await cache.match(URL_A + "s"), undefined);
});

test("no-store, private, cookies and lifetime-less responses are not kept", async () => {
  const cache = new MemoryCache();
  for (const response of [
    reply("x", "no-store"), reply("x", "private, max-age=60"), reply("x", "public, max-age=0"),
    reply("x", "public, max-age=60", { "Set-Cookie": "a=1" }), new Response("x"),
  ]) {
    await cache.put(URL_A, response);
    assert.equal(await cache.match(URL_A), undefined);
  }
  await assert.rejects(cache.put(new Request(URL_A, { method: "POST" }), reply("x")), TypeError);
});

test("the size bounds drop the least recently used entry", async () => {
  const cache = new MemoryCache({ maxBytes: 10, maxEntryBytes: 6 });
  await cache.put("http://forum.test/1", reply("aaaa"));
  await cache.put("http://forum.test/2", reply("bbbb"));
  await cache.match("http://forum.test/1");
  await cache.put("http://forum.test/3", reply("cccc"));
  assert.ok(await cache.match("http://forum.test/1"));
  assert.equal(await cache.match("http://forum.test/2"), undefined);
  await cache.put("http://forum.test/big", reply("1234567"));
  assert.equal(await cache.match("http://forum.test/big"), undefined);
  const counted = new MemoryCache({ maxEntries: 1 });
  await counted.put("http://forum.test/1", reply("a"));
  await counted.put("http://forum.test/2", reply("b"));
  assert.equal(await counted.match("http://forum.test/1"), undefined);
});

test("the forum's image cache uses the installed caches.default", async () => {
  installCaches();
  let builds = 0;
  const serve = () => cachedImageResponse(new Request(URL_A), "/__edge-cache/x", async () => {
    builds += 1;
    return reply("bytes", "public, max-age=31536000, immutable");
  });
  assert.equal(await (await serve())?.text(), "bytes");
  assert.equal(await (await serve())?.text(), "bytes");
  assert.equal(builds, 1);
});
