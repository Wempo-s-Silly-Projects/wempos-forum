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

// `node deploy/host/start.js`: starts the forum, and stops it cleanly on
// SIGTERM or SIGINT (systemd, Ctrl-C). FORUM_APP names the app folder when it
// isn't the one this file is in.
import { join, resolve } from "node:path";
import { startForum } from "./server.js";

const PATIENCE_MS = 15_000;

const forum = await startForum(resolve(process.env.FORUM_APP || join(import.meta.dirname, "..", "..")));

let stopping = false;
async function stop(signal) {
  if (stopping) return;
  stopping = true;
  process.stdout.write(`[forum] ${signal}: finishing open requests, then stopping\n`);
  setTimeout(() => process.exit(1), PATIENCE_MS).unref();
  await forum.close();
  process.exit(0);
}

for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => stop(signal));
