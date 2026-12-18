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

// Writes index.html's modulepreload hints from the real import graph:
// every module the page's <script type="module"> entries import statically,
// plus the home (routes/feed.js), post (routes/post.js) and profile route modules and
// everything they import. With the whole list hinted, the browser fetches the
// boot graph in one wave instead of discovering it one import level at a
// time (site health 2026-12-16: four waves, ~3.5 s on a throttled phone).
//
//   pnpm modulepreload           rewrite the hints in public/index.html
//   pnpm modulepreload --check   exit 1 when the hints are out of date
//
// tests/load-path.test.ts runs the check, so a new import can't drift.
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PUBLIC_DIR, buildGraph, moduleEntries } from "./import-graph.ts";
import { vendorImportMap } from "../src/client/vendor-cdn.ts";

type VendorImportMap = ReturnType<typeof vendorImportMap>;

export const HOT_ROUTE_MODULES = Object.freeze(["/js/routes/feed.js", "/js/routes/post.js", "/js/routes/profile.js"]);
const INDEX = join(PUBLIC_DIR, "index.html");
const START = "<!-- modulepreload:start -->";
const END = "<!-- modulepreload:end -->";
const BLOCK = /( *)<!-- modulepreload:start -->[\s\S]*?<!-- modulepreload:end -->/;

// Lazy-only modules (tests/lazy-load-graph.test.ts LAZY_ONLY, same list):
// never on a page's first wave. A hinted module counts as loaded, imports and
// all, so a hot route that statically imports one (routes/feed.js imports
// routes/twofa.js, routes/profile.js imports profile-editor.js) is not hinted
// itself (the router fetches it one hop later); everything else it imports is.
const LAZY_ONLY = Object.freeze([
  /^\/js\/desk\//,
  /^\/js\/fun\//,
  /^\/js\/embeds\/(?:model|waveform|media|youtube|embeds)\.js$/,
  /^\/js\/mention-picker\.js$/,
  /^\/js\/vendor\/fuzzysort\.min\.js$/,
  /^\/js\/profile-editor\.js$/,
  /^\/js\/routes\/(?:admin|twofa|appeals|reports|full-search)\.js$/,
  /^\/js\/chat-widget\.js$/,
]);
const lazyOnly = (path: string): boolean => LAZY_ONLY.some((re) => re.test(path));
const reachesLazyOnly = (path: string): boolean => buildGraph([path]).modules.some((module) => lazyOnly(module.path));

// Site paths to hint, shallowest first (what the boot needs soonest).
export function preloadPaths(html: string = readFileSync(INDEX, "utf8")): string[] {
  const entries = moduleEntries(html);
  const skip = new Set(HOT_ROUTE_MODULES.filter(reachesLazyOnly));
  return buildGraph([...entries, ...HOT_ROUTE_MODULES]).modules
    .map((module) => module.path)
    .filter((path) => !entries.includes(path) && !skip.has(path) && !lazyOnly(path));
}

const attr = (value: string): string => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

// A pinned vendor module is hinted at its jsDelivr URL with its SRI hash,
// the same request the import map makes.
export function preloadTag(path: string, map: VendorImportMap = vendorImportMap()): string {
  const url = map.imports[path];
  if (!url) return `<link rel="modulepreload" href="${attr(path)}">`;
  return `<link rel="modulepreload" href="${attr(url)}" integrity="${attr(map.integrity[url] ?? "")}" crossorigin="anonymous">`;
}

export function renderBlock(html: string, indent = "    "): string {
  return [START, ...preloadPaths(html).map((path) => preloadTag(path)), END].join("\n" + indent);
}

export function updatedHtml(html: string): string {
  const match = html.match(BLOCK);
  if (!match) throw new Error(`index.html has no ${START} … ${END} block`);
  const indent = match[1] ?? "";
  return html.replace(BLOCK, () => indent + renderBlock(html, indent));
}

const isCli = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  const html = readFileSync(INDEX, "utf8");
  const next = updatedHtml(html);
  if (process.argv.includes("--check")) {
    if (next !== html) {
      console.error("index.html modulepreload hints are out of date: run pnpm modulepreload");
      process.exit(1);
    }
  } else if (next !== html) {
    writeFileSync(INDEX, next);
    console.log(`index.html: ${preloadPaths(next).length} modulepreload hints written`);
  }
}
