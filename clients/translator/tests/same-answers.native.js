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

// The promise of this project: a translated screen does what the JavaScript does.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { COMPILERS, inJavaScript, inLanguage, isHere } from "./run-screen.js";

const SCREEN = join(import.meta.dirname, "fixtures/semantics.js");
const STATE = JSON.parse(readFileSync(join(import.meta.dirname, "fixtures/semantics.state.json"), "utf8"));

describe("every translation gives JavaScript's own answers", { concurrency: true }, () => {
  for (const [language, compiler] of Object.entries(COMPILERS)) {
    it(language, { skip: !isHere(compiler) && `${compiler} isn't installed` }, async () => {
      const [tree] = await inLanguage(language, SCREEN, "semantics", [STATE]);
      assert.deepEqual(tree, await inJavaScript(SCREEN, "semantics", STATE));
    });
  }
});
