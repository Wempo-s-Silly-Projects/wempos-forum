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

// node clients/core/emoji.js: the website's emoji list (Unicode's own, written
// by `pnpm emoji:data`) as src/emoji.json, so building an app needs no Node.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { EMOJI_GROUPS } from "../../public/js/write/emoji-data.js";

export const EMOJI_FILE = join(import.meta.dirname, "src/emoji.json");

/** The whole file as text: a line for each group, in the picker's order. */
export const madeEmoji = () => `[\n${Object.entries(EMOJI_GROUPS).map(([name, emoji]) => JSON.stringify({ name, emoji })).join(",\n")}\n]\n`;

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(EMOJI_FILE, madeEmoji());
