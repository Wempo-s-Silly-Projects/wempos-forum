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
//   node scripts/affected-tests.js            run what changed, skip the rest
//   node scripts/affected-tests.js --all      run every test file
//   node scripts/affected-tests.js --list     say what would run, and why
//   node scripts/affected-tests.js --root DIR --cache DIR --json FILE
//
// How it knows: while a test file runs, scripts/trace-inputs.js writes down
// every repo file it imports, reads, lists or checks for. When the file passes,
// that list is kept with a hash of each entry. Next time, a test whose whole
// list still has the same hashes would run the same code on the same data, so
// it is skipped. Anything else runs: a changed input, a new test, a test that
// failed last time, a record older than a day (some tests look at the calendar).
// With no records it runs everything.
//
// A test that starts git, a shell script or another program runs under strace
// from its second time on, which adds every path those looked at
// (scripts/program-trace.js). Without strace such a test always runs.
//
// Code counts function by function: the list says which functions of a module
// the test ran. An edit inside a function or branch it never entered, or a new helper
// that nothing it ran mentions, doesn't bring it back
// (scripts/function-prints.js). A file read as text counts whole. Migrations
// count table by table (scripts/schema-prints.js).
//
// Where package.json has a "test:server" script, that run is part of it too: the
// suite once more with FORUM_TEST_RUNTIME=server, on what a self-hosted forum is
// made of. It has records of its own. A test that passed, and loads nothing that
// asks for that setting, would do the very same thing again, so it runs once.
//
// Nobody has to declare inputs.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, globSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { bundlePackages, shippedOf } from "./test-packages.js";
import { installed } from "./lock-prints.js";
import { importsReached, runsNothing, markBranches, printOf, ranScopes, readModule } from "./function-prints.js";
import { printOfSchema, readSchema } from "./schema-prints.js";
import { canFollow, readProgramTrace, STRACE } from "./program-trace.js";
import { EVERYTHING } from "./sql-words.js";

const HERE = dirname(fileURLToPath(import.meta.url));
const RECORD_VERSION = 7;
// What is kept of a cut-up module belongs to this version of the cutter:
// another one numbers the branches differently.
const CUTTER = createHash("sha256").update(readFileSync(join(HERE, "function-prints.js"))).digest("hex").slice(0, 12);
const MODULES = `modules-${CUTTER}`;
const MARKED = `marked-${CUTTER}`;
const SCHEMA_READER = createHash("sha256").update(readFileSync(join(HERE, "schema-prints.js"))).digest("hex").slice(0, 12);
const MODULE = /\.m?js$/;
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
const RUNTIME = "FORUM_TEST_RUNTIME";
// No test here takes a minute. One that's still going after this never ends.
const LIMIT_MS = 5 * 60 * 1000;
const LEFT_BEHIND_MS = 1000;
// Below this, waiting isn't worth a lane of its own.
const WAITS_MS = 1000;
const SHELL_ENV_USE = /\$\{?([A-Za-z_]\w*)/g;
// Every way to get at the environment. More of these than names means some code
// takes all of it, or picks from it by a name made up on the way.
const ANY_ENV_USE = /\bprocess(?:\s*\??\.\s*env\b|\s*(?:\?\.)?\s*\[)|\benv\b[^;{}]*\}\s*(?:=\s*process\b|from\s*["'](?:node:)?process["'])/g;
const ENV_USE = /\bprocess\.env(?:\.([A-Za-z_]\w*)|\[\s*["']([A-Za-z_]\w*)["']\s*\])/g;

const sha = (data) => createHash("sha256").update(data).digest("hex").slice(0, 24);

export function defaultOptions(root = resolve(HERE, "..")) {
  return { root, cache: join(root, "node_modules", ".cache", "forum-tests") };
}

// What is at a path right now; null when nothing is or can be there (tests
// also ask for paths no file system allows).
function look(path) {
  return unless(["ENOENT", "ENOTDIR", "ENAMETOOLONG", "ELOOP"], () => lstatSync(path));
}

// A file's content; null when there is no file there. Reading straight away,
// rather than looking first, leaves no moment for the file to change between.
function contentOf(path) {
  return unless(["ENOENT", "ENOTDIR", "ENAMETOOLONG", "ELOOP", "EISDIR"], () => readFileSync(path));
}

// Where a symbolic link points; null when it isn't one.
function linkTarget(path) {
  return unless(["ENOENT", "ENOTDIR", "ENAMETOOLONG", "ELOOP", "EINVAL"], () => readlinkSync(path));
}

function unless(codes, ask) {
  try {
    return ask();
  } catch (error) {
    if (codes.includes(String(Reflect.get(Object(error), "code")))) return null;
    throw error;
  }
}

export function findTests(root) {
  const exclude = (entry) => SKIPPED_DIRS.has(entry.split(sep).at(-1) ?? "");
  return [...new Set(globSync(TEST_PATTERNS, { cwd: root, exclude }))].sort();
}

// Hashes one entry of an input list. Results are kept for the whole run, so a
// file edited while the tests run is recorded as it was, and runs again.
export class Hasher {
  root;
  #known = new Map();
  #env = new Map();
  #modules = new Map();
  #aliases;
  #kept;
  #cache;
  #installed;
  #settings;

  // Parsed files are kept in `cache` by content, both to save time and to
  // know later what a file looked like when a test last passed.
  constructor({ root, cache, runtime }) {
    this.root = root;
    this.#settings = runtime === undefined ? process.env : { ...process.env, [RUNTIME]: runtime };
    this.#cache = cache;
    this.#installed = installed(root);
    this.#kept = join(cache, MODULES);
    mkdirSync(this.#kept, { recursive: true });
    const imports = readPackage(root).imports ?? {};
    this.#aliases = Object.entries(imports).flatMap(([from, to]) => {
      const file = typeof to === "string" ? to : Reflect.get(Object(to), "default");
      return typeof file === "string" ? [[from, file]] : [];
    });
  }

  // A source file taken apart; null when it can't be.
  module(path) {
    const known = this.#modules.get(path);
    if (known !== undefined) return known;
    const hash = this.hash("c", path);
    const module = this.keptModule(hash) ?? this.#parse(path, hash);
    this.#modules.set(path, module);
    return module;
  }

  // The same for content seen before; null when it wasn't, or no longer is.
  keptModule(hash) {
    try {
      return JSON.parse(readFileSync(join(this.#kept, `${hash}.json`), "utf8"));
    } catch {
      return null;
    }
  }

  #parse(path, hash) {
    const source = contentOf(join(this.root, path));
    // Edited since it was hashed, or a link: nothing here would match the hash.
    if (source === null || sha(source) !== hash) return null;
    const module = MODULE.test(path) ? readModule(source.toString("utf8")) : null;
    if (module !== null) {
      const file = join(this.#kept, `${hash}.json`);
      writeFileSync(`${file}.${process.pid}`, JSON.stringify(module));
      renameSync(`${file}.${process.pid}`, file);
    }
    return module;
  }

  // Puts a copy of every module, with a marker in each branch, where the
  // recorder looks for it. Only files that changed cost anything.
  markModules(folder) {
    const files = this.#modulePaths();
    for (const path of files) {
      const source = contentOf(join(this.root, path));
      if (source === null || sha(source) !== this.hash("c", path)) continue;
      const target = join(folder, `${createHash("sha256").update(source).digest("hex")}.js`);
      if (existsSync(target)) continue;
      const module = this.module(path);
      if (module === null) continue;
      writeFileSync(`${target}.${process.pid}`, markBranches(source.toString("utf8"), module, sha(source)));
      renameSync(`${target}.${process.pid}`, target);
    }
  }

  // Each package the forum ships as one file (scripts/test-packages.js).
  #bundles;
  bundles() {
    const key = sha([process.version, this.#installed.text, readFileSync(join(HERE, "test-packages.js"), "utf8")].join("\0"));
    return this.#bundles === undefined ? (this.#bundles = bundlePackages(this.root, this.#cache, key, this.#packages())) : this.#bundles;
  }

  // What a package holds: by the lockfile, or for the bundles by what is in them.
  #packagePrint(name) {
    const { text, lock } = this.#installed;
    if (name.startsWith("?")) return lock?.anywhere(name.slice(1)) ?? sha(text);
    if (name !== "@bundles") return (name === "*" || !lock ? null : lock.print(name) ?? lock.anywhere(name)) ?? sha(text);
    const map = this.bundles();
    if (map === null) return "none";
    const folder = dirname(map);
    const names = Object.keys(JSON.parse(readFileSync(map, "utf8")));
    return sha([...names, ...readdirSync(folder).sort().filter((file) => file !== basename(map)).map((file) => `${file}\0${readFileSync(join(folder, file), "utf8")}`)].join("\0\0"));
  }

  // The packages the repo's own modules import.
  #packages() {
    const files = this.#modulePaths();
    return shippedOf(this.root, files.flatMap((path) => this.module(path)?.names.map(({ from }) => from) ?? []));
  }

  #modulePaths() {
    return this.#tree(this.root).filter((path) => MODULE.test(path) && !path.includes("/vendor/"));
  }

  // The repo file an import means; null for packages and anything unclear.
  resolve(specifier, importer) {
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
  same(line, loaded) {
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
  #schema;
  schemaHash(folder, words) {
    const schema = this.#schema === undefined ? (this.#schema = this.#readSchema(folder)) : this.#schema;
    const key = `q\t${folder}\t${words}`;
    const known = this.#known.get(key);
    if (known !== undefined) return known;
    const value = schema === null ? `unreadable ${Math.random()}` : printOfSchema(schema, words.split(","));
    this.#known.set(key, value);
    return value;
  }

  #readSchema(folder) {
    const full = join(this.root, folder);
    if (!look(full)?.isDirectory()) return null;
    const names = this.#entries(full);
    const file = join(this.#kept, `schema-${SCHEMA_READER}-${sha(names.map((name) => `${name} ${this.hash("c", join(folder, name))}`).join("\n"))}.json`);
    try {
      return JSON.parse(readFileSync(file, "utf8"));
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
  #dataRead(path, hash, loaded) {
    const data = this.keptModule(hash)?.data ?? [];
    if (data.length === 0) return data;
    let takers = 0;
    const read = new Set();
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

  #reachedBy = new Map();
  #reached(path, { hash, ran }) {
    if (ran === null) return null;
    const key = `${path}\t${hash}\t${ran}`;
    const known = this.#reachedBy.get(key);
    if (known !== undefined) return known;
    const module = this.keptModule(hash);
    const reached = module && importsReached(module, [...ran.split(",").filter(Boolean), ...this.#onLoad(module, path)]);
    this.#reachedBy.set(key, reached);
    return reached;
  }

  #taken = new Map();
  #namesTaken(file, target) {
    let byFile = this.#taken.get(file);
    if (byFile === undefined) {
      byFile = new Map();
      const names = MODULE.test(file) && !file.includes("/vendor/") ? this.module(file)?.names ?? [] : [];
      for (const name of names) {
        const source = this.resolve(name.from, file);
        if (source !== null) byFile.set(source, [...byFile.get(source) ?? [], name]);
      }
      this.#taken.set(file, byFile);
    }
    return byFile.get(target) ?? [];
  }

  #samePrint(path, hash, ran, data) {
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
  #onLoad(module, path) {
    return Object.keys(module.needs).filter((id) => !module.needs[id]?.every((need) => this.#holds(need, path)));
  }

  #holds({ from, name, call }, path, asking = []) {
    const file = this.resolve(from, path);
    // In a circle of imports, the other module may not be loaded yet.
    if (file === null || asking.includes(file) || this.#reaches(file, path)) return false;
    const text = this.module(file)?.texts[name];
    const fits = text !== undefined && (call === false ? text.call === false : text.call !== false && call >= text.call);
    return fits && text.needs.every((need) => this.#holds(need, file, [...asking, path]));
  }

  // Whether loading a file does nothing, down through all it imports. What was
  // loaded anyway may do something; `loaded` is empty when that doesn't count.
  #quiet(file, loaded, asking = []) {
    const module = asking.includes(file) ? null : this.module(file);
    return module !== null && !module.exports.includes("*") && runsNothing(module) && this.#onLoad(module, file).length === 0 && module.imports.every((from) => {
      const next = this.resolve(from, file);
      return next !== null && (loaded.has(next) || this.#quiet(next, loaded, [...asking, file]));
    });
  }

  // What an edit did to a module's imports and exports: the files it imports
  // on top, whether it exports other names, and which are gone. Null when it did anything that could
  // reach a test whatever functions it ran.
  #changes = new Map();
  #change(path, hash) {
    const key = `${path}\t${hash}`;
    const known = this.#changes.get(key);
    if (known !== undefined) return known;
    const change = this.#compare(path, this.keptModule(hash), this.module(path));
    this.#changes.set(key, change);
    return change;
  }

  #compare(path, before, now) {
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

  #reaches(from, target) {
    const seen = new Set();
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

  #holdsWhole(file, target) {
    if (!MODULE.test(file) || file.includes("/vendor/")) return false;
    const key = `w\t${file}\t${target}`;
    const known = this.#known.get(key);
    if (known !== undefined) return known === "yes";
    const whole = this.module(file)?.whole ?? ["*"];
    const holds = whole.some((from) => from === "*" || this.resolve(from, file) === target);
    this.#known.set(key, holds ? "yes" : "no");
    return holds;
  }

  hash(kind, path) {
    const key = `${kind}\t${path}`;
    const known = this.#known.get(key);
    if (known !== undefined) return known;
    const value = this.#compute(kind, path);
    this.#known.set(key, value);
    return value;
  }

  // The environment variables a file's code asks for by name.
  envNames(path) {
    const known = this.#env.get(path);
    if (known) return known;
    let names = [];
    try {
      const use = MODULE.test(path) ? ENV_USE : /\.(?:ba)?sh$/.test(path) ? SHELL_ENV_USE : null;
      const text = use ? readFileSync(join(this.root, path), "utf8") : "";
      if (use) names = [...text.matchAll(use)].map((m) => m[1] ?? m[2] ?? "");
      if (use === ENV_USE && (text.match(ANY_ENV_USE) ?? []).length > names.length) names.push(ALL_ENV);
      // However it is asked for: this one decides whether there is a self-hosted run.
      if (text.includes(RUNTIME)) names.push(RUNTIME);
    } catch { /* missing file or folder: no names in it */ }
    this.#env.set(path, names);
    return names;
  }

  #compute(kind, path) {
    if (kind === "b") return baseKey(this.root, this.#installed);
    if (kind === "n") return this.#packagePrint(path);
    if (kind === "v" && path === ALL_ENV) {
      return sha(JSON.stringify(Object.entries(this.#settings).filter(([name]) => !SESSION_ENV.test(name)).sort(([a], [b]) => (a < b ? -1 : 1))));
    }
    if (kind === "v") return this.#settings[path] === undefined ? "unset" : sha(this.#settings[path]);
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

  #entries(dir) {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => !SKIPPED_DIRS.has(entry.name))
      .map((entry) => `${entry.name}${entry.isDirectory() ? "/" : ""}`).sort();
  }

  #tree(dir) {
    return this.#entries(dir).flatMap((name) => (name.endsWith("/") ? [name, ...this.#tree(join(dir, name)).map((below) => name + below)] : [name]));
  }
}

function readPackage(root) {
  const text = contentOf(join(root, "package.json"));
  return text === null ? {} : JSON.parse(text.toString("utf8"));
}

// Files that steer how Node finds modules without a test ever opening them: a
// package.json or node_modules in a folder below the root.
function nestedPackages(root, below = "") {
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
export function baseKey(root, { text, lock } = installed(root)) {
  const optional = (path) => { try { return readFileSync(path, "utf8"); } catch { return "missing"; } };
  const pkg = readPackage(root);
  return sha(JSON.stringify([
    process.version, process.platform, process.arch, pkg.type, pkg.imports, pkg.exports, nestedPackages(root),
    // Which packages there are; what is in one counts for who uses it. These
    // scripts use acorn.
    lock === null ? [text, optional(join(root, "pnpm-lock.yaml"))] : [lock.settings, lock.names, lock.print("acorn")],
    optional(join(HERE, "trace-inputs.js")), optional(join(HERE, "function-prints.js")), optional(join(HERE, "schema-prints.js")), optional(join(HERE, "sql-words.js")), optional(join(HERE, "program-trace.js")), optional(join(HERE, "test-packages.js")), optional(join(HERE, "lock-prints.js")), optional(join(HERE, "package-paths.js")), optional(fileURLToPath(import.meta.url)),
  ]));
}

const recordsOf = ({ cache, runtime }) => join(cache, runtime === undefined ? "records" : `records-${runtime}`);
const recordPath = (options, file) => join(recordsOf(options), `${file.replaceAll(sep, "+")}.json`);

function readRecord(options, file) {
  try {
    const record = JSON.parse(readFileSync(recordPath(options, file), "utf8"));
    return record.version === RECORD_VERSION && Array.isArray(record.inputs) ? record : null;
  } catch {
    return null; // none yet, or damaged: the test runs
  }
}

export function choose(options, files, hasher, now = Date.now()) {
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
function touchedSince(root, path, since) {
  for (let full = join(root, path); full.startsWith(root); full = dirname(full)) {
    const info = look(full);
    if (info) return Math.max(info.mtimeMs, info.ctimeMs) >= since;
  }
  return true;
}

// The same for whether something is there at all, which an edit doesn't change.
function cameOrWent(root, path, since) {
  const info = look(join(root, path));
  return info ? info.birthtimeMs >= since : touchedSince(root, path, since);
}

function filesOf(root, kind, path) {
  if (kind === "n") return []; // installing packages in the middle of a run breaks more than this
  if (kind !== "q") return [path];
  try {
    return [path, ...readdirSync(join(root, path)).map((name) => join(path, name))];
  } catch {
    return [path];
  }
}

const NEEDS_PROGRAMS = "u";

function inputsOfPrograms(root, programs, covered, unseen) {
  if (programs === null) return [...unseen.values()].map((path) => ({ kind: NEEDS_PROGRAMS, path }));
  const known = unseen.has("*") ? [] : [...covered].filter((pid) => !unseen.has(pid));
  const read = readProgramTrace(programs, root, new Set(known));
  if (typeof read === "string") return [{ kind: "o", path: read }];
  return [{ kind: "v", path: ALL_ENV }, ...read.map(({ kind, path }) => ({ kind, path: kind === "n" ? path : relative(root, path) || "." }))];
}

// Turns a trace into the inputs to keep. A module becomes the functions that
// ran in it, or its whole content when that isn't known for certain. `programs`
// is the trace of system calls, if the test ran with one.
export function readTrace(root, trace, hasher, programs = null) {
  const inputs = [];
  const loadedBy = new Map(); // file -> process -> had markers
  const ran = new Map();
  const marks = new Set();
  const words = new Set();
  const databases = new Set();
  const covered = new Set();
  const unseen = new Map();
  for (const line of new Set(trace.split("\n").filter(Boolean))) {
    const [kind = "", target = "", pid = "", rest = ""] = line.split("\t");
    if (kind === "p") covered.add(target);
    if (kind === "u") unseen.set(target, pid);
    if (kind === "p" || kind === "u") continue;
    const path = ["o", "s", "w", "r", "n"].includes(kind) ? target : relative(root, target) || ".";
    if (kind === "w") for (const word of target.split(",")) words.add(word);
    else if (kind === "q") databases.add(path);
    else if (kind === "m") {
      const loads = loadedBy.get(path) ?? new Map();
      // Loaded twice, once without markers: then its branches aren't known.
      loadedBy.set(path, loads.set(pid, rest === "marked" && loads.get(pid) !== false));
    } else if (kind === "r") for (const mark of target.split(",")) marks.add(Number(mark));
    else if (kind === "x") {
      const reports = ran.get(path) ?? new Map();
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

// Next to the record of a test that may start other programs: whether to follow
// those with strace ("follow"), that the test doesn't pass that way ("alone"),
// or that it turned out to start none ("none"). A second line says why there is
// no record, for --list.
const programsPath = ({ cache }, file) => `${recordPath({ cache }, file)}.programs`;

function programsOf(options, file) {
  const kept = contentOf(programsPath(options, file))?.toString("utf8").split("\n")[0];
  return kept === "follow" || kept === "alone" ? kept : null;
}

// Miniflare starts workerd, Cloudflare's engine.
const STARTS_PROGRAMS = /["'](?:node:)?child_process["']|\bminiflare\b/i;
const NEXT_TO_IT = /(?:from|import)\s*\(?\s*["'](\.\.?\/[^"']+)["']/g;

// Before a test's first run: could it start a program? Its own code or
// something it imports says so. Only a guess, to save the second run that
// finding out would take: the run itself tells what is true.
function mayStartPrograms(root, file) {
  const seen = new Set([join(root, file)]);
  for (const path of seen) {
    const text = contentOf(path)?.toString("utf8") ?? "";
    if (STARTS_PROGRAMS.test(text)) return true;
    for (const [, specifier] of text.matchAll(NEXT_TO_IT)) seen.add(join(dirname(path), specifier));
  }
  return false;
}

// The recorder's note of how long the processor worked, in milliseconds.
const BUSY = /^z\t(\d+)\n/gm;

function saveRecord(options, file, tracePath, hasher, runStart, ms) {
  const target = recordPath(options, file);
  const programs = contentOf(`${tracePath}.programs`)?.toString("utf8") ?? null;
  const trace = contentOf(tracePath)?.toString("utf8") ?? "";
  const busyMs = [...trace.matchAll(BUSY)].reduce((sum, [, used]) => sum + Number(used), 0);
  const all = readTrace(options.root, trace.replaceAll(BUSY, ""), hasher, programs);
  const inputs = all.filter(({ kind }) => kind !== "v");
  const settings = all.filter(({ kind }) => kind === "v").map(({ path }) => path);
  const needsPrograms = inputs.some(({ kind }) => kind === NEEDS_PROGRAMS);
  const reason = inputs.find(({ kind }) => kind === "o" || kind === NEEDS_PROGRAMS)?.path;
  if (needsPrograms || programs !== null) {
    const known = programsOf(options, file);
    const startedAny = known !== null || needsPrograms || readTrace(options.root, trace.replaceAll(BUSY, ""), hasher).some(({ kind }) => kind === NEEDS_PROGRAMS);
    writeFileSync(programsPath(options, file), `${known ?? (startedAny ? "follow" : "none")}\n${reason ?? ""}`);
  }
  const usable = inputs.some(({ path }) => path === file) && !needsPrograms && !inputs.some(({ kind }) => kind === "o") &&
    !inputs.some(({ kind, path }) => (kind === "e" ? cameOrWent(options.root, path, runStart)
      : filesOf(options.root, kind, path).some((name) => touchedSince(options.root, name, runStart))));
  if (!usable) {
    rmSync(target, { force: true });
    return;
  }
  const env = new Set([...ALWAYS_ENV, ...settings, ...inputs.flatMap(({ kind, path }) => (kind === "c" || kind === "f" ? hasher.envNames(path) : []))]);
  const record = {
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

// The recorder, copied under a name that says what is in it, so that editing
// it in the middle of a run changes nothing.
export function buildPreload(cache) {
  const source = ["sql-words", "package-paths"].reduce((text, name) => {
    const kept = keepScript(cache, name, readFileSync(join(HERE, `${name}.js`), "utf8"));
    return text.replace(`"./${name}.js"`, JSON.stringify(`./${kept}`));
  }, readFileSync(join(HERE, "trace-inputs.js"), "utf8"));
  return pathToFileURL(join(cache, keepScript(cache, "trace-inputs", source))).href;
}

function keepScript(cache, name, source) {
  const file = `${name}-${sha(source)}.mjs`;
  const path = join(cache, file);
  if (!existsSync(path)) {
    writeFileSync(`${path}.${process.pid}`, source);
    renameSync(`${path}.${process.pid}`, path);
  }
  return file;
}

// The arguments and environment that run one test file with the recorder on.
export function testProcess(options, file, preload, tracePath, packages = null) {
  return {
    // No V8 flags here: with any, Node can't use its own precompiled code.
    args: [`--import=${preload}`, "--test-reporter=spec", file],
    env: {
      ...process.env,
      ...(options.runtime === undefined ? {} : { [RUNTIME]: options.runtime }),
      NODE_COMPILE_CACHE: join(options.cache, "compiled"),
      FORUM_TRACE_ROOT: options.root, FORUM_TRACE_OUT: tracePath, FORUM_TRACE_MARKED: join(options.cache, MARKED),
      FORUM_TRACE_PACKAGES: packages ?? "",
    },
  };
}

/**
 * Stops a test's program when it never ends, such as after a change that made
 * a loop endless. Resolves with { output, passed }.
 */
export function finished(child, limitMs = LIMIT_MS) {
  return new Promise((done, fail) => {
    const chunks = [];
    let late = false;
    const limit = setTimeout(() => {
      late = true;
      child.kill("SIGTERM"); // strace takes the test along
      // A program the test left behind would keep the output open.
      setTimeout(() => {
        child.kill("SIGKILL");
        child.stdout.destroy();
        child.stderr.destroy();
      }, LEFT_BEHIND_MS).unref();
    }, limitMs);
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    child.stderr.on("data", (chunk) => chunks.push(chunk));
    child.on("error", (error) => { clearTimeout(limit); fail(error); });
    child.on("close", (code, signal) => {
      clearTimeout(limit);
      const note = late ? `\nstopped: it was still going after ${limitMs / 1000} seconds` : signal ? `\nstopped by ${signal}` : "";
      done({ output: Buffer.concat(chunks).toString("utf8") + note, passed: code === 0 && !late });
    });
  });
}

function runOne(options, file, { preload, packages }, tracePath, follow) {
  const started = performance.now();
  const { args, env } = testProcess(options, file, preload, tracePath, packages);
  const [program, all] = follow ? ["strace", [...STRACE, "-o", `${tracePath}.programs`, process.execPath, ...args]] : [process.execPath, args];
  const result = (passed, output) => ({ file, passed, ms: Math.round(performance.now() - started), output });
  // strace also waits for a program the test left behind; the test itself doesn't.
  return finished(spawn(program, all, { cwd: options.root, stdio: ["ignore", "pipe", "pipe"], env }), options.limitMs)
    .then(({ output, passed }) => result(passed, output), (error) => result(false, `\n${error.message}`));
}

// Runs one test file and keeps what it learned. Following programs makes them
// slower, so a test that fails that way gets a normal run, and that one counts.
// A test that already has a record that holds gets a normal run too, and keeps it.
async function runAndRecord(options, file, setup, tracePath, hasher, runStart, follows) {
  const isNew = contentOf(programsPath(options, file)) === null && readRecord(options, file) === null;
  const starts = isNew ? mayStartPrograms(options.root, file) : programsOf(options, file) === "follow";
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
function mostlyWaits(options, file) {
  const record = readRecord(options, file);
  return record !== null && programsOf(options, file) === null && record.ms > WAITS_MS && record.busyMs < record.ms / 3;
}

/** The runs that make up the whole check: the normal one, and the self-hosted one where there is one. */
export function runsOf(options) {
  const hosted = readPackage(options.root).scripts?.["test:server"] === undefined ? [] : [{ ...options, runtime: "server" }];
  return [options, ...hosted].map((own) => ({ options: own, hasher: new Hasher(own) }));
}

// Whether the self-hosted run of a test would be its normal run once more,
// going by the last time that one passed; null when there is no telling.
function isTheSameThere(options, file) {
  const record = readRecord(options, file);
  return record === null ? null : !record.inputs.some((line) => line.startsWith(`v\t${RUNTIME}\t`));
}

const labelOf = ({ options, file }) => (options.runtime === undefined ? file : `${file} (${options.runtime})`);

// What to run, as jobs ({ options, hasher, file, why }). A test's other run
// waits for its normal one, which may show that there is no need. One that was
// needed last time doesn't wait: two long runs in a row would hold everyone up.
export function plan(runs, files, all = false) {
  const chosen = runs.map(({ options, hasher }) =>
    (all ? files.map((file) => ({ file, run: true, why: "--all" })) : choose(options, files, hasher)).map((choice) => ({ ...choice, options, hasher })));
  const [normal = [], ...others] = chosen;
  const isDone = new Set(normal.filter(({ run }) => !run).map(({ file }) => file));
  const wanted = others.flat().filter(({ run }) => run);
  const differed = wanted.filter(({ file }) => isTheSameThere(runs[0].options, file) === false);
  const later = wanted.filter((job) => !isDone.has(job.file) && !differed.includes(job));
  return {
    now: [...normal.filter(({ run }) => run), ...differed],
    after: ({ options, file }) => (options === runs[0].options ? later.filter((job) => job.file === file && !isTheSameThere(options, file)) : []),
  };
}

// Hands out jobs, longest first, so a slow file doesn't start last and hold
// everyone up. `next` waits while a running job may still bring another one.
function makeQueue(jobs) {
  const costOf = ({ options, file }) => (readRecord(options, file) ?? readRecord({ cache: options.cache }, file))?.ms ?? Infinity;
  const queue = [];
  const sleepers = [];
  let open = 0;
  const wake = () => { for (const sleeper of sleepers.splice(0)) sleeper(); };
  const add = (more) => {
    open += more.length;
    queue.push(...more.map((job) => ({ ...job, cost: costOf(job), waits: mostlyWaits(job.options, job.file) })));
    queue.sort((a, b) => (a.cost === b.cost ? a.file.localeCompare(b.file) : b.cost - a.cost));
    wake();
  };
  const next = async (waitersOnly) => {
    for (;;) {
      const at = waitersOnly ? queue.findIndex(({ waits }) => waits) : Math.max(queue.findIndex(({ waits }) => !waits), queue.length > 0 ? 0 : -1);
      if (at >= 0) return queue.splice(at, 1)[0];
      if (open === 0) return undefined;
      await new Promise((resolve) => { sleepers.push(resolve); });
    }
  };
  add(jobs);
  return { add, next, close: () => { open -= 1; wake(); } };
}

/** Runs jobs side by side. `after(job)` gives the jobs that turn out to be needed once it's done. */
export async function runJobs(runs, { now, after }, onDone = () => undefined, lanes = availableParallelism()) {
  const [{ options, hasher }] = runs;
  for (const dir of [...runs.map((run) => recordsOf(run.options)), join(options.cache, MARKED), join(options.cache, "compiled")]) mkdirSync(dir, { recursive: true });
  const setup = { preload: buildPreload(options.cache), packages: hasher.bundles() };
  hasher.markModules(join(options.cache, MARKED));
  const traces = mkdtempSync(join(options.cache, "run-"));
  const runStart = Date.now();
  const queue = makeQueue(now);
  const outcomes = [];
  let followable = null;
  const follows = () => (followable ??= canFollow());
  const lane = async (waitersOnly) => {
    for (let job = await queue.next(waitersOnly); job !== undefined; job = await queue.next(waitersOnly)) {
      const label = labelOf(job);
      const tracePath = join(traces, label.replaceAll(sep, "+"));
      const outcome = { ...await runAndRecord(job.options, job.file, setup, tracePath, job.hasher, runStart, follows), label };
      outcomes.push(outcome);
      onDone(outcome);
      queue.add(after(job));
      queue.close();
    }
  };
  try {
    // One lane on top for the tests that wait, or they'd each hold up a processor.
    await Promise.all([...(lanes > 1 ? [lane(true)] : []), ...Array.from({ length: lanes }, () => lane(false))]);
  } finally {
    rmSync(traces, { recursive: true, force: true });
  }
  return outcomes;
}

export function runTests(options, files, hasher, onDone, lanes) {
  const jobs = files.map((file) => ({ options, hasher, file }));
  return runJobs([{ options, hasher }], { now: jobs, after: () => [] }, onDone, lanes);
}

async function main(argv) {
  const value = (flag) => (argv.includes(flag) ? argv[argv.indexOf(flag) + 1] : undefined);
  const base = defaultOptions(value("--root") === undefined ? undefined : resolve(value("--root") ?? "."));
  const options = { ...base, cache: resolve(value("--cache") ?? base.cache) };
  const started = performance.now();
  const files = findTests(options.root);
  if (files.length === 0) {
    process.stderr.write("affected-tests: found no test files, which can't be right\n");
    return 1;
  }
  const runs = runsOf(options);
  const planned = plan(runs, files, argv.includes("--all"));
  const selected = new Set(planned.now.map(({ file }) => file)).size;
  if (argv.includes("--list")) {
    for (const job of planned.now) process.stdout.write(`${labelOf(job)}  (${job.why})\n`);
    process.stdout.write(`${selected} of ${files.length} test files would run\n`);
    return 0;
  }
  const outcomes = await runJobs(runs, planned, (outcome) => {
    if (!outcome.passed) process.stdout.write(`\n✖ ${outcome.label}\n${outcome.output}\n`);
  });
  const failed = outcomes.filter((outcome) => !outcome.passed).map(({ label }) => label).sort();
  const seconds = Math.round((performance.now() - started) / 100) / 10;
  const twice = outcomes.length - new Set(outcomes.map(({ file }) => file)).size;
  const json = value("--json");
  if (json) writeFileSync(json, JSON.stringify({ seconds, total: files.length, ran: planned.now.map(({ file, why }) => ({ file, why })), failed, ms: Object.fromEntries(outcomes.map(({ label, ms }) => [label, ms])) }));
  process.stdout.write(`affected-tests: ran ${selected} of ${files.length} test files${twice > 0 ? ` (${twice} of them self-hosted too)` : ""} in ${seconds} s, ${failed.length} failed` +
    `${selected < files.length ? ` (${files.length - selected} skipped: nothing they read changed since they passed)` : ""}\n`);
  for (const label of failed) process.stdout.write(`  ${label}\n`);
  return failed.length > 0 ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = await main(process.argv.slice(2));
}
