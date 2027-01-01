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

// The two downloads the service worker (public/sw.js) runs a build from. They
// hold the build's files, still separate, in one gzipped JSON each:
// - start: what every page starts with, plus home, a post and signing in. The
//   page waits for this one, so it has to stay small.
// - rest: everything else, and what to keep for reading offline. It follows
//   once the page is running.
// It isn't a bundle: nothing is joined or renamed, and without the worker a
// browser loads the same files one by one. Only comments are blanked (a third
// of the download; line numbers stay). The files with comments stay public at
// their own addresses.
//
// Wrangler runs this before every deploy and local start ([build] in
// wrangler.toml), so the archives always match the files next to them. Git
// ignores them.
//
//   node scripts/app-pack.js
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { constants, gzipSync } from "node:zlib";
import { parse } from "acorn";
import { vendorPins } from "../public/js/core/vendor.js";
import { moduleGraph, preloadList } from "./preloads.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PUBLIC = join(ROOT, "public");
export const START_PACK = "/js/app-pack-start.bin";
export const REST_PACK = "/js/app-pack-rest.bin";
// Fetched on demand by the app, but on nearly every visit.
const EARLY = ["/js/members/sign-in.js", "/js/read/recent-searches.js", "/js/online/who-online.js", "/js/offline/sync.js", "/js/write/send.js", "/js/fun/effects.js",
  "/js/members/mod-notices.js"];
const ENGLISH = "/locales/en.json";
const LIBRARIES = "/js/vendor/";
const STYLES = /^\/[\w-]+\.css$/;
const NOTICE = "Wempo's Forum, Copyright 2026 ItsWempo, AGPL-3.0-or-later. Each file with its full notice and comments is served at its own address on this site.";

const read = (path) => readFileSync(join(PUBLIC, path), "utf8");

function filesIn(folder) {
  return readdirSync(join(PUBLIC, folder), { withFileTypes: true }).flatMap((entry) =>
    (entry.isDirectory() ? filesIn(`${folder}${entry.name}/`) : [folder + entry.name])).sort();
}

/** Every comment becomes a space and its own line breaks. A real parser finds them, so "//" in a text is safe. */
export function blankComments(source) {
  const comments = [];
  parse(source, { ecmaVersion: "latest", sourceType: "module", onComment: comments });
  let text = "";
  let from = 0;
  for (const { start, end } of comments) {
    text += `${source.slice(from, start)} ${"\n".repeat(source.slice(start, end).split("\n").length - 1)}`;
    from = end;
  }
  return text + source.slice(from);
}

/** What goes in for a file: a script without comments, texts without the spaces between them, the rest as it is. */
function packed(path) {
  const source = read(path);
  if (path.endsWith(".js")) return blankComments(source);
  return path.endsWith(".json") ? JSON.stringify(JSON.parse(source)) : source;
}

/**
 * Both archives for this commit. A library that comes from jsDelivr isn't in
 * them: the worker keeps the ones a page starts with apart, by their hash.
 */
export function buildPacks(commit) {
  const html = read("/index.html");
  const pins = vendorPins(html);
  const isOurs = (path) => !path.startsWith(LIBRARIES);
  const scripts = filesIn("/js/").filter((path) => path.endsWith(".js") && isOurs(path));
  const preloads = preloadList(html);
  const entries = ["/js/early-fetch.js", "/js/app.js"];
  const startScripts = new Set(moduleGraph([...entries, ...preloads.filter(isOurs), ...EARLY]).filter(isOurs));
  const styles = readdirSync(PUBLIC).map((name) => `/${name}`).filter((path) => STYLES.test(path));
  const locales = filesIn("/locales/").filter((path) => path.endsWith(".json"));
  // Sorted, because files that look alike compress better next to each other.
  const pack = (paths, more) => ({
    commit, notice: NOTICE, ...more, files: Object.fromEntries(paths.toSorted().map((path) => [path, packed(path)])),
  });
  return {
    start: pack([...startScripts, ENGLISH]),
    rest: pack([...scripts.filter((path) => !startScripts.has(path)), ...styles], {
      locales, libraries: preloads.map((path) => pins.get(path)).filter(Boolean),
    }),
  };
}

export const packBytes = (pack) => gzipSync(JSON.stringify(pack), { level: constants.Z_BEST_COMPRESSION });

/** The commit a deploy of this folder names in its pages, or "": then no worker uses the archives. */
function commitHere() {
  // A community copy has its own history; its manifest names ours. A server install has a COMMIT file.
  const manifest = join(ROOT, "community.json");
  if (existsSync(manifest)) return JSON.parse(readFileSync(manifest, "utf8")).commit ?? "";
  const file = join(ROOT, "COMMIT");
  if (existsSync(file)) return readFileSync(file, "utf8").trim();
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { start, rest } = buildPacks(commitHere());
  for (const [path, pack] of [[START_PACK, start], [REST_PACK, rest]]) {
    const bytes = packBytes(pack);
    writeFileSync(join(PUBLIC, path), bytes);
    console.log(`${path}: ${Object.keys(pack.files).length} files, ${Math.round(bytes.length / 1024)} KB`);
  }
}
