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

// How a community copy brings in a new version of the forum when it deploys, and
// what it does when another build got there first, against the same stand-in for wrangler as community-deploy.test.ts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { deployCopy, publishTwo, REAL_ID, ROOT, windows } from "./helpers/community-copy.ts";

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

test("a build brings the newest version in, keeps the database, and says how to stay on it", { skip: windows }, () => {
  let second = "";
  const { status, output, calls, did, config } = deployCopy({ secrets: ["PASSWORD_PEPPER"], members: 9, applied: ["0001_first.sql"] }, REAL_ID, (base) => {
    const published = publishTwo(base);
    second = published.second;
    return { FORUM_UPSTREAM: published.upstream };
  });
  assert.equal(status, 0, output);
  assert.equal(did.filter((name) => name === "deploy").length, 1);
  assert.ok(calls.at(-1)?.args.includes("COMMIT_SHA:2222222"));
  assert.ok(output.includes("FORUM_VERSION with the value " + second));
  assert.ok(config.includes(REAL_ID));
  assert.equal(JSON.parse(config).name, "cat-club");
});

test("FORUM_VERSION stays on that version, not on the repository's older one", { skip: windows }, () => {
  const { status, output, calls } = deployCopy({ secrets: ["PASSWORD_PEPPER"], members: 9 }, REAL_ID, (base) => {
    const { upstream, first } = publishTwo(base);
    return { FORUM_UPSTREAM: upstream, FORUM_VERSION: first };
  });
  assert.equal(status, 0, output);
  assert.ok(calls.at(-1)?.args.includes("COMMIT_SHA:1111111"));
  const bad = deployCopy({}, REAL_ID, () => ({ FORUM_VERSION: "off" }));
  assert.equal(bad.status, 1);
  assert.deepEqual(bad.did, []);
});

test("a version from before self-updating is refused, not run", { skip: windows }, () => {
  const { status, did } = deployCopy({ secrets: ["PASSWORD_PEPPER"], members: 9 }, REAL_ID, (base) => {
    const { upstream } = publishTwo(base);
    const git = (...args: string[]) => execFileSync("git", ["-C", upstream, "-c", "user.name=t", "-c", "user.email=t@example.org", ...args]);
    const path = join(upstream, "community.json");
    writeFileSync(path, readFileSync(path, "utf8").replace('"branch":"community",', ""));
    git("commit", "--quiet", "-am", "old");
    return { FORUM_UPSTREAM: upstream };
  });
  assert.equal(status, 1);
  assert.deepEqual(did, []);
});

test("the update script imports only what every older copy already has installed", () => {
  for (const name of ["community-deploy.ts", "community-rules.ts"]) {
    const sources = [...readFileSync(join(ROOT, "scripts", name), "utf8").matchAll(/^(?:import|export) .*?from "([^"]+)"/gms)].map(([, from]) => from);
    for (const from of sources) assert.match(from ?? "", /^node:|^wrangler$|^\.\/community-rules\.ts$/, `${name} imports ${from}`);
  }
});
