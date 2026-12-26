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

// The app archives (public/js/app-pack-*.bin): every file a page of this
// deploy can run, still separate, in two gzipped downloads.
// public/sw.js serves each file from them under its own address, so a first
// visit costs one request instead of ~200. It isn't a bundle: no module is
// joined, renamed or rewritten, and a browser without the worker loads the
// same files one by one. Only the comments are blanked (a third of the
// download; line numbers stay), with the licence notice once per archive. The
// commented files stay public at their own addresses.
//
// - boot: what app.js, home, a thread, a profile and the sign-in page import,
//   the fun layer, the icons and the English strings. The page waits for this one, so it has to stay small.
// - rest: everything else in the build. It follows once the page is running.
//
// Both carry the commit they were made from, the same one `pnpm run deploy`
// stamps into the page; the worker refuses an archive from another deploy.
// Made by wrangler's [build] step (wrangler.toml), so they always match the
// files beside them. Git-ignored: they would conflict on every change. Without
// them the worker downloads the files one by one.
//
//   node scripts/app-pack.ts    write both

import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { constants, gzipSync } from "node:zlib";
import { parse, type Comment } from "acorn";
import { PUBLIC_DIR, ROOT, buildGraph, moduleEntries } from "./import-graph.ts";
import { HOT_ROUTE_MODULES } from "./modulepreloads.ts";
import { buildManifest, type SwManifest } from "./sw-manifest.ts";

export const BOOT_PACK_URL = "/js/app-pack-boot.bin";
export const REST_PACK_URL = "/js/app-pack-rest.bin";
// The page hints home, thread and profile modules (scripts/modulepreloads.ts).
const BOOT_ROUTES = [...HOT_ROUTE_MODULES, "/js/routes/auth.js"];
// The fun layer's modules import each other on demand, one small file at a time.
const BOOT_FOLDER = "/js/fun/";
// Every page needs the English table; other languages are fetched apart.
const PACKED_LOCALE = "/locales/en.json";
// The reply box alone draws a dozen icons of ~300 bytes: a request each.
const ICON_FOLDER = "/icons/lucide/";
const FUN_STYLES = "/fun.css";
const iconFiles = (): string[] => readdirSync(join(PUBLIC_DIR, ICON_FOLDER))
  .filter((name) => name.endsWith(".svg")).sort().map((name) => ICON_FOLDER + name);

export interface AppPack {
  readonly commit: string;
  readonly notice: string;
  // Address -> the file's text.
  readonly files: Readonly<Record<string, string>>;
}
export interface RestPack extends AppPack { readonly manifest: SwManifest }

const NOTICE = "Wempo's Forum, Copyright 2026 ItsWempo, AGPL-3.0-or-later. "
  + "Each file with its full notice and comments is served at its own address on this site.";

// Every comment becomes a space plus its own line breaks. A real parser finds
// them, so a "//" in a string, regex or template is never touched.
export function blankComments(source: string): string {
  const comments: Comment[] = [];
  parse(source, { ecmaVersion: "latest", sourceType: "module", allowHashBang: true, onComment: comments });
  let text = "";
  let from = 0;
  for (const comment of comments) {
    text += source.slice(from, comment.start) + " " + "\n".repeat(source.slice(comment.start, comment.end).split("\n").length - 1);
    from = comment.end;
  }
  return text + source.slice(from);
}

// Third-party files keep their notices, so they go in as they are.
function packedText(path: string): string {
  const text = readFileSync(join(PUBLIC_DIR, path), "utf8");
  return path.endsWith(".js") && !path.startsWith("/js/vendor/") ? blankComments(text) : text;
}

const contents = (paths: readonly string[]): Record<string, string> =>
  Object.fromEntries(paths.map((path) => [path, packedText(path)]));

export function buildPacks(commit: string): { boot: AppPack; rest: RestPack } {
  const manifest = buildManifest();
  // Pages are stamped by the Worker, so the disk copy isn't what a browser gets.
  const packed = manifest.build.filter((path) => !path.endsWith(".html"));
  // index.html starts early-fetch.js beside app.js; it imports nothing.
  const start = new Set(["/js/early-fetch.js", FUN_STYLES, ...packed.filter((path) => path.startsWith(BOOT_FOLDER)),
    ...buildGraph([...moduleEntries(), ...BOOT_ROUTES]).modules.map((module) => module.path)]);
  return {
    boot: { commit, notice: NOTICE, files: contents([...packed.filter((path) => start.has(path)), PACKED_LOCALE, ...iconFiles()]) },
    rest: { commit, notice: NOTICE, manifest, files: contents(packed.filter((path) => !start.has(path))) },
  };
}

export const packBytes = (pack: AppPack): Buffer =>
  gzipSync(JSON.stringify(pack), { level: constants.Z_BEST_COMPRESSION });

// "" outside a git checkout: the worker then ignores the archives.
function headCommit(): string {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"],
      { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}

function main(): void {
  const { boot, rest } = buildPacks(headCommit());
  for (const [url, pack] of [[BOOT_PACK_URL, boot], [REST_PACK_URL, rest]] as const) {
    const bytes = packBytes(pack);
    writeFileSync(join(PUBLIC_DIR, url), bytes);
    console.log(`${url}: ${Object.keys(pack.files).length} files, ${Math.round(bytes.length / 1024)} KB`);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
