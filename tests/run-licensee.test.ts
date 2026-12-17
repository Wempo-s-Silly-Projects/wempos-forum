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
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dropStoreFolders, formatIssue, workspacePackageDirs } from "../scripts/run-licensee.mjs";

test("dropStoreFolders keeps real packages and drops pnpm store folders", () => {
  const nodes = [
    { location: "node_modules/eslint", package: { name: "eslint" } },
    { location: "node_modules/.pnpm/eslint@10.17.0", package: {} },
    { location: "node_modules/.pnpm", package: { name: "" } },
    { location: "broken" },
  ];
  assert.deepEqual(
    dropStoreFolders(nodes).map((n) => n.location),
    ["node_modules/eslint"],
  );
});

test("formatIssue names the package, version and licence", () => {
  assert.equal(
    formatIssue({ name: "left-pad", version: "1.0.0", license: "WTFPL" }),
    "left-pad@1.0.0\n  NOT APPROVED\n  Terms: WTFPL",
  );
  assert.match(formatIssue({ name: "x", version: "1.0.0" }), /Terms: none listed/);
});

test("workspacePackageDirs adds plugins and themes that have a package.json", () => {
  const base = mkdtempSync(join(tmpdir(), "licensee-"));
  try {
    mkdirSync(join(base, "plugins", "with-pkg"), { recursive: true });
    writeFileSync(join(base, "plugins", "with-pkg", "package.json"), "{}");
    mkdirSync(join(base, "plugins", "no-pkg"), { recursive: true });
    mkdirSync(join(base, "themes", "dark"), { recursive: true });
    writeFileSync(join(base, "themes", "dark", "package.json"), "{}");
    assert.deepEqual(workspacePackageDirs(base).sort(), [
      base,
      join(base, "plugins", "with-pkg"),
      join(base, "themes", "dark"),
    ].sort());
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});
