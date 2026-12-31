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

// The post list has to come out the same in every app as it does in JavaScript.
// Not part of `pnpm test`, because it compiles a program in each language:
//   node --test clients/screens/*.native.js clients/wempiler/tests/*.native.js
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { COMPILERS, inJavaScript, inLanguage, isHere } from "../wempiler/tests/run-screen.js";
import { STATES } from "./posts.states.js";

const HERE = import.meta.dirname;

const SCREEN = join(HERE, "posts.js");

describe("the same post list in every language", { concurrency: true }, () => {
  for (const [language, compiler] of Object.entries(COMPILERS)) {
    it(language, { skip: !isHere(compiler) && `${compiler} isn't installed` }, async () => {
      const made = await inLanguage(language, SCREEN, "posts", Object.values(STATES));
      for (const [index, [name, state]] of Object.entries(STATES).entries()) assert.deepEqual(made[index], await inJavaScript(SCREEN, "posts", state), name);
    });
  }
});

it("posts.example.json is what the app makes of posts.made-up.json", { skip: !isHere("cargo") && "cargo isn't installed" }, () => {
  const made = execFileSync("cargo", ["run", "-q", "-p", "wempos-forum-core", "--example", "show_posts"], { cwd: join(HERE, ".."), input: readFileSync(join(HERE, "posts.made-up.json")), maxBuffer: 1 << 28 });
  assert.equal(readFileSync(join(HERE, "posts.example.json"), "utf8"), made.toString());
});
