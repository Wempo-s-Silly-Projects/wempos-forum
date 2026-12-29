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

// Reads what `strace` wrote down about a test that starts other programs
// (git, shell scripts, pnpm): every path any of them opened, looked at or
// listed. scripts/affected-tests.ts adds those to what the recorder inside
// Node saw, and the test only comes back when one of them changes.
//
// Processes the recorder ran in are left out, since it knows better: it goes
// by function, not by file. Whenever a line can't be followed with certainty
// the answer is the reason, and the test runs every time, as it would without
// this.

import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { packageAt } from "./package-paths.ts";

export const STRACE = [
  "-f", "--seccomp-bpf", "-y", "-s", "4096", "-e", "signal=none", "-e", "quiet=attach,personality",
  "-e", "trace=%file,getdents64,fchdir,clone,clone3,fork,vfork,io_uring_setup",
];

// Whether tests can run under strace here: it has to be installed and allowed
// (a Mac has none, and a program that is being followed can't follow others).
export function canFollow(): boolean {
  if (process.env.FORUM_FOLLOW_PROGRAMS === "off" || (process.env.UV_USE_IO_URING ?? "0") !== "0") return false;
  return spawnSync("strace", [...STRACE, "-o", "/dev/null", process.execPath, "--version"], { stdio: "ignore" }).status === 0;
}

// Kind n is a package, by its name as package-paths.ts writes it.
export interface ProgramInput { kind: "c" | "d" | "o" | "n"; path: string }

// One run of one process id. `stages` starts a new list at every exec: a shell
// that turns into Node read its script before the recorder was there.
interface Process { cwd: string; stages: ProgramInput[][]; program: string; ring: boolean }

const READS = new Set([
  "open", "openat", "openat2", "stat", "lstat", "stat64", "lstat64", "newfstatat", "statx", "statfs", "access", "faccessat", "faccessat2",
  "readlink", "readlinkat", "execve", "execveat", "chdir", "getxattr", "lgetxattr", "listxattr", "llistxattr", "inotify_add_watch",
]);
const IS_NODE = /(?:^|\/)node$/;
const STARTS = new Set(["clone", "clone3", "fork", "vfork"]);

const ESCAPES = new Map([["n", "\n"], ["t", "\t"], ["r", "\r"], ["v", "\v"], ["f", "\f"]]);

// strace writes bytes it can't show as \303 or \n.
function unquote(text: string): string {
  const bytes = text.replace(/\\(?:x([0-9a-f]{2})|([0-7]{1,3})|(.))/g, (_, hex?: string, octal?: string, letter = ""): string =>
    hex ? String.fromCharCode(Number.parseInt(hex, 16)) : octal ? String.fromCharCode(Number.parseInt(octal, 8))
      : ESCAPES.get(letter) ?? letter);
  return Buffer.from(bytes, "latin1").toString("utf8");
}

// The paths in a call, each with the folder it is relative to.
const PATH = /(?:(AT_FDCWD|\d+)(?:<((?:[^>\\]|\\.)*)>(?:\(deleted\))?)?, )?"((?:[^"\\]|\\.)*)"(\.\.\.)?/g;
const OPENED = /= \d+<((?:[^>\\]|\\.)*)>/;

const under = (path: string, folder: string): boolean => path === folder || path.startsWith(folder + sep);

// In a second worktree, .git is a file that names a folder somewhere else,
// which names the main one.
function gitFolders(root: string): string[] {
  const read = (path: string): string | null => { try { return readFileSync(path, "utf8").trim(); } catch { return null; } };
  const own = read(join(root, ".git"))?.replace(/^gitdir: /, "");
  if (own === undefined) return [];
  const folder = resolve(root, own);
  return [folder, resolve(folder, read(join(folder, "commondir")) ?? ".")];
}

class Trace {
  readonly #running = new Map<string, Process>();
  readonly #waiting = new Map<string, string[]>(); // lines of a process whose start isn't written down yet
  readonly #unfinished = new Map<string, string>();
  readonly finished: { pid: string; process: Process }[] = [];
  readonly #links = new Map<string, string>(); // links into the repo made on the way
  readonly #root: string;
  readonly #watched: readonly string[];
  unclear: string | null = null;

  constructor(root: string, first: string) {
    this.#root = root;
    this.#watched = [root, ...gitFolders(root)];
    this.#running.set(first, { cwd: root, stages: [[]], program: "", ring: false });
  }

  line(pid: string, text: string): void {
    const process = this.#running.get(pid);
    if (!process) {
      this.#waiting.set(pid, [...this.#waiting.get(pid) ?? [], text]);
      return;
    }
    if (text.startsWith("+++")) {
      this.#running.delete(pid);
      this.#unfinished.delete(pid);
      this.finished.push({ pid, process });
      return;
    }
    if (text.startsWith("---")) return;
    // Killed before strace could see which call it was in, so nothing used the answer.
    if (/^\?\?\?\(.*= \?$/.test(text)) return;
    if (text.endsWith("<unfinished ...>")) {
      this.#unfinished.set(pid, text.slice(0, -"<unfinished ...>".length));
      return;
    }
    const resumed = /^<\.\.\. \w+ resumed>/.exec(text);
    const call = resumed ? (this.#unfinished.get(pid) ?? "") + text.slice(resumed[0].length) : text;
    if (resumed) this.#unfinished.delete(pid);
    this.#call(process, call);
  }

  end(): void {
    if (this.#waiting.size > 0) this.#giveUp(`no start for process ${[...this.#waiting.keys()].join(", ")}`);
    for (const [pid, process] of this.#running) this.finished.push({ pid, process });
  }

  #giveUp(why: string): void {
    this.unclear ??= why.slice(0, 200);
  }

  #call(process: Process, call: string): void {
    const name = /^\w+/.exec(call)?.[0];
    const result = / = (-?\d+|\?)/.exec(call.slice(call.lastIndexOf(") ")))?.[1];
    if (name === undefined || result === undefined) {
      this.#giveUp(call);
      return;
    }
    if (name === "io_uring_setup") {
      process.ring = true;
      return;
    }
    const failed = result === "?" || result.startsWith("-");
    if (STARTS.has(name)) {
      if (!failed) this.#start(result, process, call);
      return;
    }
    if (name === "getcwd") return;
    if (name === "getdents64" || name === "fchdir") {
      const path = /^\w+\(\d+<((?:[^>\\]|\\.)*)>/.exec(call)?.[1];
      if (path === undefined) this.#giveUp(call);
      else if (name === "fchdir") process.cwd = unquote(path);
      else this.#note(process, "d", unquote(path));
      return;
    }
    this.#paths(process, name, call, result);
  }

  #start(pid: string, parent: Process, call: string): void {
    // A thread is the same process: same folder, and the recorder covers it.
    const child = call.includes("CLONE_THREAD") ? parent : { cwd: parent.cwd, stages: [[]], program: parent.program, ring: false };
    this.#running.set(pid, child);
    const lines = this.#waiting.get(pid) ?? [];
    this.#waiting.delete(pid);
    for (const line of lines) this.line(pid, line);
  }

  #paths(process: Process, name: string, call: string, result: string): void {
    const failed = result === "?" || result.startsWith("-");
    const found = [...call.matchAll(PATH)].map(([, fd, folder, text = "", cut]) => {
      if (fd === "AT_FDCWD" && folder !== undefined) process.cwd = unquote(folder);
      const from = fd === undefined || fd === "AT_FDCWD" ? process.cwd : unquote(folder ?? "");
      const path = unquote(text);
      // No folder to go by, or a path too long to be written down whole.
      if (cut !== undefined || (!path.startsWith(sep) && !from.startsWith(sep) && path !== "")) return null;
      return resolve(from, path);
    });
    // Too long for any file system, and maybe to be written down whole.
    if (/\) += -1 ENAMETOOLONG /.test(call)) return;
    // Only the first one is a path in these; the rest is arguments or an answer.
    const paths = READS.has(name) ? found.slice(0, 1) : found;
    if (paths.includes(null)) {
      this.#giveUp(call);
      return;
    }
    const [path] = paths;
    if (path === null || path === undefined) return; // utimensat(fd, NULL): the open said it
    if (!READS.has(name)) {
      // A link's first path is only text it will hold; the second is what's made.
      const written = name.startsWith("symlink") ? paths.slice(-1) : paths;
      // One that failed changed nothing: it only saw what is there.
      for (const changed of written) if (changed) this.#note(process, result === "?" || !failed ? "o" : "c", changed);
      if (name.startsWith("symlink") && !failed) this.#link(call, paths.at(-1) ?? "");
      return;
    }
    if (/\bO_(?:WRONLY|RDWR|CREAT|TRUNC)\b/.test(call) && (result === "?" || !failed)) this.#note(process, "o", path);
    this.#note(process, "c", path);
    if (call.includes("O_DIRECTORY")) this.#note(process, "d", path);
    const real = OPENED.exec(call)?.[1];
    if (real !== undefined) this.#note(process, "c", unquote(real));
    if (failed) return;
    if (name === "chdir") process.cwd = path;
    // A script runs under the name in its first line; Node asks for the real one.
    if (name === "readlink" && path === "/proc/self/exe") process.program = found[1] ?? process.program;
    if (name === "execve" || name === "execveat") {
      process.stages.push([]);
      process.program = path;
    }
  }

  // A look through a link in some temporary folder is a look at the repo.
  #link(call: string, link: string): void {
    const target = resolve(dirname(link), unquote(/"((?:[^"\\]|\\.)*)"/.exec(call)?.[1] ?? ""));
    if (this.#watched.some((folder) => under(target, folder))) this.#links.set(link, target);
  }

  #note(process: Process, kind: ProgramInput["kind"], path: string): void {
    // Changing the link itself (removing it, say) leaves the repo alone.
    for (const [link, target] of this.#links) if (under(path, link) && !(kind === "o" && path === link)) this.#note(process, kind, target + path.slice(link.length));
    if (!this.#watched.some((folder) => under(path, folder))) return;
    const packages = join(this.#root, "node_modules");
    if (under(path, packages)) {
      const name = packageAt(path.slice(packages.length), kind === "d");
      if (name !== null) process.stages.at(-1)?.push({ kind: "n", path: name });
      return;
    }
    process.stages.at(-1)?.push({ kind, path });
  }
}

// `covered` are the ids of the processes the recorder ran in. Text says why the
// trace leaves something open.
export function readProgramTrace(text: string, root: string, covered: ReadonlySet<string>): ProgramInput[] | string {
  const lines = text.split("\n").filter(Boolean).map((line) => /^(\d+) +(.*)$/s.exec(line));
  const first = lines[0]?.[1];
  if (first === undefined) return "nothing was written down";
  const trace = new Trace(root, first);
  for (const line of lines) {
    if (!line?.[1] || line[2] === undefined) return "a line without a process";
    trace.line(line[1], line[2]);
  }
  trace.end();
  if (trace.unclear !== null) return trace.unclear;
  const known = new Set<Process>();
  for (const pid of covered) {
    // An id that was used twice doesn't say which of the two was covered.
    const [process, another] = new Set(trace.finished.filter((run) => run.pid === pid).map((run) => run.process));
    if (process && !another) known.add(process);
  }
  const inputs = new Map<string, ProgramInput>();
  for (const process of new Set(trace.finished.map((run) => run.process))) {
    // What goes through a ring isn't written down. Node only waits for events
    // with it, unless UV_USE_IO_URING says files too (canFollow looks).
    if (process.ring && !known.has(process) && !IS_NODE.test(process.program)) return `${process.program} uses io_uring`;
    const stages = known.has(process) ? process.stages.slice(0, -1) : process.stages;
    for (const { kind, path } of stages.flat()) inputs.set(`${kind}\t${path}`, { kind, path });
  }
  return [...inputs.values()];
}
