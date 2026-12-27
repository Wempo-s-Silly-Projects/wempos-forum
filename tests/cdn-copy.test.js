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

// The forum's own copies of its jsDelivr libraries (api/cdn-copy.js).
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { handleCdnCopy } from "../api/cdn-copy.js";
import { vendorPins } from "../public/js/core/vendor.js";
import worker from "../worker.js";
import { testEnv } from "./helpers/d1.js";

const FILE = "small@1.0.0/index.js";
const BYTES = "export default 1;\n";
const URL_THERE = `https://cdn.jsdelivr.net/npm/${FILE}`;
const integrity = "sha384-" + createHash("sha384").update(BYTES).digest("base64");
const PAGE = `<script type="importmap">${JSON.stringify({ imports: { "/js/vendor/small.js": URL_THERE }, integrity: { [URL_THERE]: integrity } })}</script>`;
const env = { ASSETS: { fetch: async () => new Response(PAGE) } };

async function ask(context, path, upstream, init) {
  const asked = [];
  context.mock.method(globalThis, "fetch", async (input, options) => {
    const request = new Request(input, options);
    asked.push([request.url, [...request.headers.keys()]]);
    return upstream();
  });
  context.mock.method(console, "error", () => {});
  const request = new Request(`https://forum.test/cdn-copy/npm/${path}`, { headers: { Cookie: "wempo_session=secret" }, ...init });
  return { reply: await handleCdnCopy(request, env, new URL(request.url)), asked };
}

test("a listed library comes from here, and nothing about the visitor goes out", async (context) => {
  const { reply, asked } = await ask(context, FILE, () => new Response(BYTES));
  assert.equal(reply.status, 200);
  assert.equal(await reply.text(), BYTES);
  assert.match(reply.headers.get("Content-Type"), /^text\/javascript/);
  assert.match(reply.headers.get("Cache-Control"), /immutable/);
  assert.deepEqual(asked, [[URL_THERE, []]]);
});

test("anything else is refused without asking jsDelivr", async (context) => {
  for (const path of ["left-pad@1.0.0/index.js", "small@1.0.1/index.js", "", "%2e%2e%2fx", `${FILE}%3Fx`]) {
    const { reply, asked } = await ask(context, path, () => new Response(BYTES));
    assert.equal(reply.status, 404, path);
    assert.deepEqual(asked, [], path);
  }
  assert.equal((await ask(context, "%2e%2e/x", () => new Response(BYTES))).reply, null, "that's another address altogether");
  assert.equal((await ask(context, FILE, () => new Response(BYTES), { method: "POST" })).reply.status, 405);
});

test("changed bytes, or no jsDelivr: an error that isn't kept", async (context) => {
  for (const upstream of [() => new Response(`${BYTES}//`), () => new Response("no", { status: 503 }), () => { throw new TypeError("down"); }]) {
    const { reply } = await ask(context, FILE, upstream);
    assert.equal(reply.status, 502);
    assert.equal(reply.headers.get("Cache-Control"), "no-store");
  }
});

test("the page's list covers scripts and stylesheets, and the Worker has the route", async () => {
  const pins = [...vendorPins(readFileSync(new URL("../public/index.html", import.meta.url), "utf8")).values()];
  assert.ok(pins.length > 40);
  assert.ok(pins.some(({ url }) => url.endsWith(".css")));
  for (const pin of pins) assert.match(pin.integrity, /^sha384-/, pin.url);
  const testing = testEnv();
  const reply = await worker.fetch(new Request("https://forum.test/cdn-copy/npm/nope@1.0.0/x.js"), { ...testing, ...env }, {});
  assert.equal(reply.status, 404);
});
