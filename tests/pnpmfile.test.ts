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

// .pnpmfile.cjs runs its housekeeping when pnpm loads it. Each test copies it
// into a scratch folder laid out like a forum checkout and loads it there.

import { test } from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const PNPMFILE = join(dirname(fileURLToPath(import.meta.url)), "..", ".pnpmfile.cjs");

function scratchCheckout(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "pnpmfile-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  copyFileSync(PNPMFILE, join(root, ".pnpmfile.cjs"));
  return root;
}

function loadPnpmfile(root: string, cwd = root, argv: readonly string[] = []) {
  const script = `process.argv.push(...${JSON.stringify(argv)}); require(${JSON.stringify(join(root, ".pnpmfile.cjs"))});`;
  return execFileSync(process.execPath, ["-e", script], { cwd, encoding: "utf8" });
}

test("an npm-made node_modules is emptied but the folder itself stays", (t) => {
  const root = scratchCheckout(t);
  mkdirSync(join(root, "node_modules", "left-pad"), { recursive: true });
  writeFileSync(join(root, "node_modules", ".package-lock.json"), "{}");

  const out = loadPnpmfile(root);

  assert.ok(existsSync(join(root, "node_modules")), "node_modules folder kept");
  assert.deepEqual(readdirSync(join(root, "node_modules")), []);
  assert.match(out, /made by npm or yarn/);
});

test("a yarn-made node_modules is emptied too", (t) => {
  const root = scratchCheckout(t);
  mkdirSync(join(root, "node_modules", "lodash"), { recursive: true });
  writeFileSync(join(root, "node_modules", ".yarn-integrity"), "{}");

  loadPnpmfile(root);

  assert.deepEqual(readdirSync(join(root, "node_modules")), []);
});

test("a pnpm-made node_modules is left alone", (t) => {
  const root = scratchCheckout(t);
  mkdirSync(join(root, "node_modules", ".pnpm"), { recursive: true });
  writeFileSync(join(root, "node_modules", ".modules.yaml"), "layoutVersion: 5\n");

  const out = loadPnpmfile(root);

  assert.deepEqual(readdirSync(join(root, "node_modules")).sort(), [".modules.yaml", ".pnpm"]);
  assert.equal(out, "");
});

test("an empty retired api/vendor folder is removed", (t) => {
  const root = scratchCheckout(t);
  mkdirSync(join(root, "api", "vendor", "nested"), { recursive: true });

  loadPnpmfile(root);

  assert.ok(!existsSync(join(root, "api", "vendor")));
  assert.ok(existsSync(join(root, "api")), "api/ itself is untouched");
});

test("a retired folder that still holds someone's file is kept", (t) => {
  const root = scratchCheckout(t);
  mkdirSync(join(root, "api", "vendor"), { recursive: true });
  writeFileSync(join(root, "api", "vendor", "notes.txt"), "mine");

  loadPnpmfile(root);

  assert.ok(existsSync(join(root, "api", "vendor", "notes.txt")));
});

test("pnpm inside a standalone plugin re-runs itself once with --ignore-workspace", (t) => {
  const root = scratchCheckout(t);
  const plugin = join(root, "plugins", "discourse-solved");
  mkdirSync(join(plugin, "assets"), { recursive: true });
  writeFileSync(join(plugin, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
  // A stand-in for the pnpm binary: it loads the pnpmfile like pnpm does,
  // then reports the arguments it got.
  const fakePnpm = join(root, "bin", "pnpm");
  mkdirSync(dirname(fakePnpm));
  writeFileSync(fakePnpm, `require(${JSON.stringify(join(root, ".pnpmfile.cjs"))});\nconsole.log("ARGS " + process.argv.slice(2).join(" "));\n`);

  const out = execFileSync(process.execPath, [fakePnpm, "install"], { cwd: join(plugin, "assets"), encoding: "utf8" });

  assert.match(out, /Re-executing with --ignore-workspace/);
  assert.deepEqual(out.match(/^ARGS .*$/gm), ["ARGS --ignore-workspace install"]);
});

test("a plugin without its own lockfile stays in the workspace", (t) => {
  const root = scratchCheckout(t);
  const plugin = join(root, "plugins", "poll");
  mkdirSync(plugin, { recursive: true });

  const out = loadPnpmfile(root, plugin, ["/usr/bin/pnpm", "install"]);

  assert.doesNotMatch(out, /ignore-workspace/);
});

// docs/typescript.md: typescript-eslint supports TypeScript <6.1 only, so its
// packages get the TypeScript 6 API package while the root `tsc` stays 7.
interface PackageManifest {
  dependencies: Record<string, string>;
  peerDependencies: Record<string, string>;
  peerDependenciesMeta: Record<string, unknown>;
}
function readPackageVia(root: string, pkg: unknown): PackageManifest {
  const script = `const { hooks } = require(${JSON.stringify(join(root, ".pnpmfile.cjs"))});
process.stdout.write(JSON.stringify(hooks.readPackage(${JSON.stringify(pkg)})));`;
  return JSON.parse(execFileSync(process.execPath, ["-e", script], { cwd: root, encoding: "utf8" }));
}

test("typescript-eslint packages get the TypeScript 6 API instead of a typescript peer", (t) => {
  const root = scratchCheckout(t);
  const out = readPackageVia(root, {
    name: "@typescript-eslint/typescript-estree",
    dependencies: { debug: "^4" },
    peerDependencies: { typescript: ">=4.8.4 <6.1.0" },
    peerDependenciesMeta: { typescript: { optional: true } },
  });
  assert.equal(out.dependencies.typescript, "npm:@typescript/typescript6@6.0.2");
  assert.equal(out.dependencies.debug, "^4");
  assert.equal("typescript" in out.peerDependencies, false);
  assert.equal("typescript" in out.peerDependenciesMeta, false);
});

test("packages outside typescript-eslint keep their typescript peer", (t) => {
  const root = scratchCheckout(t);
  const pkg = { name: "some-tool", peerDependencies: { typescript: "*" } };
  assert.deepEqual(readPackageVia(root, pkg), pkg);
});
