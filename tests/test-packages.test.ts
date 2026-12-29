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

// scripts/test-packages.ts: which packages the test runner loads as one file.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { bundlePackages, shippedOf } from "../scripts/test-packages.ts";

const ROOT = join(import.meta.dirname, "..");

function folder(t: TestContext): string {
  const path = mkdtempSync(join(tmpdir(), "test-packages-"));
  t.after(() => { rmSync(path, { recursive: true, force: true }); });
  return path;
}

test("only packages the forum ships count, with any path inside them", (t) => {
  const root = folder(t);
  writeFileSync(join(root, "package.json"), JSON.stringify({ dependencies: { "cookie-es": "1", "@a/b": "1" }, devDependencies: { eslint: "1" } }));
  assert.deepEqual(shippedOf(root, ["eslint", "node:fs", "./cookie-es", "@a/c", "@a/b/deep/er", "cookie-es", "cookie-es"]), ["@a/b/deep/er", "cookie-es"]);
});

test("a bundle does what its package does, and one that exports less isn't used", async (t) => {
  const cache = folder(t);
  // Node finds names in secure-json-parse that a bundle doesn't have.
  const names = ["secure-json-parse", "strip-bom"];
  const file = bundlePackages(ROOT, cache, "key", names);
  assert.ok(file);
  const map = JSON.parse(readFileSync(file, "utf8")) as Record<string, string>;
  assert.deepEqual(Object.keys(map), ["strip-bom"]);
  const bundled = await import(map["strip-bom"] ?? "") as { default: (text: string) => string };
  assert.equal(bundled.default("\uFEFFhi"), "hi");
  assert.equal(bundlePackages(ROOT, cache, "key", names), file, "made once");
  assert.notEqual(bundlePackages(ROOT, cache, "key", ["strip-bom"]), file, "other imports, other bundles");
});

test("no packages or no bundler means the tests load the originals", (t) => {
  const root = folder(t);
  writeFileSync(join(root, "package.json"), "{}");
  assert.equal(bundlePackages(root, join(root, "cache"), "key", []), null);
  assert.equal(bundlePackages(root, join(root, "cache"), "key", ["strip-bom"]), null);
});
