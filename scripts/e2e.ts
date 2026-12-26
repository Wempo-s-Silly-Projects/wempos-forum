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

// `pnpm e2e`: the browser check. Starts its own throwaway forum on the real
// local engine (tests/e2e/server.ts), makes the owner, two members and an
// admin through the real sign-up screens, then runs every
// tests/e2e/*.e2e.ts file against it in Chromium. Any failed action fails
// the run. Never points at beta or the live site.
//   pnpm e2e                 every spec
//   pnpm e2e:phone           the slow-phone gate and the notification check
//                            (tests/e2e/*.phone.ts), one at a time
//   pnpm e2e posts           only specs whose file name contains "posts"
import { execFileSync, spawnSync, spawn } from "node:child_process";
import { mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT, startForum } from "../tests/e2e/server.ts";

const TIME_LIMIT_MS = 9 * 60_000;
const CONCURRENCY = Math.max(1, Number(process.env.E2E_CONCURRENCY ?? 4));

function step(label: string, command: string, args: string[]): void {
  const result = spawnSync(command, args, { cwd: ROOT, stdio: "inherit" });
  if (result.status !== 0) throw new Error(`${label} failed`);
}

const headCommit = (): string =>
  execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();

async function main(): Promise<number> {
  const started = Date.now();
  // The slow-phone gate wants the machine to itself and a stamped forum (that
  // turns the service worker on), so it is its own run.
  const phone = process.argv[2] === "--phone";
  const ending = phone ? ".phone.ts" : ".e2e.ts";
  const filter = process.argv[phone ? 3 : 2] ?? "";
  const specs = readdirSync(join(ROOT, "tests", "e2e"))
    .filter((name) => name.endsWith(ending) && name.includes(filter))
    .sort()
    .map((name) => join("tests", "e2e", name));
  if (specs.length === 0) throw new Error(`no spec matches "${filter}"`);

  step("vendor cache", process.execPath, ["scripts/vendor-fetch.ts"]);
  step("anubis build", process.execPath, ["scripts/build-anubis.ts", "--optional"]);
  const forum = await startForum(phone ? { commit: headCommit() } : {});
  const stateDir = join(forum.persistDir, "people");
  mkdirSync(stateDir, { recursive: true });
  const env = {
    ...process.env,
    E2E_BASE_URL: forum.baseUrl, E2E_ADMIN_URL: forum.adminUrl,
    E2E_SETUP_SECRET: forum.setupSecret, E2E_STATE_DIR: stateDir,
  };
  try {
    const world = spawnSync(process.execPath, ["--input-type=module", "-e",
      "import { buildWorld } from './tests/e2e/people.ts'; import { closeBrowser } from './tests/e2e/browser.ts';" +
      "try { await buildWorld(); } finally { await closeBrowser(); }"], { cwd: ROOT, stdio: "inherit", env });
    if (world.status !== 0) throw new Error("making the owner, members and admin failed");
    const code = await new Promise<number>((resolveCode) => {
      const run = spawn(process.execPath, ["--test", `--test-concurrency=${phone ? 1 : CONCURRENCY}`, ...specs], { cwd: ROOT, stdio: "inherit", env });
      const timer = setTimeout(() => { process.stderr.write("browser check ran past its time limit\n"); run.kill("SIGKILL"); }, TIME_LIMIT_MS - (Date.now() - started));
      run.on("exit", (status) => { clearTimeout(timer); resolveCode(status ?? 1); });
    });
    process.stdout.write(`browser check: ${code === 0 ? "pass" : "FAIL"} in ${Math.round((Date.now() - started) / 1000)} s\n`);
    return code;
  } finally {
    await forum.stop();
  }
}

main().then((code) => { process.exitCode = code; }, (error: unknown) => {
  process.stderr.write(`browser check: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
