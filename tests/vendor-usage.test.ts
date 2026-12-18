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

// No dead vendors (owner ask, 2026-12-15): every library pinned in
// public/js/vendor-cdn.js (VENDOR_PINS) and every self-hosted file in
// public/js/vendor/ (SELF_HOSTED_VENDOR) has to be used by the forum. A file
// counts as used when the forum's own code names it ("vendor/<path>", or a
// template like `./vendor/bad-words-next/${id}.mjs` that matches it), or when
// a used vendor file imports it ("./helpers.js") or its stylesheet points at
// it (KaTeX's fonts). The import map in index.html doesn't count: it lists
// every pin by construction. When you remove a feature, remove its rows too,
// then run `pnpm vendor:importmap`.

import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { posix } from "node:path";
import { SELF_HOSTED_VENDOR, VENDOR_PINS } from "#client/vendor-cdn.js";

const ROOT = new URL("../", import.meta.url);
const VENDOR_DIR = new URL("public/js/vendor/", ROOT);
const SOURCE_FILE = /\.(?:m?js|ts|html|css)$/;

// The forum's own runtime code: the browser side (minus the vendor folder
// and the pin table itself) and the Worker.
function walk(url: URL, out: URL[] = []): URL[] {
  for (const name of readdirSync(url)) {
    const child = new URL(name, url);
    if (statSync(child).isDirectory()) {
      if (child.href === VENDOR_DIR.href.slice(0, -1)) continue;
      walk(new URL(name + "/", url), out);
    } else if (SOURCE_FILE.test(name) && !child.href.endsWith("/public/js/vendor-cdn.js")) {
      out.push(child);
    }
  }
  return out;
}

// Comments and the generated import map would make every pin look used.
// Runs until nothing changes, so a removal can't splice a new comment together.
const stripNoise = (text: string): string => {
  let out = text;
  let before;
  do {
    before = out;
    out = stripNoiseOnce(out);
  } while (out !== before);
  return out;
};
const stripNoiseOnce = (text: string) => text
  .replace(/<script type="importmap">[\s\S]*?<\/script>/g, "")
  .replace(/<!--[\s\S]*?-->/g, "")
  .replace(/^\s*\/\*[\s\S]*?\*\//gm, "")
  .replace(/^\s*\/\/.*$/gm, "");

const sources = [...walk(new URL("public/", ROOT)), ...walk(new URL("api/", ROOT)), new URL("worker.ts", ROOT), new URL("constants.ts", ROOT)]
  .map((url) => stripNoise(readFileSync(url, "utf8")));
const forumCode = sources.join("\n");

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// `vendor/x/${id}.mjs` → /^x\/[^/]+\.mjs$/
const templates = [...forumCode.matchAll(/vendor\/([^`"'\s]*\$\{[^}]*\}[^`"'\s]*)/g)]
  .map(([, pattern]) => new RegExp("^" + (pattern ?? "").split(/\$\{[^}]*\}/).map(escape).join("[^/]+") + "$"));

const ALL_VENDOR = [...VENDOR_PINS.map(([path]) => path), ...SELF_HOSTED_VENDOR];

const namedByForum = (path: string) => forumCode.includes("vendor/" + path) || templates.some((pattern) => pattern.test(path));

// A bare specifier a pin row maps (fifth column), to that row's path.
const BARE = new Map<string, string>(VENDOR_PINS.flatMap(([path, , , , bare]) => (bare ? [[bare, path] as const] : [])));

// Relative imports and url()s inside a vendor file, resolved against it, plus
// the pinned files its bare-specifier imports map to.
function vendorReferences(path: string): string[] {
  const file = new URL(path, VENDOR_DIR);
  if (!/\.(?:m?js|css)$/.test(path) || !existsSync(file)) return [];
  const text = readFileSync(file, "utf8");
  const specs = [
    ...[...text.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["'](\.{1,2}\/[^"']+)["']/g)].map((match) => match[1] ?? ""),
    ...[...text.matchAll(/url\(\s*["']?([^"')]+?)["']?\s*\)/g)].map((match) => match[1] ?? ""),
  ];
  const bare = [...text.matchAll(/(?:\bfrom|\bimport)\s*\(?\s*["']([^"'.][^"']*)["']/g)]
    .flatMap((match) => { const hit = BARE.get(match[1] ?? ""); return hit ? [hit] : []; });
  return specs
    .filter((spec) => !/^(?:[a-z]+:|\/|#)/i.test(spec))
    .map((spec) => posix.normalize(posix.join(posix.dirname(path), spec.replace(/[?#].*$/, ""))))
    .concat(bare);
}

function usedVendor() {
  const used = new Set(ALL_VENDOR.filter(namedByForum));
  const queue = [...used];
  while (queue.length) {
    for (const target of vendorReferences(queue.pop() ?? "")) {
      if (ALL_VENDOR.includes(target) && !used.has(target)) {
        used.add(target);
        queue.push(target);
      }
    }
  }
  return used;
}

test("the vendor cache is there to follow imports through (pnpm test fetches it first)", () => {
  for (const path of ALL_VENDOR.filter((path) => /\.(?:m?js|css)$/.test(path))) {
    assert.ok(existsSync(new URL(path, VENDOR_DIR)), path + " is in public/js/vendor/ (run pnpm vendor:fetch)");
  }
});

test("every pinned and self-hosted vendor file is used by the forum", () => {
  const used = usedVendor();
  const unused = ALL_VENDOR.filter((path) => !used.has(path));
  assert.deepEqual(unused, [], "unused vendor files: drop their rows from public/js/vendor-cdn.js (or the self-hosted file), then run pnpm vendor:importmap");
});

test("the usage check itself sees a dead entry, a template import and a nested import", () => {
  assert.equal(namedByForum("definitely-not-used.js"), false);
  // The one template import (strong-language.js, bad-words-next) went with
  // the Hide strong language setting; any future one must still name a pin.
  for (const pattern of templates) assert.ok(VENDOR_PINS.some(([path]) => pattern.test(path)), String(pattern));
  assert.ok(vendorReferences("altcha-lib/v1/index.js").includes("altcha-lib/v1/helpers.js") || !VENDOR_PINS.some(([path]) => (path as string) === "altcha-lib/v1/index.js"));
  assert.ok(vendorReferences("katex/katex.min.css").includes("katex/fonts/KaTeX_Main-Regular.woff2"));
  assert.ok(vendorReferences("node-vibrant/configs/browser.js").includes("vibrant/image-browser/index.js"), "bare specifiers are followed");
});
