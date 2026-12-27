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

// The service worker's precache list (public/sw-manifest.json). public/sw.js
// installs one cache per deploy and fills it with EVERY file listed in
// `build` before it will serve any of them, so a page never runs modules from
// two deploys. Locales are listed apart: the worker takes en.json plus the
// visitor's own languages, not all 70-odd tables. `cdn` is the pinned jsDelivr
// files the page modulepreloads (index.html), cached by their SRI hash so a
// saved thread still opens with no signal.
//
// Only file names live here (no hashes), so editing a module never touches the
// manifest; adding or removing one does. `pnpm build:client` rewrites it and
// tests/sw-manifest.test.ts fails when it's stale.
//
//   node scripts/sw-manifest.ts          write public/sw-manifest.json
//   node scripts/sw-manifest.ts --check  only report, exit 1 on drift

import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { SELF_HOSTED_VENDOR } from "../src/client/vendor-cdn.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url).href);
const PUBLIC = join(ROOT, "public");
export const MANIFEST_PATH = join(PUBLIC, "sw-manifest.json");
// Pages the worker keeps per deploy: the offline reader shell.
const PAGES = ["/offline.html"];

export interface SwManifest {
  readonly version: 1;
  readonly build: readonly string[];
  readonly locales: readonly string[];
  readonly cdn: readonly { readonly url: string; readonly integrity: string }[];
}

const urlOf = (full: string): string => "/" + relative(PUBLIC, full).split(sep).join("/");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return walk(full);
    return [full];
  });
}

// public/js/vendor holds the git-ignored test cache of CDN files too; only
// the self-hosted ones are really served from /js/vendor/.
function scriptFiles(): string[] {
  const vendorDir = join(PUBLIC, "js", "vendor");
  return walk(join(PUBLIC, "js")).filter((full) => {
    if (full.endsWith(".bin")) return false; // the archives of these files (app-pack.ts)
    if (!full.startsWith(vendorDir + sep)) return true;
    return SELF_HOSTED_VENDOR.includes(relative(vendorDir, full).split(sep).join("/"));
  });
}

// <link rel="modulepreload" href="https://cdn..." integrity="sha384-..."> rows.
export function cdnPreloads(html: string): { url: string; integrity: string }[] {
  const rows: { url: string; integrity: string }[] = [];
  for (const [tag] of html.matchAll(/<link rel="modulepreload"[^>]*>/g)) {
    const url = /href="(https:\/\/cdn\.jsdelivr\.net\/[^"]+)"/.exec(tag)?.[1];
    const integrity = /integrity="(sha(?:256|384|512)-[^"]+)"/.exec(tag)?.[1];
    if (url && integrity) rows.push({ url, integrity });
  }
  return rows;
}

export function buildManifest(): SwManifest {
  const css = readdirSync(PUBLIC).filter((name) => name.endsWith(".css")).map((name) => "/" + name);
  const build = [...scriptFiles().map(urlOf), ...css, ...PAGES].sort();
  const locales = readdirSync(join(PUBLIC, "locales")).filter((name) => name.endsWith(".json"))
    .map((name) => "/locales/" + name).sort();
  const cdn = cdnPreloads(readFileSync(join(PUBLIC, "index.html"), "utf8"));
  return { version: 1, build, locales, cdn };
}

export const manifestText = (manifest: SwManifest): string => JSON.stringify(manifest, null, 2) + "\n";

export function writeManifest(): boolean {
  const next = manifestText(buildManifest());
  let current = "";
  try { current = readFileSync(MANIFEST_PATH, "utf8"); } catch { /* first run */ }
  if (current === next) return false;
  writeFileSync(MANIFEST_PATH, next);
  return true;
}

function main(): void {
  if (process.argv.includes("--check")) {
    let current = "";
    try { current = readFileSync(MANIFEST_PATH, "utf8"); } catch { /* missing */ }
    if (current !== manifestText(buildManifest())) {
      console.error("public/sw-manifest.json is out of date; run `pnpm build:client`");
      process.exitCode = 1;
    }
    return;
  }
  console.log(writeManifest() ? "wrote public/sw-manifest.json" : "public/sw-manifest.json is up to date");
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
