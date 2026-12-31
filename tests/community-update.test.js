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

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { applyUpdate } from "../scripts/community-deploy.js";
import { listHashes, mergeConfig, pepperStep, planUpdate, unknownMigrations } from "../scripts/community-rules.js";

const hash = (text) => createHash("sha256").update(text).digest("hex");
const put = (root, path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), text);
};

function writeRelease(root, { version, oldFormat = false, files, config = {} }) {
  const settings = { "wrangler.jsonc": { name: "my-forum", vars: { VERSION: version }, ...config }, "package.json": { version } };
  const hashes = Object.fromEntries(Object.entries(files).map(([path, text]) => [path, hash(text)]));
  for (const [path, text] of Object.entries(files)) put(root, path, text);
  for (const [path, value] of Object.entries(settings)) put(root, path, JSON.stringify(value));
  put(root, "community.json", JSON.stringify({
    commit: version.repeat(8), version, settings,
    files: oldFormat ? hashes : listHashes(hashes),
  }));
}

function withCopy(before, after, run) {
  const base = mkdtempSync(join(tmpdir(), "community-update-"));
  try {
    writeRelease(join(base, "copy"), before);
    writeRelease(join(base, "next"), after);
    run(join(base, "copy"), join(base, "next"));
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
}

const ONE = { version: "1.0.0", files: { "worker.js": "one", "old.js": "old", "logo.svg": "logo" } };
const TWO = { version: "2.0.0", files: { "worker.js": "two", "logo.svg": "logo", "migrations/0002.sql": "sql" } };

for (const oldFormat of [false, true]) test(`an update brings new files, drops old ones and keeps the owner's${oldFormat ? " (first manifest format)" : ""}`, () => {
  withCopy({ ...ONE, oldFormat }, TWO, (copy, incoming) => {
    put(copy, "logo.svg", "my logo");
    put(copy, "notes.md", "mine");
    put(copy, "wrangler.jsonc", '// my notes\n{ "name": "cat-club", "vars": { "VERSION": "1.0.0" } }');

    const update = applyUpdate(copy, incoming);

    const read = (path) => readFileSync(join(copy, path), "utf8");
    assert.deepEqual(update, { from: "1.0.0", to: "2.0.0", kept: ["logo.svg"] });
    assert.equal(read("worker.js"), "two");
    assert.equal(read("migrations/0002.sql"), "sql");
    assert.equal(existsSync(join(copy, "old.js")), false);
    assert.equal(read("logo.svg"), "my logo");
    assert.equal(read("notes.md"), "mine");
    assert.deepEqual(JSON.parse(read("wrangler.jsonc")), { name: "cat-club", vars: { VERSION: "2.0.0" } });
    assert.equal(applyUpdate(copy, incoming), null);
  });
});

test("an update that clashes with an owner's edit changes nothing", () => {
  withCopy(ONE, TWO, (copy, incoming) => {
    put(copy, "worker.js", "my worker");
    assert.throws(() => applyUpdate(copy, incoming), /worker\.js/);
    assert.equal(readFileSync(join(copy, "worker.js"), "utf8"), "my worker");
    assert.equal(existsSync(join(copy, "migrations/0002.sql")), false);
    assert.equal(JSON.parse(readFileSync(join(copy, "community.json"), "utf8")).version, "1.0.0");
  });
});

test("a file the copy lost comes back when the new version changes it", () => {
  assert.deepEqual(planUpdate({}, { a: "1", b: "1" }, { a: "2", b: "1" }), { write: ["a"], remove: [], kept: ["b"], clashes: [] });
  assert.deepEqual(planUpdate({}, { a: "1" }, {}), { write: [], remove: [], kept: [], clashes: [] });
});

test("settings merge by binding: the owner's database stays, new limits arrive", () => {
  const base = { d1_databases: [{ binding: "FORUM_DB", database_id: "0" }], ratelimits: [{ name: "A", limit: 1 }] };
  const mine = { d1_databases: [{ binding: "FORUM_DB", database_id: "real" }], ratelimits: [{ name: "A", limit: 9 }] };
  const next = {
    d1_databases: [{ binding: "FORUM_DB", database_id: "0", migrations_dir: "migrations" }],
    ratelimits: [{ name: "A", limit: 1 }, { name: "B", limit: 2 }],
  };
  assert.deepEqual(mergeConfig(mine, base, next), {
    d1_databases: [{ binding: "FORUM_DB", database_id: "real", migrations_dir: "migrations" }],
    ratelimits: [{ name: "A", limit: 9 }, { name: "B", limit: 2 }],
  });
});

test("lists of words keep both sides' additions and the owner's removals", () => {
  assert.deepEqual(mergeConfig(["a", "mine"], ["a", "b"], ["a", "b", "new"]), ["a", "new", "mine"]);
});

test("a pepper is only ever made for a forum with no members", () => {
  assert.equal(pepperStep(["PASSWORD_PEPPER"], 5), "keep");
  assert.equal(pepperStep(["SETUP_SECRET"], 0), "make");
  assert.equal(pepperStep([], 1), "stop");
  assert.equal(pepperStep([], Number.NaN), "stop");
});

test("spots a database that is newer than the code", () => {
  assert.deepEqual(unknownMigrations(["0001.sql", "0003.sql"], ["0001.sql", "0002.sql"]), ["0003.sql"]);
});

// Copies built on 2026-12-29 ran these two, and no version has them anymore.
test("a copy that ran a dropped migration can still update", () => {
  const ran = ["0001.sql", "0133_auth_epoch.sql", "0260_owner_tools.sql"];
  assert.deepEqual(unknownMigrations(ran, ["0001.sql"]), []);
  assert.deepEqual(unknownMigrations([...ran, "9999_newer.sql"], ["0001.sql"]), ["9999_newer.sql"]);
});
