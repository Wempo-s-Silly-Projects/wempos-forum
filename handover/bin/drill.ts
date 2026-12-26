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

// `pnpm handover:drill [backup]`: the restore drill. Restores a backup into a
// throwaway local setup, proves the copy is whole, boots the forum on it and
// asks it a few questions, then writes a timed report. Touches nothing remote
// and leaves your own .wrangler/state alone.
//   [backup]                default: the newest file in ~/wempos-forum-backups
//   --identity FILE         age identity that opens a .tar.age
//   --keep                  keep the throwaway setup (path is printed)
//   --report-dir DIR        default ~/wempos-forum-backups/drill-reports
// Exit code 0 = PASS. Run it after every backup (handover/schedule/ has a
// weekly macOS job that does both).
import { spawn } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { digests, loadDump } from "./dump.ts";
import { ROOT, dropTempDir, fail, flag, has, isMain, main, parseArgs, run, say, seconds, stamp, tempDir, wranglerBin } from "./lib.ts";
import { restore, unpack } from "./restore.ts";

export const BACKUP_DIR = join(homedir(), "wempos-forum-backups");

export function newestBackup(dir = BACKUP_DIR): string | null {
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir).filter((name) => /^wempos-forum-.*\.tar(\.age)?$/.test(name)).map((name) => join(dir, name));
  return files.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs)[0] ?? null;
}

interface Step { readonly name: string; readonly ok: boolean; readonly seconds: number; readonly detail: string }

// Only ever asks the forum this drill just started, on this computer.
const get = (port: number, path: string): Promise<Response> => fetch(new URL(path, "http://127.0.0.1:" + port), { signal: AbortSignal.timeout(15_000), redirect: "manual" });

async function waitFor(port: number, path: string, ms: number): Promise<boolean> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    try { if ((await get(port, path)).ok) return true; } catch { /* not up yet */ }
    await new Promise((done) => setTimeout(done, 500));
  }
  return false;
}

async function probe(port: number): Promise<string[]> {
  const problems: string[] = [];
  const version = await get(port, "/api/version");
  if (!version.ok) problems.push("/api/version answered " + version.status);
  const setup = await get(port, "/api/setup/status");
  const setupBody = await setup.json().catch(() => null) as Record<string, unknown> | null;
  if (!setup.ok || !setupBody) problems.push("/api/setup/status answered " + setup.status);
  else if (setupBody.required === true) problems.push("the restored forum asks for first-time setup, so the owner account is missing");
  const home = await get(port, "/");
  if (!home.ok || !(home.headers.get("content-type") ?? "").includes("text/html")) problems.push("/ answered " + home.status + " " + home.headers.get("content-type"));
  const posts = await get(port, "/api/posts");
  const postsBody = await posts.json().catch(() => null) as { posts?: unknown[] } | null;
  // A forum set to sign-in-only answers guests 401; that's fine. Otherwise the
  // first page of posts must come back non-empty.
  if (posts.status !== 401 && !(posts.ok && Array.isArray(postsBody?.posts) && postsBody.posts.length > 0)) problems.push("/api/posts answered " + posts.status + " with " + (postsBody?.posts?.length ?? "no") + " posts");
  return problems;
}

async function bootAndProbe(persist: string, work: string): Promise<string[]> {
  // Same first step as `pnpm dev`: the Worker imports the Anubis bot check,
  // built once (or stubbed when Go is missing) and cached after that.
  run(process.execPath, [join(ROOT, "scripts", "build-anubis.ts"), "--optional"]);
  const port = randomInt(18000, 19000);
  const envFile = join(work, "drill.env");
  // Throwaway values: real members can't sign in here (that needs the
  // sealed pepper), and nothing here is a real secret.
  writeFileSync(envFile, ["PASSWORD_PEPPER", "SETUP_SECRET", "RELAY_TOKEN"].map((name) => name + "=" + randomBytes(32).toString("hex")).join("\n") + "\nCAPTCHA=off\n", { mode: 0o600 });
  const child = spawn(wranglerBin(), ["dev", "--local", "--persist-to", persist, "--port", String(port), "--ip", "127.0.0.1", "--env-file", envFile, "--show-interactive-dev-session=false", "--infer-origin-from-routes=false"], {
    cwd: ROOT, env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" }, stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (chunk: Buffer) => { log = (log + chunk.toString()).slice(-4000); });
  child.stderr.on("data", (chunk: Buffer) => { log = (log + chunk.toString()).slice(-4000); });
  try {
    if (!(await waitFor(port, "/api/version", 90_000))) return ["the forum didn't start within 90 s:\n" + log.split("\n").slice(-15).join("\n")];
    return await probe(port);
  } finally {
    child.kill("SIGTERM");
  }
}

export async function drill(argv: readonly string[]): Promise<boolean> {
  const args = parseArgs(argv);
  const started = performance.now();
  const input = args.rest[0] ? resolve(args.rest[0]) : newestBackup();
  if (!input || !existsSync(input)) fail("no backup found; give one, or take one with pnpm handover:backup");
  const work = tempDir("wf-drill-");
  const persist = join(work, "state");
  const steps: Step[] = [];
  const step = async (name: string, body: () => Promise<string> | string): Promise<boolean> => {
    const at = performance.now();
    try {
      const detail = await body();
      steps.push({ name, ok: true, seconds: seconds(at), detail });
      say("PASS " + name + " (" + seconds(at) + " s) " + detail);
      return true;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      steps.push({ name, ok: false, seconds: seconds(at), detail });
      say("FAIL " + name + ": " + detail);
      return false;
    }
  };
  let tar = input;
  try {
    await step("open the backup", async () => {
      if (input.endsWith(".age")) {
        if (!has("age")) throw new Error("age isn't installed");
        tar = join(work, "backup.tar");
        const identity = flag(args, "identity");
        run("age", ["--decrypt", ...(identity ? ["--identity", identity] : []), "--output", tar, input], { stdio: identity ? "pipe" : ["inherit", "pipe", "pipe"] });
      }
      return input;
    });
    const unpacked = join(work, "unpacked");
    mkdirSync(unpacked);
    let pristine = "";
    let manifestAge = "";
    const opened = await step("checksum matches the manifest", async () => {
      const { file, manifest } = await unpack(tar, unpacked);
      pristine = join(work, "pristine.sqlite");
      if (file.endsWith(".sql")) loadDump(file, pristine); else run("cp", [file, pristine]);
      if (manifest?.created) manifestAge = String(Math.round((Date.now() - Date.parse(manifest.created)) / 36e5)) + " h old";
      return manifest ? "taken " + manifest.created + " (" + manifestAge + ")" : "no manifest";
    });
    if (opened) {
      const d1Sql = join(work, "d1.sql");
      await step("restore into a throwaway local D1", async () => {
        const snap = await restore([tar, "--persist-to", persist, "--d1-sql", d1Sql]);
        return (snap.tables.users ?? 0) + " users, " + (snap.tables.posts ?? 0) + " posts, now at " + snap.lastMigration;
      });
      await step("D1-ready SQL rebuilds the same data", () => {
        const rebuilt = join(work, "d1-check.sqlite");
        const db = new DatabaseSync(rebuilt);
        try { db.exec(readFileSync(d1Sql, "utf8")); } finally { db.close(); }
        const want = digests(pristine);
        const got = digests(rebuilt);
        const differ = Object.keys(want).filter((table) => want[table] !== got[table]);
        if (differ.length > 0) throw new Error(differ.length + " table(s) differ, first: " + differ[0]);
        return "all " + Object.keys(want).length + " tables identical, foreign keys on";
      });
      await step("the forum boots and answers", async () => {
        const problems = await bootAndProbe(persist, work);
        if (problems.length > 0) throw new Error(problems.join("; "));
        return "/, /api/version, /api/setup/status, /api/posts ok";
      });
    }
  } finally {
    const keep = args.flags.get("keep") === true;
    if (keep) say("kept the throwaway setup at " + work + " (it holds real members' data: delete it when you're done)");
    dropTempDir(work, keep);
  }
  const passed = steps.length >= 5 && steps.every((s) => s.ok);
  const reportDir = resolve(flag(args, "report-dir") ?? join(BACKUP_DIR, "drill-reports"));
  mkdirSync(reportDir, { recursive: true, mode: 0o700 });
  const report = { result: passed ? "PASS" : "FAIL", when: new Date().toISOString(), backup: input, totalSeconds: seconds(started), steps };
  const reportPath = join(reportDir, "drill-" + stamp() + ".json");
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + "\n");
  say((passed ? "DRILL PASSED" : "DRILL FAILED") + " in " + report.totalSeconds + " s. Report: " + reportPath);
  return passed;
}

if (isMain(import.meta.url)) {
  process.chdir(ROOT);
  await main(async () => { process.exit((await drill(process.argv.slice(2))) ? 0 : 1); });
}
