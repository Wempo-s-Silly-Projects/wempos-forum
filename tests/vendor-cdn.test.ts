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

// Vendor libraries on jsDelivr (owner decision 2026-12-13): every file is
// pinned to an exact version with a sha384 SRI hash, the import map in
// index.html is exactly the one vendor-cdn.js builds, the CSP admits that
// map by its hash and the CDN only by its /npm/ path, and every client
// reference to /js/vendor/ is either pinned or one of the self-hosted files.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as constants from "../constants.ts";
import { forumDocumentSecurityHeaders } from "../api/core/http.ts";
import {
  SELF_HOSTED_VENDOR, VENDOR_CDN_BASE, VENDOR_PINS, pinVendorElement, vendorImportMap, vendorPin, vendorUrl,
} from "#client/vendor-cdn.js";
import { api } from "#client/api.js";
import { IMPORT_MAP_PATTERN, importMapHash, importMapText } from "../scripts/vendor-importmap.ts";
import { parseSpec } from "../scripts/vendor-fetch.ts";
import { setGlobal } from "./helpers/globals.ts";

const ROOT = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");
const sri = (bytes: string | Uint8Array) => "sha384-" + createHash("sha384").update(bytes).digest("base64");

test("every pin names an exact package version, a file and a sha384 hash", () => {
  assert.ok(VENDOR_PINS.length > 0);
  const paths = new Set();
  for (const [path, spec, integrity] of VENDOR_PINS) {
    assert.ok(!paths.has(path), path + " is pinned once");
    paths.add(path);
    const { name, version, file } = parseSpec(spec);
    assert.match(version, /^\d+\.\d+\.\d+$/, spec + " is an exact release, never a range or tag");
    assert.ok(name && file, spec);
    assert.match(integrity, /^sha384-[A-Za-z0-9+/]{64}$/, path);
    assert.ok(!SELF_HOSTED_VENDOR.includes(path), path + " is not also self-hosted");
  }
});

test("the local cache (scripts/vendor-fetch.ts) holds exactly the pinned bytes", () => {
  for (const [path, , integrity] of VENDOR_PINS) {
    const file = new URL("public/js/vendor/" + path, ROOT);
    assert.ok(existsSync(file), path + " is fetched (pnpm test runs vendor-fetch first)");
    assert.equal(sri(readFileSync(file)), integrity, path);
  }
});

test("the self-hosted vendor files are committed, shipped and kept out of the ignore rules", () => {
  assert.deepEqual([...SELF_HOSTED_VENDOR].sort(), ["core-js.js", "plyr.svg", "prism.js"]);
  const gitignore = read(".gitignore");
  const assetsignore = read("public/.assetsignore");
  assert.match(gitignore, /^\/public\/js\/vendor\/\*$/m);
  assert.match(assetsignore, /^js\/vendor\/\*$/m);
  for (const file of SELF_HOSTED_VENDOR) {
    assert.ok(existsSync(new URL("public/js/vendor/" + file, ROOT)), file);
    assert.ok(gitignore.includes("!/public/js/vendor/" + file), file + " stays committed");
    assert.ok(assetsignore.includes("!js/vendor/" + file), file + " still deploys");
    assert.equal(vendorPin("/js/vendor/" + file), null);
  }
});

test("index.html carries exactly the generated import map, ahead of every module script", () => {
  const html = read("public/index.html");
  const match = IMPORT_MAP_PATTERN.exec(html);
  assert.ok(match, "an inline import map");
  assert.equal(match[2], importMapText(), "run pnpm vendor:importmap after changing a pin");
  assert.deepEqual(JSON.parse(match[2]), vendorImportMap());
  const firstModule = html.search(/<script type="module"|<link rel="modulepreload"/);
  assert.ok(match.index < firstModule);
  assert.equal((html.match(/<script type="importmap">/g) ?? []).length, 1);
});

test("the import map remaps each pinned module and lists its integrity", () => {
  const { imports, integrity } = vendorImportMap();
  const modules = VENDOR_PINS.filter(([path]) => /\.m?js$/.test(path));
  const bare = modules.filter((row) => row[4]);
  assert.equal(Object.keys(imports).length, modules.length + bare.length);
  for (const [path, spec, hash] of modules) {
    assert.equal(imports["/js/vendor/" + path], VENDOR_CDN_BASE + spec);
    assert.equal(integrity[VENDOR_CDN_BASE + spec], hash);
  }
  for (const [, spec, , , specifier] of bare) assert.equal(imports[specifier ?? ""], VENDOR_CDN_BASE + spec);
});

test("a bare-specifier row maps its own package name to that package's file, once", () => {
  const seen = new Set();
  for (const [path, spec, , , specifier, ...extra] of VENDOR_PINS) {
    assert.equal(extra.length, 0, path + " has at most five columns");
    if (specifier === undefined) continue;
    assert.ok(/\.m?js$/.test(path), path + " is a module");
    assert.equal(specifier, parseSpec(spec).name, path + " maps its own package");
    assert.ok(!seen.has(specifier), specifier + " is mapped once");
    seen.add(specifier);
  }
});

// Every import a bare-specifier package graph makes resolves, through the map,
// to a pinned file with an integrity entry: nothing loads unchecked.
test("the import graph of every bare-mapped package is fully pinned", () => {
  const { imports, integrity } = vendorImportMap();
  const bySpec = new Map(VENDOR_PINS.map(([path, spec]) => [VENDOR_CDN_BASE + spec, path]));
  const scoped = new Set(VENDOR_PINS.filter((row) => row[4]).map(([, spec]) => parseSpec(spec).name));
  const roots = VENDOR_PINS.filter(([, spec]) => scoped.has(parseSpec(spec).name)).map(([, spec]) => VENDOR_CDN_BASE + spec);
  const node = VENDOR_PINS.find(([, spec]) => spec.startsWith("node-vibrant@"));
  assert.ok(node, "node-vibrant is pinned");
  roots.push(VENDOR_CDN_BASE + node[1]);
  const queue = [...roots];
  const visited = new Set();
  while (queue.length) {
    const url = queue.shift() ?? assert.fail("empty queue");
    if (visited.has(url)) continue;
    visited.add(url);
    assert.ok(integrity[url], url + " has an integrity entry");
    const source = readFileSync(new URL("public/js/vendor/" + (bySpec.get(url) ?? assert.fail("unpinned " + url)), ROOT), "utf8");
    for (const [, a, b] of source.matchAll(/(?:import|export)\s*(?:[^'"]*?from\s*)?["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g)) {
      const specifier = a ?? b ?? assert.fail("no specifier");
      const target = specifier.startsWith(".") ? new URL(specifier, url).href : imports[specifier];
      assert.ok(target && bySpec.has(target), `${url} imports ${specifier}, which is pinned`);
      queue.push(target);
    }
  }
  assert.equal(visited.size, VENDOR_PINS.filter(([, spec]) => /^(?:node-vibrant|@vibrant\/)/.test(spec)).length);
});

test("CSP: script-src admits the import map by its exact hash and jsDelivr only by its /npm/ path", () => {
  assert.equal(constants.VENDOR_IMPORT_MAP_HASH, importMapHash(importMapText()));
  assert.equal(constants.VENDOR_CDN_SOURCE, VENDOR_CDN_BASE);
  const csp = forumDocumentSecurityHeaders(new Headers()).get("Content-Security-Policy") ?? assert.fail("no CSP");
  const directive = (name: string) => (csp.match(new RegExp(`(?:^|; )${name} ([^;]+)`)) ?? [])[1]?.split(/\s+/) ?? [];
  assert.deepEqual(directive("script-src"), ["'self'", `'${constants.VENDOR_IMPORT_MAP_HASH}'`, VENDOR_CDN_BASE]);
  assert.ok(directive("style-src").includes(VENDOR_CDN_BASE));
  assert.deepEqual(directive("font-src"), ["'self'", VENDOR_CDN_BASE]);
  assert.ok(directive("connect-src").includes(VENDOR_CDN_BASE));
  assert.doesNotMatch(csp, /unsafe-inline|unsafe-eval|https:\/\/cdn\.jsdelivr\.net[;\s]|\*/);
});

test("the modulepreload hint for a vendor module is the pinned URL with its SRI hash", () => {
  const html = read("public/index.html");
  const pin = vendorPin("/js/vendor/minidenticons.js") ?? assert.fail("minidenticons is not pinned");
  assert.ok(html.includes(`<link rel="modulepreload" href="${pin.url}" integrity="${pin.integrity}" crossorigin="anonymous">`));
  assert.doesNotMatch(html, /href="\/js\/vendor\//);
});

const clientFiles = (dir = new URL("public/js/", ROOT).pathname) => readdirSync(dir, { recursive: true, encoding: "utf8" })
  .filter((name) => /\.m?js$/.test(name) && !name.startsWith("vendor/") && !name.startsWith("vendor\\"))
  .map((name) => join(dir, name));

test("client code names jsDelivr only through vendor-cdn.js, and every /js/vendor/ file it names is pinned or self-hosted", () => {
  const named = new Set<string>();
  for (const file of clientFiles()) {
    const source = readFileSync(file, "utf8");
    if (file.endsWith("vendor-cdn.js")) continue;
    assert.ok(!source.includes("cdn.jsdelivr.net"), file);
    for (const [, path = ""] of source.matchAll(/["'`](?:\.\/|\.\.\/|\/js\/)vendor\/([\w@./-]+\.(?:m?js|css|svg|json))["'`]/g)) named.add(path);
  }
  assert.ok(named.size > 40, "the scan finds the vendor references");
  for (const path of named) {
    assert.ok(vendorPin("/js/vendor/" + path) || SELF_HOSTED_VENDOR.includes(path), path + " is pinned or self-hosted");
  }
});

test("pinVendorElement: pinned files get the CDN URL, SRI and an anonymous CORS fetch; self-hosted ones stay put", () => {
  const element = () => {
    const attributes = new Map<string, string>();
    return { attributes, setAttribute: (name: string, value: string) => attributes.set(name, value) };
  };
  const fakeElement = () => element() as ReturnType<typeof element> & Parameters<typeof pinVendorElement>[0];
  const script = pinVendorElement(fakeElement(), "src", "/js/vendor/nprogress.js");
  assert.equal(script.attributes.get("src"), vendorUrl("/js/vendor/nprogress.js"));
  assert.match(script.attributes.get("src") ?? "", /^https:\/\/cdn\.jsdelivr\.net\/npm\/nprogress@0\.2\.0\//);
  assert.equal(script.attributes.get("integrity"), vendorPin("./vendor/nprogress.js")?.integrity);
  assert.equal(script.attributes.get("crossorigin"), "anonymous");
  const prism = pinVendorElement(fakeElement(), "src", "/js/vendor/prism.js");
  assert.deepEqual([...prism.attributes], [["src", "/js/vendor/prism.js"]]);
});

test("api() fetches a pinned vendor file from its pinned copy with SRI and no credentials; forum calls are unchanged", async () => {
  const calls: [unknown, RequestInit | undefined][] = [];
  const original = globalThis.fetch;
  setGlobal("fetch", async (url: unknown, options?: RequestInit) => {
    calls.push([url, options]);
    return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
  });
  try {
    await api("/js/vendor/franc-min/data.js");
    await api("/api/ping");
  } finally {
    setGlobal("fetch", original);
  }
  const pin = vendorPin("/js/vendor/franc-min/data.js") ?? assert.fail("franc-min is not pinned");
  assert.equal(calls[0]?.[0], pin.url);
  assert.equal(calls[0]?.[1]?.integrity, pin.integrity);
  assert.equal((calls[0]?.[1] as Record<string, unknown> | undefined)?.credentials, "omit");
  assert.equal(calls[1]?.[0], "/api/ping");
  assert.equal((calls[1]?.[1] as Record<string, unknown> | undefined)?.credentials, "same-origin");
  assert.equal("integrity" in (calls[1]?.[1] ?? assert.fail("no second call")), false);
});

test("the three formerly unpinned CDN loads are pinned now", () => {
  assert.equal(vendorUrl("/js/vendor/zzfx.js"), "https://cdn.jsdelivr.net/npm/zzfx@1.4.0/ZzFX.js");
  assert.equal(vendorUrl("/js/vendor/web-vitals.iife.js"), "https://cdn.jsdelivr.net/npm/web-vitals@6.2.3/dist/web-vitals.iife.js");
  assert.equal(vendorUrl("/js/vendor/wavesurfer.esm.js"), "https://cdn.jsdelivr.net/npm/wavesurfer.js@8.1.2/dist/wavesurfer.esm.js");
});
