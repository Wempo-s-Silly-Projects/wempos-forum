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

// The bash part: tab completion, from the same command list.
import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const PROGRAM = fileURLToPath(new URL("../bin/wempos-forum.js", import.meta.url));
const script = execFileSync(process.execPath, [PROGRAM, "completion"], { encoding: "utf8" });

/** What tab offers after `typed`, whose last word is the one being typed. */
const offers = (...typed) => execFileSync("bash", ["-c", `${script}
COMP_WORDS=(wempos-forum "$@"); COMP_CWORD=$#
_wempos_forum; printf '%s\\n' "\${COMPREPLY[@]}"`, "bash", ...typed], { encoding: "utf8" }).split("\n").filter(Boolean);

test("tab finishes commands, choices and options", () => {
  assert.deepEqual(offers("not"), ["notifications"]);
  assert.deepEqual(offers("poll", "c"), ["close"]);
  assert.ok(offers("desk", "").includes("reports"));
  assert.deepEqual(offers("vote", "12", ""), ["down", "up"]);
  assert.deepEqual(offers("post", "new", "--p"), ["--picture"]);
  assert.deepEqual(offers("feed", "--js"), ["--json"]);
});
