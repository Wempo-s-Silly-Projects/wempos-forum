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

// scripts/lock-prints.js decides which package updates a test may sit out.
import assert from "node:assert/strict";
import test from "node:test";
import { installed, readLock } from "../scripts/lock-prints.js";
import { packageAt } from "../scripts/package-paths.js";

const LOCK = `lockfileVersion: '9.0'

settings:
  autoInstallPeers: false

importers:

  .:
    dependencies:
      '@s/one':
        specifier: ^1.0.0
        version: 1.0.0(peer@3.0.0)
      other:
        specifier: npm:real@2.0.0
        version: real@2.0.0
    devDependencies:
      two:
        specifier: 2.0.0
        version: 2.0.0

packages:

  '@s/one@1.0.0':
    resolution: {integrity: sha512-a}
    peerDependencies:
      peer: '*'

  deep@1.0.0:
    resolution: {integrity: sha512-b}

  mid@1.0.0:
    resolution: {integrity: sha512-c}

  peer@3.0.0:
    resolution: {integrity: sha512-d}

  real@2.0.0:
    resolution: {integrity: sha512-e}

  two@2.0.0:
    resolution: {integrity: sha512-f}

snapshots:

  '@s/one@1.0.0(peer@3.0.0)':
    dependencies:
      mid: 1.0.0
      peer: 3.0.0

  deep@1.0.0: {}

  mid@1.0.0:
    optionalDependencies:
      deep: 1.0.0

  peer@3.0.0:
    dependencies:
      mid: 1.0.0

  real@2.0.0: {}

  two@2.0.0: {}
`;

function lockOf(text) {
  const lock = readLock(text);
  assert.ok(lock);
  return lock;
}

const NAMES = ["@s/one", "other", "two"];
function changedBy(edit) {
  const text = edit(LOCK);
  assert.notEqual(text, LOCK);
  const [before, after] = [lockOf(LOCK), lockOf(text)];
  return NAMES.filter((name) => before.print(name) !== after.print(name));
}

test("a package changes with what it brings along, and with nothing else", () => {
  assert.deepEqual(lockOf(LOCK).names, NAMES);
  assert.deepEqual(changedBy((text) => text.replaceAll("two@2.0.0", "two@2.0.1").replace("version: 2.0.0", "version: 2.0.1")), ["two"]);
  assert.deepEqual(changedBy((text) => text.replaceAll("deep@1.0.0", "deep@1.0.1").replace("deep: 1.0.0", "deep: 1.0.1")), ["@s/one"], "two steps down");
  assert.deepEqual(changedBy((text) => text.replace("sha512-d", "sha512-x")), ["@s/one"], "the same version with another content");
  assert.deepEqual(changedBy((text) => text.replace("sha512-e", "sha512-x")), ["other"], "installed under another name");
});

test("a package nobody asked for by name is known by every version there is", () => {
  const before = lockOf(LOCK);
  assert.equal(before.print("deep"), null);
  const updated = lockOf(LOCK.replace("sha512-b", "sha512-x"));
  assert.notEqual(before.anywhere("deep"), updated.anywhere("deep"));
  assert.notEqual(before.anywhere("mid"), updated.anywhere("mid"));
  assert.equal(before.anywhere("real"), updated.anywhere("real"));
  assert.equal(before.anywhere("not-there"), updated.anywhere("not-there"));
  assert.notEqual(before.anywhere("not-there"), lockOf(`${LOCK}\n  not-there@1.0.0: {}\n`).anywhere("not-there"));
});

test("a package known by a second name changes with the package behind it", () => {
  assert.notEqual(lockOf(LOCK).anywhere("other"), lockOf(LOCK.replace("sha512-e", "sha512-x")).anywhere("other"), "asked for by package.json");
  const nested = LOCK.replace("  mid@1.0.0:\n    optionalDependencies:\n      deep: 1.0.0", "  mid@1.0.0:\n    dependencies:\n      second: real@2.0.0");
  assert.notEqual(nested, LOCK);
  assert.notEqual(lockOf(nested).anywhere("second"), lockOf(nested.replace("sha512-e", "sha512-x")).anywhere("second"), "brought along by another package");
  assert.equal(lockOf(nested).anywhere("second"), lockOf(nested.replace("sha512-f", "sha512-x")).anywhere("second"));
});

test("a lockfile that can't be read this way gives no answer, and a gap in it counts as the whole file", () => {
  assert.equal(readLock(LOCK.replace("'9.0'", "'10.0'")), null);
  assert.equal(readLock(LOCK.replace("  .:\n", "  other:\n    {}\n\n  .:\n")), null);
  assert.equal(readLock("not a lockfile"), null);
  const gap = LOCK.replace("  deep@1.0.0: {}\n\n", "");
  assert.notEqual(lockOf(gap).print("@s/one"), lockOf(gap.replace("sha512-f", "sha512-x")).print("@s/one"));
});

test("the forum's own lockfile can be read, every package of it", () => {
  const { text, lock } = installed(new URL("..", import.meta.url).pathname);
  assert.ok(lock, "pnpm changed its lockfile: scripts/lock-prints.js has to learn the new layout");
  const other = lockOf(text.replace("autoInstallPeers", "autoInstallPeer"));
  assert.notEqual(lock.settings, other.settings);
  assert.deepEqual(lock.names.filter((name) => lock.print(name) !== other.print(name)), [], "a package that counts as the whole file");
});

test("a path in node_modules says whose it is", () => {
  const at = (path, listed = false) => packageAt(path, listed);
  assert.equal(at("/two/lib/a.js"), "two");
  assert.equal(at("/@s/one/package.json"), "@s/one");
  assert.equal(at("/.pnpm/mid@1.0.0/node_modules/mid/a.js"), "?mid");
  assert.equal(at("/.pnpm/mid@1.0.0/node_modules/@s/deep"), "?@s/deep");
  assert.equal(at("/.pnpm/node_modules/mid"), "?mid");
  assert.equal(at("/.pnpm/@s+one@1.0.0_peer@3.0.0/node_modules", true), "?@s/one");
  assert.equal(at("/.cache/x"), null);
  for (const folder of ["", "/.pnpm", "/.pnpm/node_modules", "/@s"]) {
    assert.equal(at(folder), null, `walked through ${folder}`);
    assert.equal(at(folder, true), "*", `listed ${folder}`);
  }
  assert.equal(at("/.pnpm/lock.yaml"), "*");
  assert.equal(at("/.bin/two"), "*");
});
