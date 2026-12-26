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

// The "#client/<name>.js" test alias (package.json "imports", see
// docs/typescript.md phase 6c) has two halves that must stay in step: Node
// runs the shipped public/js file, and tsc types it from src/client. This
// pins both, so a tidy-up of either half can't quietly split them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { routeModuleId } from "#client/router.js";

const ROOT = fileURLToPath(new URL("..", import.meta.url).href);
const TESTS = fileURLToPath(new URL(".", import.meta.url).href);
const ALIAS = /["']#client\/([\w./-]+?)\.js["']/g;

test("package.json maps #client to src/client for types and public/js at runtime", () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as { imports?: Record<string, unknown> };
  const entry = pkg.imports?.["#client/*.js"];
  // "types" has to come first: "default" matches every condition.
  assert.deepEqual(entry && Object.entries(entry), [["types", "./src/client/*.ts"], ["default", "./public/js/*.js"]]);
});

test("Node resolves #client, nested folders included, to the shipped public/js file", () => {
  for (const name of ["router", "routes/admin", "desk/cases"]) {
    assert.equal(fileURLToPath(import.meta.resolve(`#client/${name}.js`)), join(ROOT, "public", "js", name + ".js"), name);
  }
});

test("tsc reads #client types from src/client", () => {
  assert.equal(routeModuleId("about"), "about");
  // If tsc stopped following the "types" condition, the import above would
  // be untyped (TS7016) and this directive unused: `pnpm typecheck` fails.
  // @ts-expect-error -- routeModuleId takes a route name string
  assert.equal(routeModuleId(42), null);
});

test("every #client module a test imports has both its source and its build", () => {
  const names = new Set<string>();
  for (const file of readdirSync(TESTS, { recursive: true, encoding: "utf8" })) {
    if (!file.endsWith(".ts")) continue;
    for (const [, name = ""] of readFileSync(join(TESTS, file), "utf8").matchAll(ALIAS)) names.add(name);
  }
  assert.ok(names.size > 50, "found the alias in the suite");
  for (const name of names) {
    assert.ok(existsSync(join(ROOT, "src", "client", name + ".ts")), "src/client/" + name + ".ts");
    assert.ok(existsSync(join(ROOT, "public", "js", name + ".js")), "public/js/" + name + ".js");
  }
});
