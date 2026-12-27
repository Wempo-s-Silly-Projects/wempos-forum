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

// Puts each package the forum ships into one file for the test runner. A
// server test loads about 550 small files from packages otherwise, which is a
// third of its start. The live Worker is bundled by the same esbuild, and
// `pnpm test` (which GitHub runs on every pull request) loads the originals.
//
// A bundle only counts when it exports the same names as the package does, and
// without esbuild the tests load the packages as they are.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

// The part of esbuild used here; it comes with wrangler.
interface Esbuild { buildSync: (options: Record<string, unknown>) => unknown }

// Says which bundles can stand in for their package. It runs on its own, so
// nothing the packages do on load stays behind in the runner.
const COMPARE = `
  const [folder, ...specifiers] = process.argv.slice(1);
  const { pathToFileURL } = require("node:url");
  (async () => {
    const same = {};
    for (const [index, specifier] of specifiers.entries()) {
      const url = pathToFileURL(folder + "/p" + index + ".mjs").href;
      const loaded = await Promise.all([import(specifier), import(url)]).catch(() => null);
      if (loaded === null) continue; // one that doesn't load stays as it is
      const shape = (module) => JSON.stringify(Object.keys(module).filter((name) => name !== "module.exports").sort().map((name) => [name, typeof module[name]]));
      if (shape(loaded[0]) === shape(loaded[1])) same[specifier] = url;
    }
    process.stdout.write(JSON.stringify(same));
  })();
`;

const nameOf = (specifier: string): string => specifier.split("/").slice(0, specifier.startsWith("@") ? 2 : 1).join("/");

// The specifiers that name a package the forum ships.
export function shippedOf(root: string, specifiers: Iterable<string>): string[] {
  const { dependencies = {} } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { dependencies?: Record<string, string> };
  return [...new Set(specifiers)].filter((specifier) => Object.hasOwn(dependencies, nameOf(specifier))).sort();
}

// Returns the file that maps each specifier to its bundle, or null when there
// is none. `key` stands for the installed packages and this script.
export function bundlePackages(root: string, cache: string, key: string, specifiers: readonly string[]): string | null {
  if (specifiers.length === 0) return null;
  const list = createHash("sha256").update(specifiers.join("\n")).digest("hex").slice(0, 12);
  const folder = join(cache, `packages-${key.slice(0, 16)}-${list}`);
  const map = join(folder, "map.json");
  if (existsSync(map)) return map;
  const draft = `${folder}.${process.pid}`;
  try {
    const fromRoot = createRequire(join(root, "package.json"));
    const { buildSync } = createRequire(fromRoot.resolve("wrangler/package.json"))("esbuild") as Esbuild;
    mkdirSync(draft, { recursive: true });
    buildSync({
      // Paths end up in the output: this makes it the same from every worktree
      // that shares these packages.
      absWorkingDir: dirname(realpathSync(join(root, "node_modules"))),
      entryPoints: Object.fromEntries(specifiers.map((specifier, index) => [`p${index}`, specifier])),
      // Shared code goes into shared files, so two entries of one package see the same state.
      bundle: true, splitting: true, format: "esm", outdir: draft, outExtension: { ".js": ".mjs" }, logLevel: "silent",
      // What Node itself picks from a package.
      platform: "node", conditions: [], mainFields: ["main"],
      banner: { js: 'import { createRequire as requireFrom } from "node:module"; const require = requireFrom(import.meta.url);' },
    });
    const same = execFileSync(process.execPath, ["-e", COMPARE, draft, ...specifiers], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    writeFileSync(join(draft, "map.json"), same.replaceAll(draft, folder));
    renameSync(draft, folder);
    return map;
  } catch {
    rmSync(draft, { recursive: true, force: true });
    return existsSync(map) ? map : null; // another run may have been first
  }
}
