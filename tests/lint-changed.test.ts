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

// scripts/lint-changed.ts skips files whose key hasn't changed, so whatever can
// change a file's lint result has to change its key.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { keyMaker, sharedBy } from "../scripts/lint-changed.ts";

const VERSIONS = { "@types/two": "1.0.0", deep: "1.0.0", eslint: "1.0.0", one: "1.0.0", two: "1.0.0" };
function lockfile(versions: Record<string, string>): string {
  const all = Object.entries(versions);
  const quoted = (name: string): string => (name.startsWith("@") ? `'${name}'` : name);
  return [
    "lockfileVersion: '9.0'", "", "importers:", "", "  .:", "    dependencies:",
    ...all.filter(([name]) => name !== "deep").flatMap(([name, version]) => [`      ${quoted(name)}:`, "        specifier: '*'", `        version: ${version}`]),
    "", "packages:", "", ...all.flatMap(([name, version]) => [`  ${quoted(`${name}@${version}`)}:`, "    resolution: {integrity: x}", ""]),
    "snapshots:", "", ...all.flatMap(([name, version]) => [`  ${quoted(`${name}@${version}`)}:${name === "one" ? `\n    dependencies:\n      deep: ${versions.deep ?? ""}` : " {}"}`, ""]),
  ].join("\n");
}

test("a file is linted again for its own text, what it imports and the packages in sight", (t) => {
  const root = mkdtempSync(join(tmpdir(), "lint-keys-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const declarations = join(root, "declarations");
  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  };
  const FILES = ["far.ts", "near.ts", "plain.ts", "user.ts"];
  const install = (changed: Record<string, string>): void => write("node_modules/.pnpm/lock.yaml", lockfile({ ...VERSIONS, ...changed }));
  const keys = (): string[] => {
    const keyOf = keyMaker(root, declarations, sharedBy(root));
    return FILES.map(keyOf);
  };
  write("package.json", '{"type":"module"}');
  write("eslint.config.js", 'import x from "eslint/config";');
  write("near.ts", 'import { One } from "one/sub"; export const near = (): One => new One();');
  write("declarations/near.d.ts", 'import { One } from "one/sub"; export declare const near: () => One;');
  write("far.ts", 'import { near } from "./near.ts"; near();');
  write("user.ts", 'import two from "two"; two();');
  write("plain.ts", "export const plain = 1;");
  install({});
  const start = keys();
  const relinted = (): string[] => { const now = keys(); return FILES.filter((_, index) => now[index] !== start[index]); };
  assert.deepEqual(relinted(), []);

  install({ one: "1.0.1" });
  assert.deepEqual(relinted(), ["far.ts", "near.ts"], "also who only sees the package's types through another file");
  install({ deep: "1.0.1" });
  assert.deepEqual(relinted(), ["far.ts", "near.ts"], "a package the package brings along");
  install({ "@types/two": "1.0.1" });
  assert.deepEqual(relinted(), ["user.ts"], "types that come in a package of their own");
  install({ eslint: "1.0.1" });
  assert.deepEqual(relinted(), FILES);
  install({ three: "1.0.0" });
  assert.deepEqual(relinted(), FILES, "one more package that an import can find");
  write("node_modules/.pnpm/lock.yaml", lockfile(VERSIONS).replace("9.0", "10.0"));
  assert.deepEqual(relinted(), FILES);
  install({});

  write("declarations/near.d.ts", 'import { One } from "one/sub"; export declare const near: (n: number) => One;');
  assert.deepEqual(relinted(), ["far.ts"]);
});
