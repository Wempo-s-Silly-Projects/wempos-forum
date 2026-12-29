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

// Runs the tests a change can reach, and only those.
//
//   node scripts/affected-tests.ts            run what changed, skip the rest
//   node scripts/affected-tests.ts --all      run every test file
//   node scripts/affected-tests.ts --list     say what would run, and why
//   node scripts/affected-tests.ts --root DIR --cache DIR --json FILE
//
// How it knows: while a test file runs, scripts/trace-inputs.ts writes down
// every repo file it imports, reads, lists or checks for. When the file passes,
// that list is kept with a hash of each entry. Next time, a test whose whole
// list still has the same hashes would run the same code on the same data, so
// it is skipped. Anything else runs: a changed input, a new test, a test that
// failed last time, a record older than a day (some tests look at the calendar).
// With no records it runs everything.
//
// A test that starts git, a shell script or another program runs under strace
// from its second time on, which adds every path those looked at
// (scripts/program-trace.ts). Without strace such a test always runs.
//
// Code counts function by function: the list says which functions of a module
// the test ran. An edit inside a function or branch it never entered, or a new helper
// that nothing it ran mentions, doesn't bring it back
// (scripts/function-prints.ts). A file read as text counts whole. Migrations
// count table by table (scripts/schema-prints.ts).
//
// Nobody has to declare inputs, and .js and .ts tests work the same way.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, globSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, writeFileSync } from "node:fs";
import type { Stats } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { availableParallelism } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { bundlePackages, shippedOf } from "./test-packages.ts";
import { installed } from "./lock-prints.ts";
import { importsReached, runsNothing, markBranches, printOf, ranScopes, readModule, toJavaScript } from "./function-prints.ts";
import type { ImportedName, Module, Need } from "./function-prints.ts";
import { printOfSchema, readSchema } from "./schema-prints.ts";
import type { Schema } from "./schema-prints.ts";
import { canFollow, readProgramTrace, STRACE } from "./program-trace.ts";
import { EVERYTHING } from "./sql-words.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const RECORD_VERSION = 7;
// What is kept of a cut-up module belongs to this version of the cutter:
// another one numbers the branches differently.
const CUTTER = createHash("sha256").update(readFileSync(join(HERE, "function-prints.ts"))).digest("hex").slice(0, 12);
const MODULES = `modules-${CUTTER}`;
const STRIPPED = `stripped-${CUTTER}`;
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
// Node's own patterns for `node --test` (nodejs.org/api/test.html), so this
// finds exactly the files `pnpm test` finds.
const TEST_PATTERNS = [
  "**/*.test.{js,mjs,cjs,ts,mts,cts}", "**/*-test.{js,mjs,cjs,ts,mts,cts}", "**/*_test.{js,mjs,cjs,ts,mts,cts}",
  "**/test-*.{js,mjs,cjs,ts,mts,cts}", "**/test.{js,mjs,cjs,ts,mts,cts}", "**/test/**/*.{js,mjs,cjs,ts,mts,cts}",
];
const SKIPPED_DIRS = new Set(["node_modules", ".git"]);
// Settings that change how any test runs, whatever its files say.
const ALWAYS_ENV = ["CI", "TZ", "LANG", "LC_ALL", "NODE_OPTIONS"];
// Other programs can read every setting. These change from session to session
// and mean nothing to them; a script here that names one still counts.
const SESSION_ENV = /^(?:_|PWD|OLDPWD|SHLVL|(?:CLAUDE|ANTHROPIC)\w*)$/;
const ALL_ENV = "*";
const FOLLOW_LIMIT_MS = 5 * 60 * 1000;
// Below this, waiting isn't worth a lane of its own.
const WAITS_MS = 1000;
const SHELL_ENV_USE = /\$\{?([A-Za-z_]\w*)/g;
const ENV_USE = /\bprocess\.env(?:\.([A-Za-z_]\w*)|\[\s*["']([A-Za-z_]\w*)["']\s*\])/g;

const sha = (data: string | Buffer): string => createHash("sha256").update(data).digest("hex").slice(0, 24);

export interface TestRecord { version: number; at: number; ms: number; busyMs: number; inputs: string[] }
export interface Choice { file: string; run: boolean; why: string }
export interface TestOutcome { file: string; passed: boolean; ms: number; output: string }
export interface Options { root: string; cache: string }

export function defaultOptions(root = resolve(HERE, "..")): Options {
  return { root, cache: join(root, "node_modules", ".cache", "forum-tests") };
}

// What is at a path right now; null when nothing is or can be there (tests
// also ask for paths no file system allows).
function look(path: string): Stats | null {
  return unless(["ENOENT", "ENOTDIR", "ENAMETOOLONG", "ELOOP"], () => lstatSync(path));
}

// A file's content; null when there is no file there. Reading straight away,
// rather than looking first, leaves no moment for the file to change between.
function contentOf(path: string): Buffer | null {
  return unless(["ENOENT", "ENOTDIR", "ENAMETOOLONG", "ELOOP", "EISDIR"], () => readFileSync(path));
}

// Where a symbolic link points; null when it isn't one.
function linkTarget(path: string): string | null {
  return unless(["ENOENT", "ENOTDIR", "ENAMETOOLONG", "ELOOP", "EINVAL"], () => readlinkSync(path));
}

function unless<T>(codes: readonly string[], ask: () => T): T | null {
  try {
    return ask();
  } catch (error) {
    if (codes.includes(String(Reflect.get(Object(error), "code")))) return null;
    throw error;
  }
}

export function findTests(root: string): string[] {
  const exclude = (entry: string): boolean => SKIPPED_DIRS.has(entry.split(sep).at(-1) ?? "");
  return [...new Set(globSync(TEST_PATTERNS, { cwd: root, exclude }))].sort();
}

// Every file a test touched when it passed: its content then, and which parts
// of it ran; null when that isn't known.
type Loaded = ReadonlyMap<string, { hash: string; ran: string | null }>;

// Hashes one entry of an input list. Results are kept for the whole run, so a
// file edited while the tests run is recorded as it was, and runs again.
export class Hasher {
  readonly root: string;
  readonly #known = new Map<string, string>();
  readonly #env = new Map<string, readonly string[]>();
  readonly #modules = new Map<string, Module | null>();
  readonly #aliases: readonly [string, string][];
  readonly #kept: string;
  readonly #cache: string;
  readonly #installed: ReturnType<typeof installed>;

  // Parsed files are kept in `cache` by content, both to save time and to
  // know later what a file looked like when a test last passed.
  constructor({ root, cache }: Options) {
    this.root = root;
    this.#cache = cache;
    this.#installed = installed(root);
    this.#kept = join(cache, MODULES);
    mkdirSync(this.#kept, { recursive: true });
    const imports = readPackage(root).imports ?? {};
    this.#aliases = Object.entries(imports).flatMap(([from, to]) => {
      const file: unknown = typeof to === "string" ? to : Reflect.get(Object(to), "default");
      return typeof file === "string" ? [[from, file]] : [];
    });
  }

  // A source file taken apart; null when it can't be.
  module(path: string): Module | null {
    const known = this.#modules.get(path);
    if (known !== undefined) return known;
    const hash = this.hash("c", path);
    const module = this.keptModule(hash) ?? this.#parse(path, hash);
    this.#modules.set(path, module);
    return module;
  }

  // The same for content seen before; null when it wasn't, or no longer is.
  keptModule(hash: string): Module | null {
    try {
      return JSON.parse(readFileSync(join(this.#kept, `${hash}.json`), "utf8")) as Module;
    } catch {
      return null;
    }
  }

  #parse(path: string, hash: string): Module | null {
    const source = contentOf(join(this.root, path));
    // Edited since it was hashed, or a link: nothing here would match the hash.
    if (source === null || sha(source) !== hash) return null;
    const code = toJavaScript(path, source.toString("utf8"));
    const module = code === null ? null : readModule(code);
    if (module !== null) {
      const file = join(this.#kept, `${hash}.json`);
      writeFileSync(`${file}.${process.pid}`, JSON.stringify(module));
      renameSync(`${file}.${process.pid}`, file);
    }
    return module;
  }

  // Puts a copy of every module, with a marker in each branch, where the
  // recorder looks for it. Only files that changed cost anything.
  markModules(folder: string): void {
    const files = this.#tree(this.root).filter((path) => /\.m?[jt]s$/.test(path) && !path.endsWith(".d.ts") && !path.includes("/vendor/"));
    for (const path of files) {
      const source = contentOf(join(this.root, path));
      if (source === null || sha(source) !== this.hash("c", path)) continue;
      const target = join(folder, `${createHash("sha256").update(source).digest("hex")}.marked.js`);
      if (existsSync(target)) continue;
      const code = toJavaScript(path, source.toString("utf8"));
      const module = code === null ? null : this.module(path);
      if (code === null || module === null) continue;
      writeFileSync(`${target}.${process.pid}`, markBranches(code, module, sha(source)));
      renameSync(`${target}.${process.pid}`, target);
    }
  }

  // Each package the forum ships as one file (scripts/test-packages.ts).
  #bundles: string | null | undefined;
  bundles(): string | null {
    const key = sha([process.version, this.#installed.text, readFileSync(join(HERE, "test-packages.ts"), "utf8")].join("\0"));
    return this.#bundles === undefined ? (this.#bundles = bundlePackages(this.root, this.#cache, key, this.#packages())) : this.#bundles;
  }

  // What a package holds: by the lockfile, or for the bundles by what is in them.
  #packagePrint(name: string): string {
    const { text, lock } = this.#installed;
    if (name.startsWith("?")) return lock?.anywhere(name.slice(1)) ?? sha(text);
    if (name !== "@bundles") return (name === "*" || !lock ? null : lock.print(name) ?? lock.anywhere(name)) ?? sha(text);
    const map = this.bundles();
    if (map === null) return "none";
    const folder = dirname(map);
    const names = Object.keys(JSON.parse(readFileSync(map, "utf8")) as Record<string, string>);
    return sha([...names, ...readdirSync(folder).sort().filter((file) => file !== basename(map)).map((file) => `${file}\0${readFileSync(join(folder, file), "utf8")}`)].join("\0\0"));
  }

  // The packages the repo's own modules import.
  #packages(): string[] {
    const files = this.#tree(this.root).filter((path) => /\.m?[jt]s$/.test(path) && !path.endsWith(".d.ts") && !path.includes("/vendor/"));
    return shippedOf(this.root, files.flatMap((path) => this.module(path)?.names.map(({ from }) => from) ?? []));
  }

  // The repo file an import means; null for packages and anything unclear.
  resolve(specifier: string, importer: string): string | null {
    if (/^\.\.?\//.test(specifier)) return join(dirname(importer), specifier);
    for (const [from, to] of this.#aliases) {
      const [head = "", tail] = from.split("*");
      if (tail === undefined ? specifier !== from : !specifier.startsWith(head) || !specifier.endsWith(tail)) continue;
      const middle = specifier.slice(head.length, tail === undefined ? undefined : specifier.length - tail.length);
      return join(to.replaceAll("*", () => middle));
    }
    return null;
  }

  // Whether an entry of a record still holds.
  same(line: string, loaded: Loaded): boolean {
    const [kind = "", path = "", hash = "", ran = ""] = line.split("\t");
    if (kind === "q") return this.schemaHash(path, ran) === hash;
    if (kind !== "f") return this.hash(kind, path) === hash;
    if (this.hash("c", path) === hash) return true;
    const change = this.#change(path, hash);
    if (change === null || !this.#samePrint(path, hash, ran, this.#dataRead(path, hash, loaded))) return false;
    // An import of a module the test never loaded would run new code, unless
    // there is nothing in it that runs on load. A new or
    // dropped export shows to code that holds the whole module as one object,
    // and a dropped one also to whoever asks for it, used or not.
    const files = [...loaded.keys()];
    return change.imports.every((file) => loaded.has(file) || this.#quiet(file, loaded)) &&
      (!change.exports || !files.some((file) => this.#holdsWhole(file, path))) &&
      (change.dropped.length === 0 || !files.some((file) => this.#namesTaken(file, path).some(({ name }) => change.dropped.includes(name))));
  }

  // The part of the database that SQL with these words can reach. The finished
  // schema is kept too, so only a changed migration costs a rebuild.
  #schema: Schema | null | undefined;
  schemaHash(folder: string, words: string): string {
    const schema = this.#schema === undefined ? (this.#schema = this.#readSchema(folder)) : this.#schema;
    const key = `q\t${folder}\t${words}`;
    const known = this.#known.get(key);
    if (known !== undefined) return known;
    const value = schema === null ? `unreadable ${Math.random()}` : printOfSchema(schema, words.split(","));
    this.#known.set(key, value);
    return value;
  }

  #readSchema(folder: string): Schema | null {
    const full = join(this.root, folder);
    if (!look(full)?.isDirectory()) return null;
    const names = this.#entries(full);
    const file = join(this.#kept, `schema-${sha(names.map((name) => `${name} ${this.hash("c", join(folder, name))}`).join("\n"))}.json`);
    try {
      return JSON.parse(readFileSync(file, "utf8")) as Schema;
    } catch { /* not built yet */ }
    const schema = readSchema(full);
    if (schema !== null) {
      writeFileSync(`${file}.${process.pid}`, JSON.stringify(schema));
      renameSync(`${file}.${process.pid}`, file);
    }
    return schema;
  }

  // The exported data of a module that code in other loaded files could read:
  // what ran there has to mention it. All of it when one of them holds the
  // whole module, or when it isn't clear who loaded it.
  #dataRead(path: string, hash: string, loaded: Loaded): readonly string[] {
    const data = this.keptModule(hash)?.data ?? [];
    if (data.length === 0) return data;
    let takers = 0;
    const read = new Set<string>();
    for (const [file, then] of loaded) {
      if (this.#holdsWhole(file, path)) return data;
      const taken = this.#namesTaken(file, path);
      if (taken.length === 0) continue;
      takers += 1;
      const reached = this.#reached(file, then);
      // A name without a local one is handed on, to who knows whom.
      for (const { name, local } of taken) if (reached === null || local === "" || reached.has(local)) read.add(name);
    }
    return takers === 0 ? data : data.filter((name) => read.has(name));
  }

  readonly #reachedBy = new Map<string, ReadonlySet<string> | null>();
  #reached(path: string, { hash, ran }: { hash: string; ran: string | null }): ReadonlySet<string> | null {
    if (ran === null) return null;
    const key = `${path}\t${hash}\t${ran}`;
    const known = this.#reachedBy.get(key);
    if (known !== undefined) return known;
    const module = this.keptModule(hash);
    const reached = module && importsReached(module, [...ran.split(",").filter(Boolean), ...this.#onLoad(module, path)]);
    this.#reachedBy.set(key, reached);
    return reached;
  }

  readonly #taken = new Map<string, Map<string, ImportedName[]>>();
  #namesTaken(file: string, target: string): readonly ImportedName[] {
    let byFile = this.#taken.get(file);
    if (byFile === undefined) {
      byFile = new Map();
      const names = /\.[cm]?[jt]s$/.test(file) && !file.includes("/vendor/") ? this.module(file)?.names ?? [] : [];
      for (const name of names) {
        const source = this.resolve(name.from, file);
        if (source !== null) byFile.set(source, [...byFile.get(source) ?? [], name]);
      }
      this.#taken.set(file, byFile);
    }
    return byFile.get(target) ?? [];
  }

  #samePrint(path: string, hash: string, ran: string, data: readonly string[]): boolean {
    const key = `f\t${path}\t${hash}\t${ran}\t${data.join(",")}`;
    const known = this.#known.get(key);
    if (known !== undefined) return known === "same";
    const [before, now] = [this.keptModule(hash), this.module(path)];
    const scopes = ran.split(",").filter(Boolean);
    const print = before && printOf(before, [...scopes, ...this.#onLoad(before, path)], data);
    const same = before !== null && print !== null && now !== null && printOf(now, [...scopes, ...this.#onLoad(now, path)], data) === print;
    this.#known.set(key, same ? "same" : "changed");
    return same;
  }

  // The constants of a module that can't be shown to do nothing on load,
  // because of what they are built from in other modules.
  #onLoad(module: Module, path: string): string[] {
    return Object.keys(module.needs).filter((id) => !module.needs[id]?.every((need) => this.#holds(need, path)));
  }

  #holds({ from, name, call }: Need, path: string, asking: readonly string[] = []): boolean {
    const file = this.resolve(from, path);
    // In a circle of imports, the other module may not be loaded yet.
    if (file === null || asking.includes(file) || this.#reaches(file, path)) return false;
    const text = this.module(file)?.texts[name];
    return text?.call === call && text.needs.every((need) => this.#holds(need, file, [...asking, path]));
  }

  // Whether loading a file does nothing, down through all it imports. What was
  // loaded anyway may do something; `loaded` is empty when that doesn't count.
  #quiet(file: string, loaded: Pick<Loaded, "has">, asking: readonly string[] = []): boolean {
    const module = asking.includes(file) ? null : this.module(file);
    return module !== null && !module.exports.includes("*") && runsNothing(module) && this.#onLoad(module, file).length === 0 && module.imports.every((from) => {
      const next = this.resolve(from, file);
      return next !== null && (loaded.has(next) || this.#quiet(next, loaded, [...asking, file]));
    });
  }

  // What an edit did to a module's imports and exports: the files it imports
  // on top, whether it exports other names, and which are gone. Null when it did anything that could
  // reach a test whatever functions it ran.
  readonly #changes = new Map<string, Change | null>();
  #change(path: string, hash: string): Change | null {
    const key = `${path}\t${hash}`;
    const known = this.#changes.get(key);
    if (known !== undefined) return known;
    const change = this.#compare(path, this.keptModule(hash), this.module(path));
    this.#changes.set(key, change);
    return change;
  }

  #compare(path: string, before: Module | null, now: Module | null): Change | null {
    if (!before || !now || now.exports.includes("*") || before.exports.includes("*")) return null;
    const dropped = before.exports.filter((name) => !now.exports.includes(name));
    // The old imports, still in the old order, with others in between. One can
    // only be gone when loading it did nothing.
    const kept = before.imports.filter((from) => now.imports.includes(from));
    const added = now.imports.filter((from) => !before.imports.includes(from));
    if (kept.join("\n") !== now.imports.filter((from) => before.imports.includes(from)).join("\n")) return null;
    const gone = before.imports.filter((from) => !now.imports.includes(from)).map((from) => this.resolve(from, path));
    if (!gone.every((file) => file !== null && this.#quiet(file, new Set()))) return null;
    const imports = added.map((from) => this.resolve(from, path));
    const had = new Set(before.names.map(({ from, name }) => `${from}\t${name}`));
    const newNames = now.names.filter(({ from, name }) => !had.has(`${from}\t${name}`));
    const allThere = newNames.every(({ from, name }) => {
      const file = this.resolve(from, path);
      return file !== null && this.module(file)?.exports.includes(name);
    });
    // Two modules that import each other can find one another half loaded.
    if (!allThere || imports.some((file) => file === null || this.#reaches(file, path))) return null;
    return { imports: imports.filter((file) => file !== null), exports: dropped.length > 0 || now.exports.some((name) => !before.exports.includes(name)), dropped };
  }

  #reaches(from: string, target: string): boolean {
    const seen = new Set<string>();
    const queue = [from];
    for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
      if (file === target) return true;
      if (seen.has(file)) continue;
      seen.add(file);
      for (const name of this.module(file)?.imports ?? []) {
        const next = this.resolve(name, file);
        if (next !== null) queue.push(next);
      }
    }
    return false;
  }

  #holdsWhole(file: string, target: string): boolean {
    if (!/\.[cm]?[jt]s$/.test(file) || file.includes("/vendor/")) return false;
    const key = `w\t${file}\t${target}`;
    const known = this.#known.get(key);
    if (known !== undefined) return known === "yes";
    const whole = this.module(file)?.whole ?? ["*"];
    const holds = whole.some((from) => from === "*" || this.resolve(from, file) === target);
    this.#known.set(key, holds ? "yes" : "no");
    return holds;
  }

  hash(kind: string, path: string): string {
    const key = `${kind}\t${path}`;
    const known = this.#known.get(key);
    if (known !== undefined) return known;
    const value = this.#compute(kind, path);
    this.#known.set(key, value);
    return value;
  }

  // The environment variables a file's code asks for by name.
  envNames(path: string): readonly string[] {
    const known = this.#env.get(path);
    if (known) return known;
    let names: string[] = [];
    try {
      const use = /\.[cm]?[jt]s$/.test(path) ? ENV_USE : /\.(?:ba)?sh$/.test(path) ? SHELL_ENV_USE : null;
      if (use) names = [...readFileSync(join(this.root, path), "utf8").matchAll(use)].map((m) => m[1] ?? m[2] ?? "");
    } catch { /* missing file or folder: no names in it */ }
    this.#env.set(path, names);
    return names;
  }

  #compute(kind: string, path: string): string {
    if (kind === "b") return baseKey(this.root, this.#installed);
    if (kind === "n") return this.#packagePrint(path);
    if (kind === "v" && path === ALL_ENV) {
      return sha(JSON.stringify(Object.entries(process.env).filter(([name]) => !SESSION_ENV.test(name)).sort(([a], [b]) => (a < b ? -1 : 1))));
    }
    if (kind === "v") return process.env[path] === undefined ? "unset" : sha(process.env[path]);
    const full = join(this.root, path);
    const link = linkTarget(full);
    if (link !== null) {
      // Follow it, but notice when it points somewhere else.
      const target = existsSync(full) ? this.hash(kind, relative(this.root, resolve(dirname(full), link))) : "broken";
      return sha(`link ${link} ${target}`);
    }
    const content = ["e", "t", "d"].includes(kind) ? null : contentOf(full);
    if (content !== null) return sha(content);
    const info = look(full);
    if (!info) return "missing";
    if (kind === "e") return info.isDirectory() ? "folder" : "file";
    if (kind === "t") return info.isDirectory() ? sha(this.#tree(full).join("\n")) : "file";
    if (info.isDirectory()) return kind === "d" ? sha(this.#entries(full).join("\n")) : "folder";
    return `not a file or folder ${Math.random()}`;
  }

  #entries(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => !SKIPPED_DIRS.has(entry.name))
      .map((entry) => `${entry.name}${entry.isDirectory() ? "/" : ""}`).sort();
  }

  #tree(dir: string): string[] {
    return this.#entries(dir).flatMap((name) => (name.endsWith("/") ? [name, ...this.#tree(join(dir, name)).map((below) => name + below)] : [name]));
  }
}

interface Change { imports: string[]; exports: boolean; dropped: string[] }
interface Package { type?: unknown; imports?: Record<string, unknown>; exports?: unknown }

function readPackage(root: string): Package {
  const text = contentOf(join(root, "package.json"));
  return text === null ? {} : JSON.parse(text.toString("utf8")) as Package;
}

// Files that steer how Node finds modules without a test ever opening them: a
// package.json or node_modules in a folder below the root.
function nestedPackages(root: string, below = ""): string[] {
  return readdirSync(join(root, below), { withFileTypes: true }).flatMap((entry) => {
    const path = join(below, entry.name);
    if (entry.name === ".git" || path === "node_modules") return [];
    if (entry.name === "node_modules") return [path];
    if (entry.isDirectory()) return nestedPackages(root, path);
    return below !== "" && entry.name === "package.json" ? [`${path}\0${readFileSync(join(root, path), "utf8")}`] : [];
  }).sort();
}

// What every record depends on: the Node that ran it, the installed packages,
// how package.json maps imports, and these scripts.
export function baseKey(root: string, { text, lock } = installed(root)): string {
  const optional = (path: string): string => { try { return readFileSync(path, "utf8"); } catch { return "missing"; } };
  const pkg = readPackage(root);
  return sha(JSON.stringify([
    process.version, process.platform, process.arch, pkg.type, pkg.imports, pkg.exports, nestedPackages(root),
    // Which packages there are; what is in one counts for who uses it. These
    // scripts use acorn.
    lock === null ? [text, optional(join(root, "pnpm-lock.yaml"))] : [lock.settings, lock.names, lock.print("acorn")],
    optional(join(HERE, "trace-inputs.ts")), optional(join(HERE, "function-prints.ts")), optional(join(HERE, "schema-prints.ts")), optional(join(HERE, "sql-words.ts")), optional(join(HERE, "program-trace.ts")), optional(join(HERE, "test-packages.ts")), optional(join(HERE, "lock-prints.ts")), optional(join(HERE, "package-paths.ts")), optional(fileURLToPath(import.meta.url)),
  ]));
}

const recordPath = (options: Options, file: string): string => join(options.cache, "records", `${file.replaceAll(sep, "+")}.json`);

function readRecord(options: Options, file: string): TestRecord | null {
  try {
    const record = JSON.parse(readFileSync(recordPath(options, file), "utf8")) as TestRecord;
    return record.version === RECORD_VERSION && Array.isArray(record.inputs) ? record : null;
  } catch {
    return null; // none yet, or damaged: the test runs
  }
}

export function choose(options: Options, files: readonly string[], hasher: Hasher, now = Date.now()): Choice[] {
  const base = `b\tbase\t${hasher.hash("b", "base")}`;
  return files.map((file) => {
    const record = readRecord(options, file);
    if (!record) {
      const reason = contentOf(programsPath(options, file))?.toString("utf8").split("\n")[1];
      return { file, run: true, why: reason ? `can't tell what it reads: ${reason}` : "no passing run on record" };
    }
    if (record.inputs[0] !== base) return { file, run: true, why: "Node, the list of packages or the runner changed" };
    if (now - record.at > MAX_AGE_MS || record.at > now) return { file, run: true, why: "last passed over a day ago" };
    const inputs = record.inputs.slice(1);
    const loaded = new Map(inputs.filter((line) => /^[cf]\t/.test(line)).map((line) => {
      const [kind, path = "", hash = "", ran = ""] = line.split("\t");
      return [path, { hash, ran: kind === "f" ? ran : null }];
    }));
    const changed = inputs.find((line) => !hasher.same(line, loaded));
    return changed === undefined ? { file, run: false, why: "nothing it reads changed" } : { file, run: true, why: `${changed.startsWith("n\t") ? "package " : ""}${changed.split("\t")[1]} changed` };
  });
}

// True when a file (or, if it is gone, the folder it was in) was touched after
// `since`: the test may have seen something else than what is there now.
function touchedSince(root: string, path: string, since: number): boolean {
  for (let full = join(root, path); full.startsWith(root); full = dirname(full)) {
    const info = look(full);
    if (info) return Math.max(info.mtimeMs, info.ctimeMs) >= since;
  }
  return true;
}

function filesOf(root: string, kind: string, path: string): string[] {
  if (kind === "n") return []; // installing packages in the middle of a run breaks more than this
  if (kind !== "q") return [path];
  try {
    return [path, ...readdirSync(join(root, path)).map((name) => join(path, name))];
  } catch {
    return [path];
  }
}

interface Input { kind: string; path: string; ran?: string }
const NEEDS_PROGRAMS = "u";

function inputsOfPrograms(root: string, programs: string | null, covered: ReadonlySet<string>, unseen: ReadonlyMap<string, string>): Input[] {
  if (programs === null) return [...unseen.values()].map((path) => ({ kind: NEEDS_PROGRAMS, path }));
  const known = unseen.has("*") ? [] : [...covered].filter((pid) => !unseen.has(pid));
  const read = readProgramTrace(programs, root, new Set(known));
  if (typeof read === "string") return [{ kind: "o", path: read }];
  return [{ kind: "v", path: ALL_ENV }, ...read.map(({ kind, path }) => ({ kind, path: kind === "n" ? path : relative(root, path) || "." }))];
}

// Turns a trace into the inputs to keep. A module becomes the functions that
// ran in it, or its whole content when that isn't known for certain. `programs`
// is the trace of system calls, if the test ran with one.
export function readTrace(root: string, trace: string, hasher: Hasher, programs: string | null = null): Input[] {
  const inputs: Input[] = [];
  const loadedBy = new Map<string, Map<string, boolean>>(); // file -> process -> had markers
  const ran = new Map<string, Map<string, Set<number>[]>>();
  const marks = new Set<number>();
  const words = new Set<string>();
  const databases = new Set<string>();
  const covered = new Set<string>();
  const unseen = new Map<string, string>();
  for (const line of new Set(trace.split("\n").filter(Boolean))) {
    const [kind = "", target = "", pid = "", rest = ""] = line.split("\t");
    if (kind === "p") covered.add(target);
    if (kind === "u") unseen.set(target, pid);
    if (kind === "p" || kind === "u") continue;
    const path = ["o", "s", "w", "r", "n"].includes(kind) ? target : relative(root, target) || ".";
    if (kind === "w") for (const word of target.split(",")) words.add(word);
    else if (kind === "q") databases.add(path);
    else if (kind === "m") {
      const loads = loadedBy.get(path) ?? new Map<string, boolean>();
      // Loaded twice, once without markers: then its branches aren't known.
      loadedBy.set(path, loads.set(pid, rest === "marked" && loads.get(pid) !== false));
    } else if (kind === "r") for (const mark of target.split(",")) marks.add(Number(mark));
    else if (kind === "x") {
      const reports = ran.get(path) ?? new Map<string, Set<number>[]>();
      // A process can load a file more than once; every load has to be known.
      reports.set(pid, [...(reports.get(pid) ?? []), ...(rest === "" ? [] : [new Set(rest.split(",").map(Number))])]);
      ran.set(path, reports);
    }
    else inputs.push({ kind, path });
  }
  if (unseen.size > 0) inputs.push(...inputsOfPrograms(root, programs, covered, unseen));
  for (const path of databases) inputs.push({ kind: "q", path, ran: words.has(EVERYTHING) ? EVERYTHING : [...words].sort().join(",") });
  const whole = new Set(inputs.filter(({ kind }) => kind === "c").map(({ path }) => path));
  const sourceRead = inputs.some(({ kind }) => kind === "s");
  for (const [path, pids] of loadedBy) {
    if (whole.has(path)) continue;
    const reports = [...pids].map(([pid, marked]) => ({ marks: marked ? marks : null, loads: ran.get(path)?.get(pid) ?? [] }));
    const module = sourceRead || reports.some(({ loads }) => loads.length === 0) ? null : hasher.module(path);
    const hash = hasher.hash("c", path);
    const scopes = module && new Set(reports.flatMap(({ marks: passed, loads }) => loads.flatMap((ends) => ranScopes(module, hash, { ends, marks: passed }))));
    inputs.push(scopes ? { kind: "f", path, ran: [...scopes].sort().join(",") } : { kind: "c", path });
  }
  return inputs.filter(({ kind }) => kind !== "s");
}

// Next to the record of a test that starts other programs: whether to follow
// those with strace ("follow"), or that the test doesn't pass that way ("alone").
// A second line says why there is no record, for --list.
type Programs = "follow" | "alone";
const programsPath = (options: Options, file: string): string => `${recordPath(options, file)}.programs`;

function programsOf(options: Options, file: string): Programs | null {
  const kept = contentOf(programsPath(options, file))?.toString("utf8").split("\n")[0];
  return kept === "follow" || kept === "alone" ? kept : null;
}

// The recorder's note of how long the processor worked, in milliseconds.
const BUSY = /^z\t(\d+)\n/gm;

function saveRecord(options: Options, file: string, tracePath: string, hasher: Hasher, runStart: number, ms: number): void {
  const target = recordPath(options, file);
  const programs = contentOf(`${tracePath}.programs`)?.toString("utf8") ?? null;
  const trace = contentOf(tracePath)?.toString("utf8") ?? "";
  const busyMs = [...trace.matchAll(BUSY)].reduce((sum, [, used]) => sum + Number(used), 0);
  const all = readTrace(options.root, trace.replaceAll(BUSY, ""), hasher, programs);
  const inputs = all.filter(({ kind }) => kind !== "v");
  const settings = all.filter(({ kind }) => kind === "v").map(({ path }) => path);
  const needsPrograms = inputs.some(({ kind }) => kind === NEEDS_PROGRAMS);
  const reason = inputs.find(({ kind }) => kind === "o" || kind === NEEDS_PROGRAMS)?.path;
  if (needsPrograms || programs !== null) writeFileSync(programsPath(options, file), `${programsOf(options, file) ?? "follow"}\n${reason ?? ""}`);
  const usable = inputs.some(({ path }) => path === file) && !needsPrograms && !inputs.some(({ kind }) => kind === "o") &&
    !inputs.some(({ kind, path }) => kind !== "e" && filesOf(options.root, kind, path).some((name) => touchedSince(options.root, name, runStart)));
  if (!usable) {
    rmSync(target, { force: true });
    return;
  }
  const env = new Set([...ALWAYS_ENV, ...settings, ...inputs.flatMap(({ kind, path }) => (kind === "c" || kind === "f" ? hasher.envNames(path) : []))]);
  const record: TestRecord = {
    version: RECORD_VERSION, at: runStart, ms, busyMs,
    inputs: [
      `b\tbase\t${hasher.hash("b", "base")}`,
      `c\t${file}\t${hasher.hash("c", file)}`, // first, so --list blames the test itself when it changed
      ...[...env].sort().map((name) => `v\t${name}\t${hasher.hash("v", name)}`),
      ...inputs.filter(({ path }) => path !== file).map(({ kind, path, ran }) =>
        `${kind}\t${path}\t${kind === "q" ? hasher.schemaHash(path, ran ?? "") : hasher.hash(kind === "f" ? "c" : kind, path)}${ran === undefined ? "" : `\t${ran}`}`),
    ],
  };
  writeFileSync(`${target}.${process.pid}`, JSON.stringify(record));
  renameSync(`${target}.${process.pid}`, target);
}

// The recorder as plain JavaScript: as .ts, every test process would first
// have to start Node's type stripper to load it.
export function buildPreload(cache: string): string {
  const source = ["sql-words", "package-paths"].reduce((text, name) => {
    const kept = keepScript(cache, name, readFileSync(join(HERE, `${name}.ts`), "utf8"));
    return text.replace(`"./${name}.ts"`, JSON.stringify(`./${kept}`));
  }, readFileSync(join(HERE, "trace-inputs.ts"), "utf8"));
  return pathToFileURL(join(cache, keepScript(cache, "trace-inputs", source))).href;
}

function keepScript(cache: string, name: string, source: string): string {
  const file = `${name}-${sha(source)}.mjs`;
  const path = join(cache, file);
  if (!existsSync(path)) {
    writeFileSync(`${path}.${process.pid}`, stripTypeScriptTypes(source));
    renameSync(`${path}.${process.pid}`, path);
  }
  return file;
}

// The arguments and environment that run one test file with the recorder on.
export function testProcess(options: Options, file: string, preload: string, tracePath: string, packages: string | null = null): { args: string[]; env: NodeJS.ProcessEnv } {
  return {
    // No V8 flags here: with any, Node can't use its own precompiled code.
    args: [`--import=${preload}`, "--test-reporter=spec", file],
    env: {
      ...process.env,
      NODE_COMPILE_CACHE: join(options.cache, "compiled"),
      FORUM_TRACE_ROOT: options.root, FORUM_TRACE_OUT: tracePath, FORUM_TRACE_STRIP: join(options.cache, STRIPPED),
      FORUM_TRACE_PACKAGES: packages ?? "",
    },
  };
}

interface Setup { preload: string; packages: string | null }

function runOne(options: Options, file: string, { preload, packages }: Setup, tracePath: string, follow: boolean): Promise<TestOutcome> {
  return new Promise((done) => {
    const started = performance.now();
    const { args, env } = testProcess(options, file, preload, tracePath, packages);
    const [program, all] = follow ? ["strace", [...STRACE, "-o", `${tracePath}.programs`, process.execPath, ...args]] : [process.execPath, args];
    const child = spawn(program, all, { cwd: options.root, stdio: ["ignore", "pipe", "pipe"], env });
    // strace also waits for a program the test left behind; the test itself doesn't.
    const limit = follow ? setTimeout(() => child.kill(), FOLLOW_LIMIT_MS) : undefined;
    const chunks: Buffer[] = [];
    child.stdout.on("data", (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on("data", (chunk: Buffer) => chunks.push(chunk));
    const finish = (passed: boolean, extra = ""): void => {
      clearTimeout(limit);
      done({ file, passed, ms: Math.round(performance.now() - started), output: Buffer.concat(chunks).toString("utf8") + extra });
    };
    child.on("error", (error) => finish(false, `\n${error.message}`));
    child.on("close", (code, signal) => finish(code === 0, signal ? `\nstopped by ${signal}` : ""));
  });
}

// Runs one test file and keeps what it learned. Following programs makes them
// slower, so a test that fails that way gets a normal run, and that one counts.
// A test that already has a record that holds gets a normal run too, and keeps it.
async function runAndRecord(options: Options, file: string, setup: Setup, tracePath: string, hasher: Hasher, runStart: number, follows: () => boolean): Promise<TestOutcome> {
  const starts = programsOf(options, file) === "follow";
  if (starts && choose(options, [file], hasher).every(({ run }) => !run)) {
    const again = await runOne(options, file, setup, tracePath, false);
    if (!again.passed) rmSync(recordPath(options, file), { force: true });
    return again;
  }
  const follow = starts && follows();
  let outcome = await runOne(options, file, setup, tracePath, follow);
  if (follow && !outcome.passed) {
    for (const path of [tracePath, `${tracePath}.programs`]) rmSync(path, { force: true });
    outcome = await runOne(options, file, setup, tracePath, false);
    if (outcome.passed) writeFileSync(programsPath(options, file), "alone");
  }
  if (outcome.passed) saveRecord(options, file, tracePath, hasher, runStart, outcome.ms);
  else rmSync(recordPath(options, file), { force: true });
  return outcome;
}

// Does this test mostly wait for a clock? Then it doesn't need a processor of
// its own. One that starts programs may keep them busy, so that never counts.
function mostlyWaits(options: Options, file: string): boolean {
  const record = readRecord(options, file);
  return record !== null && programsOf(options, file) === null && record.ms > WAITS_MS && record.busyMs < record.ms / 3;
}

export async function runTests(options: Options, files: readonly string[], hasher: Hasher, onDone: (outcome: TestOutcome) => void = () => undefined, jobs = availableParallelism()): Promise<TestOutcome[]> {
  for (const dir of ["records", STRIPPED, "compiled"]) mkdirSync(join(options.cache, dir), { recursive: true });
  const setup: Setup = { preload: buildPreload(options.cache), packages: hasher.bundles() };
  hasher.markModules(join(options.cache, STRIPPED));
  const traces = mkdtempSync(join(options.cache, "run-"));
  const runStart = Date.now();
  // Longest first, so a slow file doesn't start last and hold everyone up.
  const cost = new Map(files.map((file) => [file, readRecord(options, file)?.ms ?? Infinity]));
  const queue = [...files].sort((a, b) => (cost.get(b) ?? 0) - (cost.get(a) ?? 0) || a.localeCompare(b));
  const waiting = jobs > 1 ? queue.filter((file) => mostlyWaits(options, file)) : [];
  const working = queue.filter((file) => !waiting.includes(file));
  const outcomes: TestOutcome[] = [];
  let followable: boolean | null = null;
  const follows = (): boolean => (followable ??= canFollow());
  const worker = async (next: () => string | undefined): Promise<void> => {
    for (let file = next(); file !== undefined; file = next()) {
      const tracePath = join(traces, file.replaceAll(sep, "+"));
      const outcome = await runAndRecord(options, file, setup, tracePath, hasher, runStart, follows);
      outcomes.push(outcome);
      onDone(outcome);
    }
  };
  try {
    // One lane on top for the tests that wait, or they'd each hold up a processor.
    await Promise.all([
      worker(() => waiting.shift()),
      ...Array.from({ length: Math.max(1, Math.min(jobs, files.length)) }, () => worker(() => working.shift() ?? waiting.shift())),
    ]);
  } finally {
    rmSync(traces, { recursive: true, force: true });
  }
  return outcomes;
}

async function main(argv: readonly string[]): Promise<number> {
  const value = (flag: string): string | undefined => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
  const base = defaultOptions(value("--root") === undefined ? undefined : resolve(value("--root") ?? "."));
  const options = { ...base, cache: resolve(value("--cache") ?? base.cache) };
  const started = performance.now();
  const hasher = new Hasher(options);
  const files = findTests(options.root);
  if (files.length === 0) {
    process.stderr.write("affected-tests: found no test files, which can't be right\n");
    return 1;
  }
  const choices = argv.includes("--all") ? files.map((file) => ({ file, run: true, why: "--all" })) : choose(options, files, hasher);
  const selected = choices.filter((choice) => choice.run);
  if (argv.includes("--list")) {
    for (const { file, why } of selected) process.stdout.write(`${file}  (${why})\n`);
    process.stdout.write(`${selected.length} of ${files.length} test files would run\n`);
    return 0;
  }
  const outcomes = await runTests(options, selected.map(({ file }) => file), hasher, (outcome) => {
    if (!outcome.passed) process.stdout.write(`\n✖ ${outcome.file}\n${outcome.output}\n`);
  });
  const failed = outcomes.filter((outcome) => !outcome.passed).map(({ file }) => file).sort();
  const seconds = Math.round((performance.now() - started) / 100) / 10;
  const json = value("--json");
  if (json) writeFileSync(json, JSON.stringify({ seconds, total: files.length, ran: selected, failed, ms: Object.fromEntries(outcomes.map(({ file, ms }) => [file, ms])) }));
  process.stdout.write(`affected-tests: ran ${selected.length} of ${files.length} test files in ${seconds} s, ${failed.length} failed` +
    `${selected.length < files.length ? ` (${files.length - selected.length} skipped: nothing they read changed since they passed)` : ""}\n`);
  for (const file of failed) process.stdout.write(`  ${file}\n`);
  return failed.length > 0 ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
