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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-tests.json (docs/typescript.md)
// The browser build is committed (scripts/build-client.mjs, docs/typescript.md):
// every src/client/**/*.ts file has exactly one public/js output, and that
// output is exactly what the build makes from it today. Edit src/client, then
// run `pnpm build:client`; a hand edit to public/js fails here.

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSource, checkBuild } from "../scripts/build-client.mjs";

test("public/js matches a fresh build of src/client", () => {
  const { sources, stale, missing } = checkBuild();
  assert.ok(sources.length > 0, "src/client has browser source");
  assert.deepEqual(stale, [], "stale public/js output: run `pnpm build:client`");
  assert.deepEqual(missing, [], "missing public/js output: run `pnpm build:client`");
});

test("every non-vendor public/js file comes from src/client", () => {
  assert.deepEqual(checkBuild().orphans, [], "move these to src/client as .ts");
});

test("the build strips types, drops @ts-nocheck and keeps every line in place", () => {
  const header = Array.from({ length: 19 }, (_, i) => `// header ${i + 1}`).join("\n");
  const source = `${header}\n\n// @ts-nocheck -- not typed yet\nimport { a } from "./a.ts";\nimport "../b.ts";\nconst c = await import("./c.ts");\nconst n: number = 1;\nexport const url = "./keep.ts";\n`;
  const built = buildSource(source);
  assert.equal(
    built,
    `${header}\n\nimport { a } from "./a.js";\nimport "../b.js";\nconst c = await import("./c.js");\nconst n         = 1;\nexport const url = "./keep.ts";\n`,
  );
});

test("the build refuses TypeScript that needs a transform", () => {
  assert.throws(() => buildSource("enum Colour { Red }\n"));
});
