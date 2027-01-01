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

// The files Worker (ready/), which holds the ready-made pages. The forum puts
// the pages on it all day by itself (docs/ready-pages.md); the train only puts
// up the Worker with its addresses, and only when it's missing or changed: a
// new one starts without pages, and until they're back the forum makes them.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { createApi } from "./cloudflare/api.js";
import { createScrubber } from "./cloudflare/scrub.js";

const SWITCH_VAR = "FILES_SCRIPT";
const FOLDER = "ready";

export const filesWorkerArguments = (env) => ["deploy", "--config", join(FOLDER, "wrangler.toml"), ...(env ? ["--env", env] : [])];

/** The files Worker this site's own config asks for, or null while ready-made pages are off. */
export async function wantedFilesWorker(root, env) {
  const { unstable_readConfig: readConfig } = await import("wrangler");
  const read = (file) => readConfig({ config: join(root, file), env: env ?? "" }, { hideWarnings: true });
  const name = read("wrangler.toml").vars[SWITCH_VAR];
  if (!name) return null;
  // The forum's key opens that one Worker only, so the names have to agree.
  const found = read(join(FOLDER, "wrangler.toml")).name;
  if (found !== name) throw new Error(`${SWITCH_VAR} says ${name}, but ${FOLDER}/wrangler.toml makes ${found}`);
  return name;
}

/** What a real run asks and does. */
export function filesWorkerTools({ root, accountId, token }) {
  const scrubber = createScrubber(process.env);
  const api = createApi({ token, scrubber, fetch: (url, init) => fetch(url, init), sleep: (ms) => new Promise((done) => { setTimeout(done, ms); }) });
  const wrangler = join(root, "node_modules", "wrangler", "bin", "wrangler.js");
  const git = (...args) => spawnSync("git", args, { cwd: root }).status;
  return {
    isUp: async (name) => (await api.repeat("GET", `/accounts/${accountId}/workers/scripts`, "list Workers")).some(({ id }) => id === name),
    // The same commit again is somebody repeating a build that didn't get this
    // far, and a commit git doesn't know could be anything: both count as changed.
    hasChanged: (since) => !since || git("diff", "--quiet", since, "HEAD") === 0 || git("diff", "--quiet", since, "HEAD", "--", FOLDER) !== 0,
    deploy: (env) => spawnSync(process.execPath, [wrangler, ...filesWorkerArguments(env)], { cwd: root, stdio: "inherit" }).status === 0,
  };
}

/** After a release. Answers null, or what went wrong: the forum works without its ready-made pages. */
export async function putUpFilesWorker({ name, env, since }, { isUp, hasChanged, deploy }) {
  if (!name) return null;
  try {
    if (await isUp(name) && !hasChanged(since)) return null;
    return deploy(env) ? null : `${name} didn't go up`;
  } catch (error) {
    return `${name} didn't go up: ${error instanceof Error ? error.message : "unknown error"}`;
  }
}
