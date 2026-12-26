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

// Runs one child process without a shell and collects what it said.
import { spawn } from "node:child_process";

export interface RunOptions {
  readonly cwd: string;
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly timeoutMs: number;
}

export interface RunResult {
  // null: it never started, or it was stopped.
  readonly code: number | null;
  readonly output: string;
  readonly timedOut: boolean;
}

export type Run = (command: string, args: readonly string[], options: RunOptions) => Promise<RunResult>;

const KEEP_CHARS = 200_000;

export const runChild: Run = (command, args, { cwd, env, timeoutMs }) => new Promise((resolve) => {
  // Its own process group: wrangler starts a second process, and a time limit
  // has to stop both.
  // The cast: this repo's ProcessEnv type insists on the Worker's own vars.
  const childEnv = { ...env } as NodeJS.ProcessEnv;
  const child = spawn(command, [...args], { cwd, env: childEnv, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let output = "";
  let timedOut = false;
  const collect = (chunk: string): void => {
    output = (output + chunk).slice(-KEEP_CHARS);
  };
  child.stdout.setEncoding("utf8").on("data", collect);
  child.stderr.setEncoding("utf8").on("data", collect);
  const timer = setTimeout(() => {
    timedOut = true;
    try {
      if (child.pid) process.kill(-child.pid, "SIGKILL");
    } catch {
      child.kill("SIGKILL");
    }
  }, timeoutMs);
  child.on("error", (error) => {
    clearTimeout(timer);
    resolve({ code: null, output: `${output}\n${error.message}`, timedOut });
  });
  child.on("close", (code) => {
    clearTimeout(timer);
    resolve({ code, output, timedOut });
  });
});
