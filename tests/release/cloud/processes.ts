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

// Starts wrangler and always stops it: with its whole process group (wrangler
// starts workerd), also when the test process ends early. Only processes
// started here are ever signalled.
import { spawn, type ChildProcess } from "node:child_process";
import { stripVTControlCharacters } from "node:util";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./builds.ts";

const WRANGLER = join(ROOT, "node_modules", "wrangler", "bin", "wrangler.js");
const KEPT_OUTPUT = 40_000;
const STOP_WAIT_MS = 5000;
const POLL_MS = 50;

export interface Running {
  readonly child: ChildProcess;
  output(): string;
  stop(): Promise<void>;
}

const alive = new Set<ChildProcess>();
const folders = new Set<string>();
let guarded = false;

function signal(child: ChildProcess, name: NodeJS.Signals): boolean {
  try {
    return child.pid !== undefined && process.kill(-child.pid, name);
  } catch {
    return false; // The group is gone already.
  }
}

function guard(): void {
  if (guarded) return;
  guarded = true;
  const killAll = (): void => {
    for (const child of alive) signal(child, "SIGKILL");
    // Killed processes may still write for a moment; what is left is in /tmp.
    for (const folder of folders) rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
  };
  process.on("exit", killAll);
  for (const name of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(name, () => {
      killAll();
      process.kill(process.pid, name);
    });
  }
}

// Deletes the folder even when the test process is stopped early. Returns how
// to call that off.
export function removeOnExit(folder: string): () => void {
  guard();
  folders.add(folder);
  return () => { folders.delete(folder); };
}

// No Cloudflare credentials: nothing started here may reach the account.
function childEnv(registry: string): NodeJS.ProcessEnv {
  const inherited: NodeJS.ProcessEnv = { ...process.env };
  for (const name of Object.keys(inherited)) if (/^(?:CLOUDFLARE|CF|WRANGLER)_/.test(name)) delete inherited[name];
  return {
    ...inherited, CI: "1", NO_COLOR: "1", WRANGLER_HIDE_BANNER: "true", WRANGLER_SEND_METRICS: "false",
    CLOUDFLARE_CF_FETCH_ENABLED: "false", CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV: "false",
    WRANGLER_REGISTRY_PATH: registry, WRANGLER_LOG_PATH: join(registry, "logs"),
  };
}

export function startWrangler(args: readonly string[], cwd: string, registry: string): Running {
  guard();
  const child = spawn(process.execPath, [WRANGLER, ...args], {
    cwd, env: childEnv(registry), stdio: ["ignore", "pipe", "pipe"], detached: true,
  });
  alive.add(child);
  let kept = "";
  const keep = (chunk: Buffer): void => { kept = (kept + stripVTControlCharacters(chunk.toString())).slice(-KEPT_OUTPUT); };
  child.stdout.on("data", keep);
  child.stderr.on("data", keep);
  child.on("error", (error) => { kept += `\n${error.message}`; });
  const stop = async (): Promise<void> => {
    const gone = new Promise<boolean>((done) => {
      if (child.exitCode !== null || child.signalCode !== null) done(true);
      child.once("exit", () => done(true));
      setTimeout(() => done(false), STOP_WAIT_MS).unref();
    });
    signal(child, "SIGTERM");
    await gone;
    // workerd can outlive wrangler for a moment and still hold the database.
    const deadline = Date.now() + STOP_WAIT_MS;
    while (signal(child, "SIGKILL") && Date.now() < deadline) await new Promise((wake) => setTimeout(wake, POLL_MS));
    alive.delete(child);
  };
  return { child, output: () => kept, stop };
}

export async function runWrangler(args: readonly string[], cwd: string, registry: string): Promise<string> {
  const running = startWrangler(args, cwd, registry);
  const code = await new Promise<number | null>((done) => {
    running.child.once("close", done);
    running.child.once("error", () => done(null));
  });
  await running.stop();
  if (code !== 0) throw new Error(`wrangler ${args.slice(0, 3).join(" ")} failed (${code ?? "killed"}):\n${running.output().slice(-4000)}`);
  return running.output();
}
