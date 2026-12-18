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
import { readFileSync, readdirSync } from "node:fs";
import worker, { hardMaintenanceScene, maintenanceResponse } from "../worker.ts";
import { makeEnv } from "./helpers/d1.ts";
import { makeFakeDocument, asFake } from "./helpers/fake-dom.ts";
// @ts-expect-error -- plain browser module, no types
import { pickLocale, render } from "../public/maintenance.js";

const PAGE = readFileSync(new URL("../public/maintenance.html", import.meta.url), "utf8");
const KEYS = ["maintenance.movingTitle", "maintenance.movingBody", "maintenance.checkBack", "maintenance.upkeepTitle", "maintenance.upkeepBody"];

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
  assert.equal(await hardMaintenanceScene(makeEnv({ MAINTENANCE_MODE: "moving" }) as never), "moving");
  assert.equal(await hardMaintenanceScene(makeEnv({ MAINTENANCE_MODE: "on" }) as never), "upkeep");
  assert.equal(await hardMaintenanceScene(makeEnv({ MAINTENANCE_MODE: "true" }) as never), "upkeep");
  assert.equal(await hardMaintenanceScene(makeEnv({ MAINTENANCE_MODE: "off" }) as never), null);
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

test("the static page needs nothing the CSP forbids", () => {
  assert.doesNotMatch(PAGE, /\sstyle=|\son[a-z]+=/i, "no inline styles or handlers");
  assert.match(PAGE, /<script type="module" src="\/maintenance\.js"><\/script>/);
  assert.equal(PAGE.match(/href="#blaxel"/g)?.length, 2, "both scenes draw the same Blaxel");
  assert.match(PAGE, /<body data-scene="upkeep">/, "upkeep is the default without a rewriter");
});

test("every locale carries the maintenance copy and English matches the page's built-in text", async () => {
  const dir = new URL("../public/locales/", import.meta.url);
  const files = readdirSync(dir).filter((name) => name.endsWith(".json"));
  assert.equal(files.length, 74);
  for (const file of files) {
    const strings = JSON.parse(readFileSync(new URL(file, dir), "utf8")) as Record<string, string>;
    for (const key of KEYS) assert.ok(strings[key]?.trim(), `${file} ${key}`);
  }
  const en = JSON.parse(readFileSync(new URL("en.json", dir), "utf8")) as Record<string, string>;
  const g = globalThis as { document?: unknown };
  g.document = makeFakeDocument();
  try {
    const copy = asFake((g.document as { createElement(tag: string): unknown }).createElement("div"));
    render(copy, "moving", {});
    const named = (key: string) => en[key]?.replaceAll("{siteName}", "Wempo's Forum");
    assert.equal(copy.children[0]?.textContent, "Wempo's Forum is moving your data to a fresh new home:3");
    assert.equal(copy.children[1]?.textContent, named("maintenance.movingBody"));
    render(copy, "upkeep", { "maintenance.upkeepTitle": "wartung" });
    assert.equal(copy.children[0]?.textContent, "wartung");
    assert.equal(copy.children[1]?.textContent, named("maintenance.upkeepBody"), "missing keys fall back to English");
  } finally {
    delete g.document;
  }
});

test("the visitor's language is matched like the forum does", () => {
  assert.equal(pickLocale(["de-AT", "en"]), "de");
  assert.equal(pickLocale(["zh-TW"]), "zh-Hant");
  assert.equal(pickLocale(["zh-CN"]), "zh-Hans");
  assert.equal(pickLocale(["sr-Latn-RS"]), "sr-Latn");
  assert.equal(pickLocale(["xx", "fr-CA"]), "fr");
  assert.equal(pickLocale(["xx"]), "en");
});
