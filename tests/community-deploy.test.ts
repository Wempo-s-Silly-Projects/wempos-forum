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

// Runs the real deploy script of a community copy against a stand-in for
// wrangler, to pin the order of its steps and every case where it must stop
// before touching a running forum. Nothing here reaches Cloudflare. How a copy
// updates itself is in community-deploy-update.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { deployCopy, REAL_ID, windows } from "./helpers/community-copy.ts";
import type { Cloud } from "./helpers/community-copy.ts";

test("an empty account: makes the database, migrates, then deploys with a new pepper and a build stamp", { skip: windows }, () => {
  const { status, output, calls, did, config } = deployCopy({});
  assert.equal(status, 0, output);
  assert.deepEqual(did, ["d1 list", "d1 create", "d1 list", "secret", "d1 migrations", "secret", "deploy"]);
  assert.ok(config.includes(REAL_ID));
  const last = calls.at(-1);
  assert.match(last?.pepper ?? "", /^[0-9a-f]{64}$/);
  assert.ok(last?.args.includes("COMMIT_SHA:abcdef0"));
  assert.ok(!output.includes(last?.pepper ?? "?"), "the pepper is never printed");
});

test("a database that is already there is reused, by ID or by name", { skip: windows }, () => {
  assert.deepEqual(deployCopy({}, REAL_ID).did, ["secret", "d1 migrations", "secret", "deploy"]);
  const byName = deployCopy({ databases: [{ name: "cat-data", uuid: REAL_ID }] });
  assert.ok(!byName.did.includes("d1 create"));
  assert.ok(byName.config.includes(REAL_ID));
});

test("a running forum keeps its pepper", { skip: windows }, () => {
  const { status, calls } = deployCopy({ secrets: ["PASSWORD_PEPPER", "SETUP_SECRET"], members: 9, applied: ["0001_first.sql"] }, REAL_ID);
  assert.equal(status, 0);
  assert.ok(!calls.at(-1)?.args.includes("--secrets-file"));
});

for (const [name, cloud, words] of [
  ["the pepper is missing but people have joined", { secrets: ["SETUP_SECRET"], members: 3 }, /PASSWORD_PEPPER is missing/],
  ["Cloudflare can't say which secrets exist", { secrets: "down", members: 0 }, /10013/],
  ["the database is newer than the code", { secrets: [], applied: ["0001_first.sql", "0002_later.sql"] }, /0002_later\.sql/],
] as const) {
  test("changes nothing when " + name, { skip: windows }, () => {
    const { status, output, did } = deployCopy({ ...cloud, ...("applied" in cloud ? { applied: [...cloud.applied] } : {}) } as Cloud, REAL_ID);
    assert.equal(status, 1);
    assert.match(output, words);
    assert.ok(!did.includes("deploy"));
    assert.ok(!did.includes("d1 migrations"));
  });
}

test("a pepper made by another build in the meantime is kept", { skip: windows }, () => {
  const { status, output, calls } = deployCopy({ meanwhile: { secrets: ["PASSWORD_PEPPER"], members: 1 } }, REAL_ID);
  assert.equal(status, 0, output);
  assert.ok(!calls.at(-1)?.args.includes("--secrets-file"));
});

test("a newer build that migrated in the meantime isn't replaced", { skip: windows }, () => {
  const { status, output, did } = deployCopy({ meanwhile: { applied: ["0001_first.sql", "0002_later.sql"] } }, REAL_ID);
  assert.equal(status, 1);
  assert.match(output, /0002_later\.sql/);
  assert.ok(!did.includes("deploy"));
});

test("an owner's own edit changes the version stamp, so browsers fetch it", { skip: windows }, () => {
  const stamp = (text: string) => deployCopy({}, REAL_ID, (_base, copy) => {
    writeFileSync(join(copy, "migrations/0001_first.sql"), text);
    return { FORUM_JUST_UPDATED: "1" };
  }).calls.at(-1)?.args.find((arg) => arg.startsWith("VERSION:"));
  assert.equal(stamp(""), undefined);
  assert.match(stamp("-- mine") ?? "", /^VERSION:a\+my\.[0-9a-f]{8}$/);
  assert.notEqual(stamp("-- mine"), stamp("-- mine too"));
});
