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

// What the post list says, and that the committed translations are up to date.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "node:test";
import { inJavaScript } from "../translator/tests/run-screen.js";
import { madeScreens } from "./build.js";
import { STATES } from "./posts.states.js";

const SCREEN = join(import.meta.dirname, "posts.js");
const words = (piece) => (typeof piece === "string" ? piece : piece.children.map(words).join(" "));

it("the committed screens are up to date (node clients/screens/build.js)", () => {
  for (const { path, code } of madeScreens()) assert.ok(existsSync(path) && readFileSync(path, "utf8") === code, path);
});

it("the post list says what it should", async () => {
  const [ready, open, empty, loading, failed] = (await Promise.all(STATES.map((state) => inJavaScript(SCREEN, "posts", state)))).map(words);
  assert.match(ready, /Wempo's Forum/);
  assert.match(ready, /someone who left/);
  assert.match(ready, /\[spoiler\], sorry/);
  assert.doesNotMatch(ready, /a duck/);
  assert.match(ready, /read it all/);
  assert.match(open, /show less.*getting more/s);
  assert.match(empty, /no posts here yet/);
  assert.match(loading, /getting the posts/);
  assert.match(failed, /503: back in a bit try again/);
});
