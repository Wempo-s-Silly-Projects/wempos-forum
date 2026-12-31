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

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { test } from "node:test";

// Every JavaScript file carries the AGPL notice and both SPDX lines (the
// first 19 lines of worker.js are the template). Vendored libraries keep
// their own banners.
// Compared word by word, so a notice wrapped at a different column still counts.
const THIRD_PARTY = ["public/polytoria/runner.js", "public/translate/bergamot-translator.js"]; // built elsewhere, licensed in REUSE.toml
// Polytoria's world files are partly made from its own MPL-2.0 code and say so.
const alsoMpl = (file) => file.startsWith("public/polytoria/world/");
// A program's "#!" has to stay on the first line, so the notice comes after it.
const words = (text) => text.replace(/^#!.*\n/, "").split("\n").slice(0, 19).join(" ").replace(/\/\/|\/\*|\*\//g, " ").split(/\s+/).filter(Boolean).join(" ");
const TEMPLATE = words(readFileSync(new URL("../worker.js", import.meta.url), "utf8"));

test("everything is an ES module: no CommonJS files", () => {
  const files = execFileSync("git", ["ls-files", "*.cjs", "*.cts"], { encoding: "utf8" }).split("\n").filter(Boolean);
  assert.deepEqual(files.filter((file) => !file.startsWith("public/js/vendor/")), []);
});

test("every .js and .mjs file starts with the licence template", () => {
  const files = execFileSync("git", ["ls-files", "*.js", "*.mjs"], { encoding: "utf8" })
    .split("\n")
    .filter((file) => file && !file.startsWith("public/js/vendor/") && !file.startsWith("clients/cli/src/vendor/") && !THIRD_PARTY.includes(file));
  const missing = files.filter((file) => {
    const notice = words(readFileSync(file, "utf8"));
    return (alsoMpl(file) ? notice.replace("AGPL-3.0-or-later AND MPL-2.0", "AGPL-3.0-or-later") : notice) !== TEMPLATE;
  });
  assert.deepEqual(missing, []);
});
