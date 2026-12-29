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

// ESLint on the files whose result can have changed since they last came out
// clean; --all lints everything, like `eslint .`.
//
// ESLint's own --cache can't be used here: the type-aware rules read the types
// of other modules, so an edit to one file can break a rule in another. What
// crosses from module to module is a module's declarations, so each file's key
// is its own text plus the declarations (.d.ts) of everything it imports,
// directly or not. An edit inside a function changes no declaration and lints
// one file; a changed export lints everything that can see it.

import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, globSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ESLint } from "eslint";
import { installed } from "./lock-prints.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = join(ROOT, "node_modules", ".cache", "forum-lint");
const TSC = join(ROOT, "node_modules", "typescript", "bin", "tsc");
// A change to one of these can change any file's result.
const SHARED = [
  "eslint.config.js", "tsconfig.json", "tsconfig.client.json", "worker-configuration.d.ts", "scripts/lint-changed.ts", "scripts/lock-prints.ts",
];
// Packages every file is linted with, on top of those the ESLint config names.
const TOOLS = ["eslint", "typescript", "typescript-eslint", "@types/node"];
const SPECIFIER = /\b(?:from|import|require)\s*\(?\s*["']([^"']+)["']/g;
const AMBIENT = /\bdeclare\s+(?:global|module)\b/;

const sha = (text: string): string => createHash("sha256").update(text).digest("hex").slice(0, 24);
const read = (path: string): string | null => { try { return readFileSync(path, "utf8"); } catch { return null; } };

// Every file ESLint might lint; its config drops the ignored ones.
export function lintable(root = ROOT): string[] {
  const exclude = (name: string): boolean => /(^|\/)(node_modules|\.git)$/.test(name);
  return globSync(["**/*.{js,mjs,cjs,ts,mts,cts}", "**/.*.{js,mjs,cjs,ts,mts,cts}"], { cwd: root, exclude }).sort();
}

// The declarations of both TypeScript projects, or null when tsc reports
// anything: then no key can be trusted and everything is linted.
function writeDeclarations(outDir: string): boolean {
  const emit = ["--noEmit", "false", "--declaration", "--emitDeclarationOnly", "--removeComments", "--rootDir", "."];
  try {
    execFileSync(process.execPath, [TSC, "-b", "tsconfig.client.json"], { cwd: ROOT, stdio: "pipe" });
    execFileSync(process.execPath, [TSC, "-p", "tsconfig.client.json", ...emit, "--composite", "false", "--incremental", "false", "--tsBuildInfoFile", "null", "--declarationDir", outDir], { cwd: ROOT, stdio: "pipe" });
    execFileSync(process.execPath, [TSC, "-p", ".", ...emit, "--declarationDir", outDir], { cwd: ROOT, stdio: "pipe" });
    return true;
  } catch {
    return false;
  }
}

const packageOf = (specifier: string): string => specifier.split("/").slice(0, specifier.startsWith("@") ? 2 : 1).join("/");

// What a package and its types hold, by the installed lockfile; the whole
// lockfile when it can't be read by package.
function packagePrinter(root: string): { settings: string; print: (name: string) => string } {
  const { text, lock } = installed(root);
  if (lock === null) return { settings: text, print: () => "" };
  const one = (name: string): string => lock.print(name) ?? lock.anywhere(name);
  return {
    settings: JSON.stringify([lock.settings, lock.names]),
    print: (name) => `${one(name)} ${one(`@types/${name.replace(/^@(.*)\//, "$1__")}`)}`,
  };
}

// What can change any file's result, apart from ambient types.
export function sharedBy(root: string): string {
  const { settings, print } = packagePrinter(root);
  const config = read(join(root, "eslint.config.js")) ?? "";
  const named = [...config.matchAll(SPECIFIER)].map((match) => match[1] ?? "").filter((specifier) => /^[@\w]/.test(specifier) && !specifier.startsWith("node:"));
  const { type, imports, exports } = JSON.parse(read(join(root, "package.json")) ?? "{}") as Record<string, unknown>;
  return sha([
    process.version, settings, JSON.stringify([type, imports, exports]),
    ...[...new Set([...TOOLS, ...named.map(packageOf)])].map((name) => `${name}\0${print(name)}`),
    ...SHARED.map((path) => read(join(root, path)) ?? "missing"),
  ].join("\0\0"));
}

// Works out one key per file from its text and the declarations it can see.
export function keyMaker(root: string, declarations: string, shared: string): (file: string) => string {
  const clientSource = (specifier: string): string => join(root, "src", "client", specifier.replace(/^#client\//, "").replace(/\.js$/, ".ts"));
  const resolveFrom = (file: string, specifier: string): string | null => {
    if (specifier.startsWith("#client/")) return clientSource(specifier);
    if (specifier.startsWith(".")) return resolve(dirname(file), specifier);
    return null; // a package
  };
  const { print } = packagePrinter(root);
  const packages = (text: string): string[] => [...text.matchAll(SPECIFIER)].map((match) => match[1] ?? "").filter((specifier) => /^[@\w]/.test(specifier) && !specifier.startsWith("node:")).map(packageOf);
  // What importers see of a module: its declarations, or its text when it has
  // none (.json, .js, a .d.ts written by hand).
  const surface = (file: string): string =>
    read(join(declarations, relative(root, file).replace(/\.([cm]?)ts$/, ".d.$1ts"))) ??
    `${read(file) ?? "missing"}\0${read(file.replace(/\.([cm]?)js$/, ".d.$1ts")) ?? ""}`;
  const imports = (file: string, text: string): string[] =>
    [...text.matchAll(SPECIFIER)].flatMap((match) => resolveFrom(file, match[1] ?? "") ?? []);

  return (file) => {
    const own = read(join(root, file)) ?? "missing";
    const seen = new Set<string>();
    const used = new Set(packages(own));
    const queue = imports(join(root, file), own);
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
      if (seen.has(next)) continue;
      seen.add(next);
      const text = surface(next);
      queue.push(...imports(next, text));
      for (const name of packages(text)) used.add(name);
    }
    return sha([shared, own, ...[...seen].sort().map((path) => `${relative(root, path)}\0${sha(surface(path))}`), ...[...used].sort().map((name) => `${name}\0${print(name)}`)].join("\0\0"));
  };
}

async function main(argv: readonly string[]): Promise<number> {
  const started = performance.now();
  const files = lintable();
  const declarations = join(CACHE, "declarations");
  const cachePath = join(CACHE, "clean.json");
  mkdirSync(CACHE, { recursive: true });
  const typed = writeDeclarations(declarations);
  const ambient = files.map((file) => ({ file, text: read(join(ROOT, file)) ?? "" })).filter(({ file, text }) => /ts$/.test(file) && AMBIENT.test(text));
  const shared = sha([sharedBy(ROOT), ...ambient.map(({ text }) => text)].join("\0\0"));
  const keyOf = keyMaker(ROOT, declarations, shared);
  const keys = new Map(files.map((file) => [file, keyOf(file)]));
  const clean = new Map(Object.entries(JSON.parse(read(cachePath) ?? "{}") as Record<string, string>));
  const stale = argv.includes("--all") || !typed ? files : files.filter((file) => clean.get(file) !== keys.get(file));

  // typescript-eslint builds each project once, as it does for the ESLint CLI.
  process.env.TSESTREE_SINGLE_RUN = "true";
  const eslint = new ESLint({ cwd: ROOT, warnIgnored: false, errorOnUnmatchedPattern: false });
  const results = stale.length > 0 ? await eslint.lintFiles(stale) : [];
  const dirty = new Set(results.filter((result) => result.errorCount + result.warningCount > 0).map((result) => relative(ROOT, result.filePath)));
  const report = await (await eslint.loadFormatter("stylish")).format(results);
  if (report) process.stdout.write(`${report}\n`);
  if (typed) {
    const next = Object.fromEntries([...keys].filter(([file]) => !dirty.has(file)));
    writeFileSync(`${cachePath}.${process.pid}`, JSON.stringify(next));
    renameSync(`${cachePath}.${process.pid}`, cachePath);
  }
  const errors = results.reduce((sum, result) => sum + result.errorCount, 0);
  process.stdout.write(`lint-changed: linted ${stale.length} of ${files.length} files in ${((performance.now() - started) / 1000).toFixed(1)} s, ${errors} errors\n`);
  return errors > 0 ? 1 : 0;
}

if (process.argv[1] && existsSync(process.argv[1]) && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
