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

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker, { hardMaintenanceScene, maintenanceResponse } from "../worker.ts";
import { makeEnv } from "./helpers/d1.ts";

const PAGE = readFileSync(new URL("../public/maintenance.html", import.meta.url), "utf8");
const SCRIPT = readFileSync(new URL("../public/maintenance.js", import.meta.url), "utf8");

const ASSETS = {
  async fetch(request: Request): Promise<Response> {
    const path = new URL(request.url).pathname;
    if (path === "/maintenance.html") return new Response(PAGE, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    if (path === "/locales/de.json") return new Response("{}", { headers: { "Content-Type": "application/json" } });
    return new Response("nope", { status: 404 });
  },
};

// Just enough of the Workers HTMLRewriter for one body attribute.
interface BodyHandler { element(el: { setAttribute(name: string, value: string): void }): void }
class FakeRewriter {
  #handler: BodyHandler | null = null;
  on(_selector: string, handler: BodyHandler) { this.#handler = handler; return this; }
  transform(response: Response): Response {
    const attrs: Record<string, string> = {};
    this.#handler?.element({ setAttribute(name, value) { attrs[name] = value; } });
    const body = response.text().then((html) =>
      html.replace(/<body[^>]*>/, "<body " + Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(" ") + ">"));
    return new Response(new ReadableStream({ async start(c) { c.enqueue(new TextEncoder().encode(await body)); c.close(); } }), response);
  }
}

test("MAINTENANCE_MODE picks the scene: moving, upkeep, or nothing", async () => {
  assert.equal(await hardMaintenanceScene(makeEnv({ MAINTENANCE_MODE: "moving" })), "moving");
  assert.equal(await hardMaintenanceScene(makeEnv({ MAINTENANCE_MODE: "on" })), "upkeep");
  assert.equal(await hardMaintenanceScene(makeEnv({ MAINTENANCE_MODE: "true" })), "upkeep");
  assert.equal(await hardMaintenanceScene(makeEnv({ MAINTENANCE_MODE: "off" })), null);
});

test("the page is stamped with the scene, may load locales, and stays locked down", async () => {
  const g = globalThis as { HTMLRewriter?: unknown };
  g.HTMLRewriter = FakeRewriter;
  try {
    const env = makeEnv({ ASSETS, MAINTENANCE_MODE: "moving" }) as never;
    const page = await maintenanceResponse(new Request("https://forum.test/some/post"), env, "moving");
    assert.equal(page.status, 503);
    assert.match(await page.text(), /<body data-scene="moving">/);
    const csp = page.headers.get("Content-Security-Policy") ?? "";
    assert.match(csp, /connect-src 'self'/);
    assert.match(csp, /default-src 'none'/);
    assert.doesNotMatch(csp, /unsafe-inline/);

    const locale = await maintenanceResponse(new Request("https://forum.test/locales/de.json"), env, "moving");
    assert.equal(locale.status, 200, "the visitor's language file passes through");
    const sneaky = await maintenanceResponse(new Request("https://forum.test/locales/../wrangler.json"), env, "moving");
    assert.equal(sneaky.status, 503);

    const api = await maintenanceResponse(new Request("https://forum.test/api/posts"), env, "moving");
    assert.equal(api.status, 503);
    assert.deepEqual(await api.json(), { error: "the forum is temporarily unavailable for maintenance...", code: "maintenance_mode", scene: "moving" });

    const routed = await worker.fetch(new Request("https://forum.test/"), env, { waitUntil() {}, passThroughOnException() {} } as never);
    assert.match(await routed.text(), /data-scene="moving"/, "fetch() serves the moving scene when MAINTENANCE_MODE=moving");
  } finally {
    delete g.HTMLRewriter;
  }
});

// Wempo's own page (Dec 21): one short message for every scene, no artwork.
test("the static page needs nothing the CSP forbids", () => {
  assert.doesNotMatch(PAGE, /\sstyle=|\son[a-z]+=/i, "no inline styles or handlers");
  assert.match(PAGE, /<script src="\/maintenance\.js" defer><\/script>/);
  assert.match(PAGE, /<link rel="stylesheet" href="\/maintenance\.css">/);
  assert.match(PAGE, /<main id="main"/, "where maintenance.js puts its message");
});

test("the message and a way to try again are there with and without scripts", () => {
  assert.match(PAGE, /<noscript>[^]*down for maintenance[^]*<a href="\/">[^]*<\/noscript>/);
  assert.match(SCRIPT, /getElementById\("main"\)/);
  assert.match(SCRIPT, /down for maintenance/);
  assert.match(SCRIPT, /retry\.href = "\/"/);
});
