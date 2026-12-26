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

// Shared helpers for the hand-over kit (handover/bin/*.ts). Plain Node 22+,
// no dependencies beyond the repo's own wrangler. Nothing here prints a
// secret: values only ever move between files, pipes and child processes.
import { createHash } from "node:crypto";
import { spawnSync, type SpawnSyncOptions } from "node:child_process";
import { createReadStream, existsSync, mkdtempSync, readdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const KIT = join(ROOT, "handover");

export function say(line: string): void {
  process.stdout.write(line + "\n");
}

/** A problem the person can act on: printed as one line, without a stack. */
export class KitError extends Error {}

export function fail(message: string): never {
  throw new KitError(message);
}

/** Runs a command: files it writes are owner-only, and a failure ends in exit code 1. */
export async function main(body: () => Promise<void>): Promise<void> {
  process.umask(0o077);
  try {
    await body();
  } catch (error) {
    process.stderr.write("handover: " + (error instanceof KitError ? error.message : error instanceof Error ? error.stack : String(error)) + "\n");
    process.exit(1);
  }
}

// Temp folders hold a decrypted copy of everyone's data, so they are removed
// however the process ends, not only when the command's `finally` runs.
const tempDirs = new Set<string>();

export function tempDir(prefix: string): string {
  if (tempDirs.size === 0) {
    process.once("exit", () => { for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true }); });
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.once(signal, () => process.exit(130));
  }
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.add(dir);
  return dir;
}

export function dropTempDir(dir: string, keep = false): void {
  if (!keep) rmSync(dir, { recursive: true, force: true });
  tempDirs.delete(dir);
}

// Environment markers that AI coding agents set in the shells they drive.
// The secret tools refuse to run when any of these is present, or when they
// are not attached to a real terminal (agents' shells never are).
export const AGENT_MARKERS = [
  "CLAUDECODE", "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_SESSION_ID",
  "CODEX_SANDBOX", "CODEX_HOME", "OPENCODE", "OPENCODE_BIN_PATH",
  "AIDER_MODEL", "CURSOR_TRACE_ID", "GEMINI_CLI", "CLINE_TASK_ID",
];

export function agentMarkers(env: Readonly<Record<string, string | undefined>> = process.env): string[] {
  return AGENT_MARKERS.filter((name) => env[name] !== undefined && env[name] !== "");
}

export function insideAgent(env: Readonly<Record<string, string | undefined>> = process.env, tty = Boolean(process.stdin.isTTY && process.stdout.isTTY)): string | null {
  const found = agentMarkers(env);
  if (found.length > 0) return "an AI agent's shell (" + found.join(", ") + ")";
  if (!tty) return "a shell that isn't a real terminal";
  return null;
}

export function run(cmd: string, args: readonly string[], options: SpawnSyncOptions = {}): string {
  const result = spawnSync(cmd, args, { cwd: ROOT, encoding: "utf8", shell: false, maxBuffer: 1 << 30, ...options });
  if (result.error) fail(cmd + " could not start: " + result.error.message);
  if (result.status !== 0) {
    const tail = String(result.stderr || "").trim().split("\n").slice(-12).join("\n");
    fail(cmd + " " + args.slice(0, 3).join(" ") + " failed (exit " + result.status + ")" + (tail ? ":\n" + tail : ""));
  }
  return String(result.stdout ?? "");
}

export function has(cmd: string): boolean {
  const result = spawnSync(cmd, ["--version"], { encoding: "utf8", shell: false });
  return !result.error;
}

export function wranglerBin(): string {
  const local = join(ROOT, "node_modules", ".bin", process.platform === "win32" ? "wrangler.cmd" : "wrangler");
  if (!existsSync(local)) fail("wrangler isn't installed yet: run `pnpm install` in the repo first");
  return local;
}

export function wrangler(args: readonly string[], options: SpawnSyncOptions = {}): string {
  return run(wranglerBin(), args, { env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" }, ...options });
}

export async function sha256File(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest("hex");
}

export function stamp(date = new Date()): string {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
}

export function seconds(since: number): number {
  return Math.round((performance.now() - since) / 100) / 10;
}

// The sqlite file miniflare keeps for one local D1 database. Wrangler names
// it after a hash, so it is found by looking, after a `SELECT 1` made it.
export function localD1Files(persistTo: string): string[] {
  const dir = join(persistTo, "v3", "d1", "miniflare-D1DatabaseObject");
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => name.endsWith(".sqlite") && name !== "metadata.sqlite")
    .map((name) => join(dir, name));
}

export function localD1File(binding: string, persistTo: string, envName?: string): string {
  const before = new Set(localD1Files(persistTo));
  wrangler(["d1", "execute", binding, "--local", "--persist-to", persistTo, "--command", "SELECT 1", ...(envName ? ["--env", envName] : [])]);
  const after = localD1Files(persistTo);
  const made = after.filter((path) => !before.has(path));
  if (made.length === 1) return made[0] as string;
  // Both files already exist: tell them apart by what they hold. The search
  // database is the one with the post_search index; the forum is the other.
  const wantSearch = binding === "SEARCH_DB";
  const match = after.filter((path) => isSearchDb(path) === wantSearch)
    .sort((a, b) => statSync(b).size - statSync(a).size)[0];
  if (!match) fail("couldn't find the local database for " + binding + " in " + persistTo);
  return match;
}

function isSearchDb(path: string): boolean {
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'post_search'").get());
  } finally {
    db.close();
  }
}

export function removeSqlite(path: string): void {
  for (const suffix of ["", "-wal", "-shm"]) rmSync(path + suffix, { force: true });
}

export interface Args {
  readonly flags: ReadonlyMap<string, string | true>;
  readonly rest: readonly string[];
}

export function parseArgs(argv: readonly string[]): Args {
  const flags = new Map<string, string | true>();
  const rest: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? "";
    if (!arg.startsWith("--")) { rest.push(arg); continue; }
    const eq = arg.indexOf("=");
    if (eq > 0) { flags.set(arg.slice(2, eq), arg.slice(eq + 1)); continue; }
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith("--")) { flags.set(arg.slice(2), next); i++; } else flags.set(arg.slice(2), true);
  }
  return { flags, rest };
}

export function flag(args: Args, name: string): string | undefined {
  const value = args.flags.get(name);
  return typeof value === "string" ? value : undefined;
}

export function isMain(url: string): boolean {
  return Boolean(process.argv[1]) && resolve(process.argv[1] ?? "") === fileURLToPath(url);
}
