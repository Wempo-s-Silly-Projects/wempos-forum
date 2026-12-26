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

// The forum's own copy route for blocked jsDelivr files (api/cdn-copy.ts).
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker from "../worker.ts";
import { loadSchema, makeEnv } from "./helpers/d1.ts";

const FILE = "nanoevents@10.0.0/index.js";
const BYTES = readFileSync(new URL("../public/js/vendor/nanoevents.js", import.meta.url));
const realFetch = globalThis.fetch;
const realError = console.error;
after(() => { globalThis.fetch = realFetch; console.error = realError; });

async function ask(path: string, upstream: () => Response, init?: RequestInit) {
  const asked: { url: string; headers: string[] }[] = [];
  globalThis.fetch = (async (input: Request | string, options?: RequestInit) => {
    const request = new Request(input, options);
    asked.push({ url: request.url, headers: [...request.headers.keys()] });
    return upstream();
  }) as typeof fetch;
  console.error = () => {};
  const env = makeEnv(loadSchema());
  const request = new Request("https://forum.test" + path, { headers: { Cookie: "wempo_session=secret" }, ...init });
  const response = await worker.fetch(request, env, { waitUntil: () => {}, passThroughOnException: () => {} } as never);
  return { response, asked };
}

test("a pinned library comes from the forum's own address, with nothing of the visitor passed on", async () => {
  const { response, asked } = await ask("/cdn-copy/npm/" + FILE, () => new Response(BYTES));
  assert.equal(response.status, 200);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), BYTES);
  assert.match(response.headers.get("Content-Type") ?? "", /^text\/javascript/);
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.deepEqual(asked, [{ url: "https://cdn.jsdelivr.net/npm/" + FILE, headers: [] }]);
});

test("anything not pinned is refused without asking jsDelivr", async () => {
  for (const path of ["left-pad@1.0.0/index.js", "nanoevents@10.0.1/index.js", "../gh/x/y.js", FILE + "/..", "%2e%2e/x", ""]) {
    const { response, asked } = await ask("/cdn-copy/npm/" + path, () => new Response("x"));
    assert.notEqual(response.status, 200, path);
    assert.deepEqual(asked.filter(({ url }) => url.includes("jsdelivr")), [], path);
  }
  const { response } = await ask("/cdn-copy/npm/" + FILE, () => new Response(BYTES), { method: "POST" });
  assert.equal(response.status, 405);
});

test("changed bytes and a broken jsDelivr give an error that isn't kept", async () => {
  for (const upstream of [() => new Response(BYTES + "//"), () => new Response("no", { status: 503 }), () => { throw new TypeError("down"); }]) {
    const { response } = await ask("/cdn-copy/npm/" + FILE, upstream);
    assert.equal(response.status, 502);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  }
});
