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

// Runs git for the release scripts: arguments as a list (never a shell), and
// nothing from the caller's environment that could point git somewhere else.
import { execFile } from "node:child_process";

export interface GitResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

export interface GitOptions {
  readonly input?: string;
  readonly env?: Readonly<Record<string, string>>;
}

export type Git = (args: readonly string[], options?: GitOptions) => Promise<GitResult>;

const MAX_OUTPUT = 256 * 1024 * 1024;
// Hooks set GIT_DIR and friends; a stale fsmonitor can hide changed files.
const POINTERS = ["GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_COMMON_DIR", "GIT_NAMESPACE", "GIT_PREFIX"];
const TRUSTWORTHY = ["-c", "core.fsmonitor=false", "-c", "core.untrackedCache=false", "-c", "core.quotePath=false"];

function cleanEnv(extra: Readonly<Record<string, string>> = {}): NodeJS.ProcessEnv {
  // Node leaves out variables that are undefined.
  const cleared = Object.fromEntries(POINTERS.map((name) => [name, undefined]));
  return { ...process.env, ...cleared, GIT_NO_REPLACE_OBJECTS: "1", GIT_TERMINAL_PROMPT: "0", LC_ALL: "C", ...extra };
}

export function createGit(root: string): Git {
  return (args, options = {}) => new Promise((resolve, reject) => {
    const child = execFile("git", [...TRUSTWORTHY, ...args], {
      cwd: root, env: cleanEnv(options.env), maxBuffer: MAX_OUTPUT, encoding: "utf8",
    }, (error, stdout, stderr) => {
      if (error && typeof error.code !== "number") reject(new Error(`git ${args[0] ?? ""} didn't run: ${error.message}`));
      else resolve({ status: error ? Number(error.code) : 0, stdout, stderr });
    });
    child.stdin?.on("error", () => { /* git closed its input early; the exit code says why */ });
    child.stdin?.end(options.input ?? "");
  });
}

// For commands that have to work: anything but exit 0 throws.
export async function mustGit(git: Git, args: readonly string[], options?: GitOptions): Promise<string> {
  const result = await git(args, options);
  if (result.status === 0) return result.stdout;
  const why = result.stderr.trim().split("\n")[0] ?? "";
  throw new Error(`git ${args[0] ?? ""} failed (${result.status}): ${why}`);
}

export const FULL_SHA = /^[0-9a-f]{40}$/;
const SHORT_SHA = /^[0-9a-f]{7,40}$/;

// The full SHA of a commit given in full or abbreviated, or null.
export async function resolveCommit(git: Git, sha: string): Promise<string | null> {
  if (!SHORT_SHA.test(sha)) return null;
  const { status, stdout } = await git(["rev-parse", "--verify", "--quiet", "--end-of-options", `${sha}^{commit}`]);
  const full = stdout.trim();
  // A branch or tag can be named like a SHA; only the commit itself counts.
  return status === 0 && FULL_SHA.test(full) && full.startsWith(sha) ? full : null;
}

// True only when git says yes; "no" and "can't tell" are told apart.
export async function isAncestor(git: Git, older: string, newer: string): Promise<boolean> {
  const { status, stderr } = await git(["merge-base", "--is-ancestor", older, newer]);
  if (status === 0) return true;
  if (status === 1) return false;
  throw new Error(`git can't compare the commits: ${stderr.trim().split("\n")[0] ?? ""}`);
}

// What a full SHA holds never changes, so each part of it is read once per Git.
// Only answers that worked are kept.
const contents = new WeakMap<Git, Map<string, Promise<string>>>();

function readOnce(git: Git, commit: string, args: readonly string[]): Promise<string> {
  if (!FULL_SHA.test(commit)) return mustGit(git, args);
  const known = contents.get(git) ?? new Map<string, Promise<string>>();
  contents.set(git, known);
  const key = args.join("\0");
  const before = known.get(key);
  if (before) return before;
  const reading = mustGit(git, args);
  known.set(key, reading);
  reading.catch(() => { known.delete(key); });
  return reading;
}

export interface TreeFile {
  readonly path: string;
  readonly mode: string;
  readonly blob: string;
}

// The files directly inside one folder of a commit.
export async function filesIn(git: Git, commit: string, folder: string): Promise<readonly TreeFile[]> {
  const out = await readOnce(git, commit, ["ls-tree", "-z", "--full-tree", commit, "--", `${folder}/`]);
  return out.split("\0").filter(Boolean).flatMap((line) => {
    const match = /^(\d+) (\w+) ([0-9a-f]+)\t(.*)$/s.exec(line);
    if (!match) throw new Error("git ls-tree printed something unexpected");
    const [, mode = "", type, blob = "", path = ""] = match;
    return type === "blob" ? [{ mode, blob, path }] : [];
  });
}

export async function filesChanged(git: Git, from: string, to: string): Promise<readonly string[]> {
  return (await mustGit(git, ["diff-tree", "-r", "-z", "--name-only", "--no-renames", from, to])).split("\0").filter(Boolean);
}

export function readAt(git: Git, commit: string, path: string): Promise<string> {
  return readOnce(git, commit, ["cat-file", "blob", `${commit}:${path}`]);
}
