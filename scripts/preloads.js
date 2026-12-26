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

// Writes the modulepreload list in public/index.html: every script the first
// page needs, so the browser fetches them all at once instead of finding them
// one import at a time.
//
//   pnpm preloads           writes the list
//   pnpm preloads --check   exits 1 when it's out of date (a test runs this too)
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { posix } from "node:path";
import { fileURLToPath } from "node:url";

const PUBLIC = new URL("../public/", import.meta.url);
const INDEX = new URL("index.html", PUBLIC);
const BLOCK = /( *)<!-- modulepreload:start -->[\s\S]*?<!-- modulepreload:end -->/;
const ENTRY = /<script type="module"[^>]* src="([^"]+)"/g;
// The pages people land on most; they're fetched along with the first scripts.
const HOT_PAGES = ["/js/read/feed.js", "/js/read/post.js"];
// Loaded late on purpose (the page works without), but nearly every page has it.
const HOT_LIBRARIES = ["/js/vendor/minidenticons.js"];
const STATIC_IMPORT = /^(?:import|export)\b[^;]*?from\s*"([^"]+)"|^import\s*"([^"]+)"/gm;

const read = (path) => readFileSync(new URL(path.slice(1), PUBLIC), "utf8");

/** The scripts a script imports before it runs, as addresses. */
export const importsOf = (path, source) => [...source.matchAll(STATIC_IMPORT)].map(([, from, plain]) => from ?? plain)
  .map((target) => (target.startsWith("/") ? target : posix.join(posix.dirname(path), target)));

/** Everything these scripts need, nearest first. */
export function moduleGraph(starts, readSource = read) {
  const found = new Set(starts);
  for (const path of found) {
    if (!path.startsWith("/js/vendor/")) for (const next of importsOf(path, readSource(path))) found.add(next);
  }
  return [...found];
}

export function preloadList(html) {
  const entries = [...html.matchAll(ENTRY)].map(([, path]) => path);
  const hot = HOT_PAGES.filter((path) => existsSync(new URL(path.slice(1), PUBLIC)));
  return moduleGraph([...entries, ...hot, ...HOT_LIBRARIES]).filter((path) => !entries.includes(path));
}

const { imports, integrity } = JSON.parse(readFileSync(INDEX, "utf8").match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
const tag = (path) => (imports[path]
  ? `<link rel="modulepreload" href="${imports[path]}" integrity="${integrity[imports[path]]}" crossorigin="anonymous">`
  : `<link rel="modulepreload" href="${path}">`);

export const withPreloads = (html) => html.replace(BLOCK, (_, indent) =>
  indent + ["<!-- modulepreload:start -->", ...preloadList(html).map(tag), "<!-- modulepreload:end -->"].join(`\n${indent}`));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const html = readFileSync(INDEX, "utf8");
  const wanted = withPreloads(html);
  if (!process.argv.includes("--check")) writeFileSync(INDEX, wanted);
  else if (wanted !== html) {
    console.error("The preload list in public/index.html is out of date. Run: pnpm preloads");
    process.exitCode = 1;
  }
}
