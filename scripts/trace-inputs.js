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

// Writes down every repo file a test process looks at, so
// scripts/affected-tests.js can tell which tests a change can reach. It is
// loaded with --import before the test file and never changes what a test
// sees: imports are recorded in a module load hook, reads by wrapping node:fs.
//
// A line is "<kind>\t<absolute path>":
//   c  the file's content (or that it is missing)
//   m  a module that was loaded, then a tab, the process that loaded it, a tab,
//      and "marked" when it had a marker in every branch
//   x  what of that module this process ran: a tab, the process, a tab, where
//      each function that ran ends. No x for an m (the process was killed)
//      means nobody knows, so the whole file counts.
//   r  the numbers of the branch markers it passed (scripts/function-prints.js)
//   s  a function's source text was read, so every loaded file counts whole
//   q  "migrations": the process opened a copy of the ready-made test database
//   w  words of the SQL it ran, split by commas (scripts/schema-prints.js)
//   e  only whether it exists, and as what
//   d  a folder's direct entries
//   t  every path under a folder
//   p  the id of a process this recorder is in
//   u  something this can't see: a process id, a tab, and what. Only the trace
//      of system calls (scripts/program-trace.js) can tell which files that
//      read, and without one the test always runs. The id is empty for another
//      program, the process itself when its own reads can't all be seen here,
//      and * when that goes for every process.
//   o  something no list of files can describe (a write into the repo): the
//      test then always runs. The path is a note.
//   n  a package the repo's code asked for by this name, "@bundles" for the
//      ones the runner put into single files, "?name" for one that came along
//      with another package (or didn't), or "*" when it isn't clear which
//   z  not something it read: how many milliseconds the processor worked for
//      this process. The runner uses it to plan the next run.
//
// The load hook takes modules from the copies the runner prepared, with
// markers in. One it has no copy of loads as it is.

import childProcess from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import { Session } from "node:inspector";
import { isBuiltin, registerHooks, syncBuiltinESMExports } from "node:module";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { packageAt } from "./package-paths.js";
import { EVERYTHING, wordsOf } from "./sql-words.js";
import workerThreads from "node:worker_threads";

const root = process.env.FORUM_TRACE_ROOT;
const out = process.env.FORUM_TRACE_OUT;
const copies = process.env.FORUM_TRACE_MARKED;

// A traced test that itself runs traced tests hands its own copy of this file
// down as well. One recorder per process is enough, and V8 reports a function
// to only one of two. The last one named is the one whose runner reads the
// trace, and it may be another version than this.
const started = Symbol.for("forum.trace-inputs");
const NAMED = /--import=\S*\/trace-inputs-\w+\.mjs/g;
const named = [process.env.NODE_OPTIONS ?? "", ...process.execArgv].join(" ").match(NAMED)?.at(-1);
const mine = named === undefined || named === `--import=${import.meta.url}`;
if (root && out && copies && mine && !Reflect.has(process, started)) {
  // tests/helpers/d1.js looks this up to say that it is preparing a database.
  const recorder = {};
  Object.defineProperty(process, started, { value: recorder });
  recorder.schema = start(root, out, copies);
}

function bundledPackages() {
  try {
    return new Map(Object.entries(JSON.parse(fs.readFileSync(process.env.FORUM_TRACE_PACKAGES ?? "", "utf8"))));
  } catch {
    return new Map(); // there are none
  }
}

// Asks V8 which functions run from here on. Reading it is synchronous, so it
// also works in the last moment before the process ends.
function watchFunctions() {
  const session = new Session();
  session.connect();
  session.post("Profiler.enable");
  session.post("Profiler.startPreciseCoverage", { callCount: false, detailed: false });
  return () => {
    let scripts = [];
    session.post("Profiler.takePreciseCoverage", (error, result) => { if (!error) scripts = result.result; });
    return scripts;
  };
}

function start(rootDir, outFile, markedDir) {
  const { lstatSync, readFileSync, openSync, writeSync } = fs;
  // Appended line by line, so a test that is killed still leaves its trace.
  const fd = openSync(outFile, "a");
  const prefix = rootDir + sep;
  const gitDir = join(rootDir, ".git");
  const nodeModules = join(rootDir, "node_modules");
  const seen = new Set();

  const under = (path, dir) => path === dir || path.startsWith(dir + sep);
  const insideRepo = (path) => under(path, rootDir) && !under(path, nodeModules) && !under(path, gitDir);
  let preparing = false;
  const write = (line) => {
    if (preparing || seen.has(line)) return;
    seen.add(line);
    writeSync(fd, `${line}\n`);
  };
  const tidy = (why) => why.replace(/\s+/g, " ").slice(0, 200);
  const opaque = (why) => write(`o\t${tidy(why)}`);
  const unseen = (whose, why) => write(`u\t${whose}\t${tidy(why)}`);
  const me = String(process.pid);
  // These make Node read files without running the code in them.
  const untraced = /^(-c|--check|--test.*|--permission.*)$/;
  write(`p\t${me}`);
  if (process.execArgv.some((arg) => untraced.test(arg) && !/^--test-/.test(arg))) unseen(me, "a Node that only checks or starts others");

  function toPath(target) {
    if (typeof target === "string") return resolve(target);
    if (target instanceof URL) return target.protocol === "file:" ? fileURLToPath(target.href) : null;
    if (Buffer.isBuffer(target)) return resolve(target.toString());
    return null;
  }
  // The module Node is loading right now: its own read of that file isn't the
  // test's, which is known by what it ran of it.
  let loading = null;
  // Node looking for a package, or reading one. Its name is known by then.
  let inPackages = false;
  // Files of packages that an import led to. Those packages are on record.
  const reached = new Set();
  const usesPackage = (name) => write(`n\t${name}`);
  function note(kind, target) {
    const path = toPath(target);
    if (path === null || path === loading) return;
    // Git's own files change with every commit, so no list can cover them.
    if (under(path, gitDir)) unseen(me, "reads the .git folder");
    else if (insideRepo(path)) write(`${kind}\t${path}`);
    else if (!inPackages && under(path, nodeModules) && !reached.has(path)) {
      const name = packageAt(path.slice(nodeModules.length), kind === "d" || kind === "t");
      if (name !== null) usesPackage(name);
    }
  }

  // --- node:fs ---------------------------------------------------------------
  function wrap(owner, name, record) {
    const original = Reflect.get(owner, name);
    if (typeof original !== "function") return;
    const wrapped = function wrapped(...args) {
      record(args);
      return Reflect.apply(original, this, args);
    };
    const custom = Reflect.get(original, promisify.custom);
    const own = Object.entries(Object.getOwnPropertyDescriptors(original)); // string keys: name, length, native
    Object.defineProperties(wrapped, Object.fromEntries(own));
    if (typeof custom === "function") {
      Object.defineProperty(wrapped, promisify.custom, {
        configurable: true,
        value(...args) { record(args); return Reflect.apply(custom, this, args); },
      });
    }
    Reflect.set(owner, name, wrapped);
  }

  const option = (args, key) =>
    args.map((arg) => (typeof arg === "object" && arg !== null ? Reflect.get(arg, key) : undefined)).find(Boolean);
  const reads = (kind) => (args) => note(kind, args[0]);
  const lists = (args) => note(option(args, "recursive") ? "t" : "d", args[0]);
  const globs = (args) => note("t", option(args, "cwd") ?? process.cwd());
  const changes = (index) => (args) => {
    const path = toPath(args[index]);
    if (path !== null && insideRepo(path)) opaque(`writes ${path.slice(prefix.length)}`);
  };
  const opens = (args) => {
    note("c", args[0]);
    const flags = args[1];
    const forWriting = typeof flags === "number" ? (flags & 3) !== 0 : typeof flags === "string" && /[wa+]/.test(flags);
    if (forWriting) changes(0)(args);
  };

  // Each entry covers fs.X, fs.XSync and fs.promises.X.
  const recorders = {
    readFile: reads("c"), createReadStream: reads("c"), openAsBlob: reads("c"), open: opens,
    stat: reads("c"), lstat: reads("c"),
    exists: reads("e"), access: reads("e"), realpath: reads("e"), readlink: reads("e"),
    readdir: lists, opendir: lists, glob: globs,
    copyFile: (args) => { note("c", args[0]); changes(1)(args); },
    cp: (args) => { unseen(me, "copies a folder"); changes(1)(args); },
    rename: (args) => { changes(0)(args); changes(1)(args); },
    symlink: (args) => {
      const [target, link] = [args[0], toPath(args[1])];
      // Whoever goes through the link looks at the repo under another name.
      const end = link === null || target === undefined ? null : resolve(dirname(link), toPath(typeof target === "string" ? resolve(dirname(link), target) : target) ?? "");
      if (end !== null && insideRepo(end)) unseen("*", "links to the repo");
      if (end !== null && under(end, nodeModules)) usesPackage("*");
      changes(1)(args);
    },
    link: changes(1),
  };
  for (const name of ["writeFile", "appendFile", "createWriteStream", "mkdir", "rm", "rmdir", "unlink", "truncate", "utimes", "chmod"]) {
    recorders[name] = changes(0);
  }
  for (const [name, record] of Object.entries(recorders)) {
    wrap(fs, name, record);
    wrap(fs, `${name}Sync`, record);
    wrap(fs.promises, name, record);
  }

  // --- other programs --------------------------------------------------------
  // A Node child gets this file through NODE_OPTIONS and adds to the same
  // trace; anything else could read whatever it likes, and only the trace of
  // system calls can tell what.
  const preload = `--import=${import.meta.url}`;
  if (!process.env.NODE_OPTIONS?.includes(preload)) {
    process.env.NODE_OPTIONS = [process.env.NODE_OPTIONS, preload].filter(Boolean).join(" ");
  }
  const runs = (args) => {
    const command = String(args[0]);
    const list = Array.isArray(args[1]) ? args[1].map(String) : [];
    const env = option(args, "env");
    const traced = env === undefined || String(Reflect.get(Object(env), "NODE_OPTIONS")).includes(preload);
    const node = command === process.execPath && !option(args, "shell") && !list.some((arg) => untraced.test(arg));
    const another = list.join(" ").match(NAMED)?.some((name) => name !== preload); // that one records it instead
    if (!node || !traced || another) unseen("", `runs ${command} ${list.join(" ")}`);
  };
  for (const name of ["spawn", "spawnSync", "execFile", "execFileSync"]) wrap(childProcess, name, runs);
  for (const name of ["exec", "execSync", "fork"]) wrap(childProcess, name, (args) => unseen("", `runs ${String(args[0])}`));
  wrap(process, "execve", (args) => unseen(me, `turns into ${String(args[0])}`));
  const { Worker } = workerThreads;
  workerThreads.Worker = class extends Worker {
    constructor(...args) {
      unseen(me, "starts a worker thread");
      super(...args);
    }
  };
  syncBuiltinESMExports();

  // --- which functions ran ---------------------------------------------------
  const ranFunctions = watchFunctions();
  const marks = new Uint8Array(2 ** 22); // MARKS in scripts/function-prints.js
  Object.defineProperty(globalThis, "__forumRan", { value: marks });
  const finish = () => {
    const { user, system } = process.cpuUsage();
    write(`z\t${Math.round((user + system) / 1000)}`);
    const passed = [];
    for (let at = marks.indexOf(1); at >= 0; at = marks.indexOf(1, at + 1)) passed.push(at);
    if (passed.length > 0) write(`r\t${passed.join(",")}`);
    for (const { url, functions } of ranFunctions()) {
      const path = url.startsWith("file:") ? fileURLToPath(url) : null;
      if (path === null || !insideRepo(path)) continue;
      const ran = functions.filter(({ ranges }) => (ranges[0]?.count ?? 0) > 0);
      const ends = [...new Set(ran.flatMap(({ ranges }) => ranges.slice(0, 1).map(({ endOffset }) => endOffset)))];
      write(`x\t${path}\t${process.pid}\t${ends.join(",")}`);
    }
  };
  // Wrapping emit instead of listening for "exit": other listeners still run
  // code, and this has to come after the last of them.
  const { emit } = process;
  Reflect.set(process, "emit", function emitThenFinish(...args) {
    try {
      return Reflect.apply(emit, this, args);
    } finally {
      if (args[0] === "exit") finish();
    }
  });
  const { toString } = Function.prototype;
  Object.defineProperty(Function.prototype, "toString", {
    configurable: true, writable: true,
    value: { toString() {
      const text = Reflect.apply(toString, this, []);
      if (!text.endsWith("{ [native code] }")) write("s\tfunction source");
      return text;
    } }.toString,
  });

  // --- imports and require() -------------------------------------------------
  // The runner's copy with markers in it; null when it hasn't made one.
  function marked(source) {
    try {
      return readFileSync(join(markedDir, `${createHash("sha256").update(source).digest("hex")}.js`), "utf8");
    } catch {
      return null;
    }
  }
  const bundles = bundledPackages();
  function withPackages(work) {
    const before = inPackages;
    inPackages = true;
    try {
      return work();
    } finally {
      inPackages = before;
    }
  }
  // The package an import from this file is about, null when it isn't about one.
  function packageAsked(specifier, from) {
    if (specifier.startsWith("file:") || specifier.startsWith("/")) {
      const path = specifier.startsWith("/") ? specifier : fileURLToPath(specifier);
      return under(path, nodeModules) && (from === null || insideRepo(from)) ? packageAt(path.slice(nodeModules.length), false) : null;
    }
    if (/^(?:[.#]|data:|node:)/.test(specifier) || isBuiltin(specifier)) return null;
    const name = specifier.split("/").slice(0, specifier.startsWith("@") ? 2 : 1).join("/");
    if (from === null || !under(from, nodeModules)) return name;
    // One package asking for another it lists comes with the first. A name it
    // doesn't list may be there or not, and in any version.
    const home = from.slice(0, from.lastIndexOf(`${sep}node_modules${sep}`));
    return lstatSync(join(home, "node_modules", name), { throwIfNoEntry: false }) ? null : `?${name}`;
  }
  registerHooks({
    // Finds what the repo imports without asking the disk several times: a
    // package that has a bundle (scripts/test-packages.js), and a file next
    // to it. Everything else goes the normal way, and so do errors.
    resolve(specifier, context, nextResolve) {
      const parent = context.parentURL;
      const from = parent?.startsWith("file:") ? fileURLToPath(parent) : null;
      const bundle = from === null || !insideRepo(from) || context.conditions.includes("require") ? undefined : bundles.get(specifier);
      if (bundle !== undefined) {
        usesPackage("@bundles");
        return { url: bundle, format: "module", shortCircuit: true };
      }
      const outside = packageAsked(specifier, from);
      if (outside !== null) usesPackage(outside);
      if (outside !== null || from === null || !insideRepo(from)) {
        const found = withPackages(() => nextResolve(specifier, context));
        if (found.url.startsWith("file:")) reached.add(fileURLToPath(found.url));
        return found;
      }
      if (context.conditions.includes("require")) return nextResolve(specifier, context);
      if (/^\.\.?\/[\w./-]+\.js$/.test(specifier)) {
        const path = join(dirname(from), specifier);
        if (insideRepo(path) && lstatSync(path, { throwIfNoEntry: false })?.isFile()) return { url: pathToFileURL(path).href, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      const path = url.startsWith("file:") ? fileURLToPath(url) : null;
      if (path === null || !insideRepo(path)) return withPackages(() => nextLoad(url, context));
      loading = path;
      try {
        const loaded = nextLoad(url, context);
        // Anything but a module (JSON, CommonJS) counts as a file read whole.
        const source = loaded.format === "module" ? marked(readFileSync(path)) : null;
        write(`m\t${path}\t${process.pid}${source === null ? "" : "\tmarked"}`);
        if (loaded.format !== "module") write(`c\t${path}`);
        return source === null ? loaded : { ...loaded, source };
      } catch (error) {
        write(`m\t${path}\t${process.pid}`);
        write(`c\t${path}`);
        throw error;
      } finally {
        loading = null;
      }
    },
  });

  // --- the test database -----------------------------------------------------
  // Each test database starts as a copy of one with every migration in it.
  // What `prepare` reads and runs to make the copy is the same for every test,
  // so it isn't recorded; the SQL that runs on it from then on is.
  let watching = false;
  return (prepare) => {
    const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
    if (!watching) {
      watching = true;
      watchSql(DatabaseSync.prototype, () => !preparing, write);
    }
    write(`q\t${join(rootDir, "migrations")}`);
    preparing = true;
    try {
      return prepare();
    } finally {
      preparing = false;
    }
  };
}

function watchSql(database, awake, write) {
  const known = new Set();
  const add = (sql) => {
    if (!awake()) return;
    const fresh = wordsOf(String(sql)).filter((word) => !known.has(word));
    for (const word of fresh) known.add(word);
    if (fresh.length > 0) write(`w\t${fresh.join(",")}`);
  };
  const replace = (name, before) => {
    const original = Reflect.get(database, name);
    if (typeof original !== "function") return;
    Object.defineProperty(database, name, {
      configurable: true, writable: true,
      value: function watched(...args) { before(args); return Reflect.apply(original, this, args); },
    });
  };
  for (const name of ["prepare", "exec"]) replace(name, ([sql]) => add(sql));
  // These see the database as a whole, or run SQL this doesn't get to read.
  for (const name of ["serialize", "createSession", "applyChangeset", "createTagStore", "loadExtension"]) replace(name, () => write(`w\t${EVERYTHING}`));
}
