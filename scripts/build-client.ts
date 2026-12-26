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

// Browser build (docs/typescript.md, phase 4). The browser source lives in
// src/client/**/*.ts; this turns each file into public/js/**/*.js at the same
// path, so every /js/ URL, the importmap, the modulepreload list and sw.js stay
// as they are. It's a 1:1 transpile, never a bundle.
//
// Node's stripTypeScriptTypes swaps type syntax for spaces, so every line and
// column in the output matches the source and no source maps are needed. Then
// two small steps: the `// @ts-nocheck` line (line 21, right after the header)
// is dropped, and relative import specifiers ending in .ts become .js (same
// length, so positions still line up).
//
// The output is committed on purpose: Workers Builds and the production branch
// deploy public/js as it is, with no build step. tests/client-build.test.ts
// fails when any output is stale, missing or has no source.
//
//   node scripts/build-client.ts          write public/js
//   node scripts/build-client.ts --check  only report, exit 1 on drift

import { stripTypeScriptTypes } from "node:module";
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("..", import.meta.url).href);
export const SRC_DIR = join(ROOT, "src", "client");
export const OUT_DIR = join(ROOT, "public", "js");
// Third-party files keep their own home and never come from src/client.
const VENDOR_DIR = join(OUT_DIR, "vendor");
// Classic (non-module) scripts that must parse as plain ES5 on browsers below
// the floor, so they stay hand-written JS in public/js, like public/sw.js.
// Server folders the browser runs as they are, copied the same 1:1 way:
// the old-forum readers, so the owner's browser can read a backup file
// itself and upload only the converted bundle (community import). Their
// relative imports stay inside the folder; type-only imports of the rest
// of api/ vanish with the types.
export const SHARED_TREES: readonly { readonly src: string; readonly out: string }[] = [
  { src: join(ROOT, "api", "import", "forums"), out: join(OUT_DIR, "import-readers") },
];
export const PLAIN_SCRIPTS = new Set(["legacy-notice.js", "polyfill-loader.js"].map((name) => join(OUT_DIR, name)));
const NOCHECK_LINE = 20;
// `from "./x.ts"`, `import "./x.ts"` and `import("./x.ts")`: relative only.
const RELATIVE_TS_SPECIFIER = /(\bfrom\s*|\bimport\s*\(?\s*)(["'])(\.{1,2}\/[^"'\n]*?)\.ts\2/g;

function walk(dir: string, keep: (name: string) => boolean): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (full === VENDOR_DIR) return [];
    if (statSync(full).isDirectory()) return walk(full, keep);
    return keep(name) ? [full] : [];
  });
}

// Node 22-24 print an ExperimentalWarning on the first call; the API is the
// one Node itself uses for type stripping, so keep the build output quiet.
function stripTypes(code: string): string {
  const emitWarning = process.emitWarning;
  process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
    const first = rest[0];
    const type = typeof first === "string" ? first : (first as { type?: unknown } | null | undefined)?.type;
    if (type === "ExperimentalWarning" && String(warning).includes("stripTypeScriptTypes")) return;
    Reflect.apply(emitWarning, process, [warning, ...rest]);
  });
  try {
    return stripTypeScriptTypes(code, { mode: "strip" });
  } finally {
    process.emitWarning = emitWarning;
  }
}

/** Turn one src/client .ts file's text into its public/js text. */
export function buildSource(code: string): string {
  const lines = stripTypes(code).split("\n");
  if (lines[NOCHECK_LINE]?.startsWith("// @ts-nocheck")) lines.splice(NOCHECK_LINE, 1);
  return lines.join("\n").replace(RELATIVE_TS_SPECIFIER, "$1$2$3.js$2");
}

export function outputPathFor(sourcePath: string): string {
  const tree = SHARED_TREES.find((shared) => sourcePath.startsWith(shared.src + sep));
  const base = tree ? join(tree.out, relative(tree.src, sourcePath)) : join(OUT_DIR, relative(SRC_DIR, sourcePath));
  return base.replace(/\.ts$/, ".js");
}

/** Compare every source with its output; returns repo-relative paths. */
export interface BuildCheck { sources: string[]; stale: string[]; missing: string[]; orphans: string[] }

export function checkBuild(): BuildCheck {
  const isSource = (name: string): boolean => name.endsWith(".ts") && !name.endsWith(".d.ts");
  const sources = [SRC_DIR, ...SHARED_TREES.map((tree) => tree.src)].flatMap((dir) => walk(dir, isSource));
  const expected = new Set(sources.map(outputPathFor));
  const stale: string[] = [];
  const missing: string[] = [];
  for (const source of sources) {
    const out = outputPathFor(source);
    let current;
    try {
      current = readFileSync(out, "utf8");
    } catch {
      missing.push(out);
      continue;
    }
    if (current !== buildSource(readFileSync(source, "utf8"))) stale.push(out);
  }
  const orphans = walk(OUT_DIR, (name) => name.endsWith(".js")).filter((out) => !expected.has(out) && !PLAIN_SCRIPTS.has(out));
  const rel = (list: readonly string[]): string[] => list.map((file) => relative(ROOT, file).split(sep).join("/")).sort();
  return { sources, stale: rel(stale), missing: rel(missing), orphans: rel(orphans) };
}

function main(): void {
  const checkOnly = process.argv.includes("--check");
  const { sources, stale, missing, orphans } = checkBuild();
  if (!checkOnly) {
    for (const source of sources) {
      const out = outputPathFor(source);
      const code = buildSource(readFileSync(source, "utf8"));
      mkdirSync(dirname(out), { recursive: true });
      writeFileSync(out, code);
    }
    console.log(`built ${sources.length} files into public/js (${stale.length + missing.length} changed)`);
  } else if (stale.length || missing.length) {
    console.error("public/js is out of date; run `pnpm build:client`:\n  " + [...stale, ...missing].join("\n  "));
  }
  if (orphans.length) {
    console.error("public/js files with no src/client source (move them to src/client as .ts):\n  " + orphans.join("\n  "));
  }
  if (orphans.length || (checkOnly && (stale.length || missing.length))) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
