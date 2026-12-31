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

// The pane next to fzf's list. It gets a row's number and reads the text the
// program wrote for it, so moving through the list asks the forum for nothing.
// Only a picture is fetched, once, when you stay on its post.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { Cli } from "./cli.js";
import { fetchPicture } from "./look.js";
import { fitLine } from "./text.js";
import { showPicture, toolFor } from "./tools.js";

const STAY_MS = 300;
const [, , row] = process.argv;
const { WEMPOS_FORUM_PREVIEW: folder, WEMPOS_FORUM_SITE: site, FZF_PREVIEW_COLUMNS: columns, FZF_PREVIEW_LINES: lines } = process.env;

/** What's in a file, or null when it isn't there. */
function readKept(file) {
  try {
    return readFileSync(file);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

const about = /^\d+$/.test(row ?? "") && folder ? readKept(join(folder, `${row}.json`)) : null;
if (about) {
  const { text, picture } = JSON.parse(about);
  if (picture && toolFor("pictures")) {
    const kept = join(folder, `${row}.picture`);
    let bytes = readKept(kept);
    if (!bytes) {
      // fzf stops this program when you move on.
      await wait(STAY_MS);
      bytes = await fetchPicture(new Cli({ site }), picture).catch(() => Buffer.alloc(0));
      writeFileSync(kept, bytes, { mode: 0o600 });
    }
    await showPicture(bytes, { columns: Number(columns) || 40, rows: Math.max(4, Math.floor((Number(lines) || 24) / 2)), isPane: true });
  }
  const width = Number(columns) || 40;
  process.stdout.write(`${text.split("\n").flatMap((line) => fitLine(line, width)).join("\n")}\n`);
}
