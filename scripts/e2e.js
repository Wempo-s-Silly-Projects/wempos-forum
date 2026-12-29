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

// `pnpm e2e`: the browser check. Starts a throwaway forum on the real local
// engine and runs every tests/e2e/*.e2e.js against it in Chromium.
//   pnpm e2e            every spec
//   pnpm e2e identity   only specs whose name contains "identity"
// E2E_BROWSER=firefox or webkit picks another browser; WebKit gets https.
// E2E_HTTPS=1 does that for the others too.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { madeUpCertificate, ROOT, startForum } from "../tests/e2e/server.js";
import { partOf } from "../tests/e2e/parts.ts";

const TIME_LIMIT_MS = 9 * 60_000;

function specFiles(filter, part) {
  const found = readdirSync(join(ROOT, "tests", "e2e"))
    .filter((name) => /\\.e2e\\.(?:js|ts)$/.test(name) && name.includes(filter))
    .sort()
    .map((name) => join("tests", "e2e", name));
  if (found.length === 0) throw new Error(`no spec matches "${filter}"`);
  return part ? partOf(found, part) : found;
}

function runSpecs(specs, env) {
  return new Promise((done) => {
    // One at a time, in order: the specs share a forum, and identity sets it up.
    const run = spawn(process.execPath, ["--test", "--test-concurrency=1", ...specs], { cwd: ROOT, stdio: "inherit", env });
    const timer = setTimeout(() => run.kill("SIGKILL"), TIME_LIMIT_MS);
    run.once("exit", (code) => {
      clearTimeout(timer);
      done(code ?? 1);
    });
  });
}

async function main() {
  const args = process.argv.slice(2);
  const partFlag = args.indexOf("--part");
  const part = partFlag === -1 ? null : args[partFlag + 1];
  if (partFlag !== -1 && (!part || args.length !== 2)) throw new Error(`usage: pnpm e2e [spec-name] or pnpm e2e --part 2/7`);
  const filter = partFlag === -1 ? (args[0] ?? "") : "";
  const specs = specFiles(filter, part);
  const built = spawnSync(process.execPath, ["scripts/build-anubis.js", "--optional"], { cwd: ROOT, stdio: "inherit" });
  if (built.status !== 0) throw new Error("the Anubis build failed");
  const folder = mkdtempSync(join(tmpdir(), "wempos-e2e-cert-"));
  if (process.env.E2E_BROWSER === "webkit" || process.env.E2E_HTTPS === "1") Object.assign(process.env, madeUpCertificate(folder));
  let forum = null;
  try {
    forum = await startForum();
    return await runSpecs(specs, { ...process.env, E2E_BASE_URL: forum.baseUrl, E2E_SETUP_SECRET: forum.setupSecret });
  } finally {
    await forum?.stop();
    rmSync(folder, { recursive: true, force: true });
  }
}

process.exitCode = await main().catch((error) => {
  process.stderr.write(`browser check: ${error instanceof Error ? error.message : String(error)}\n`);
  return 1;
});
