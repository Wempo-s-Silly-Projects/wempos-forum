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

// Entry point: `node deploy/host/start.ts` from the app folder.
// Registers the .wasm/.yaml module hooks, then starts the forum and shuts it
// down cleanly on SIGTERM/SIGINT (systemd stop, Ctrl-C).
import { register } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

register("./loader-hooks.ts", import.meta.url);
const { startForum } = await import("./server.ts");

const appDir = resolve(process.env.FORUM_APP || resolve(dirname(fileURLToPath(import.meta.url)), "..", ".."));
const forum = await startForum(appDir);
let stopping = false;
const stop = (signal: string): void => {
  if (stopping) return;
  stopping = true;
  process.stdout.write(`[forum] ${signal}: finishing open requests, then stopping\n`);
  const force = setTimeout(() => process.exit(1), 15_000);
  force.unref();
  void forum.close().then(() => process.exit(0));
};
process.on("SIGTERM", () => stop("SIGTERM"));
process.on("SIGINT", () => stop("SIGINT"));
