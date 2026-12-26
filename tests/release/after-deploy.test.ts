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

import assert from "node:assert/strict";
import { test } from "node:test";
import { checkAfterDeploy } from "../../scripts/release/after-deploy.ts";
import { VERSION_CHECK } from "../../scripts/release/smoke/checks-deployment.ts";
import type { CheckResult, SmokeTarget } from "../../scripts/release/types.ts";

const target = { app: "forum", origin: "https://forum.test", headers: {}, commit: "a".repeat(40), migrations: [] } as const;
const version = (ok: boolean): CheckResult => ({ name: VERSION_CHECK.name, ok, ms: 1, detail: "" });

function world(arrivesAt: number) {
  const state = { clock: 0, depths: [] as SmokeTarget["depth"][] };
  return {
    state,
    options: {
      target, waitMs: 600_000, now: () => state.clock, sleep: async (ms: number) => { state.clock += ms; },
      smoke: async ({ depth }: SmokeTarget) => { state.depths.push(depth); return [version(state.clock >= arrivesAt)]; },
    },
  };
}

test("waits for the commit, then runs the full test once", async () => {
  const { state, options } = world(100_000);
  assert.ok((await checkAfterDeploy(options)).every(({ ok }) => ok));
  assert.equal(state.depths.at(-1), "full");
  assert.equal(state.depths.filter((depth) => depth === "full").length, 1);
});

test("a commit that never goes live is a failure", async () => {
  const { state, options } = world(Infinity);
  const [first] = await checkAfterDeploy(options);
  assert.equal(first?.ok, false);
  assert.match(first?.detail ?? "", /10 minutes/);
  assert.ok(!state.depths.includes("full"));
});

test("a version that is taken back a few minutes later is a failure", async () => {
  const { state, options } = world(0);
  const smoke = async (seen: SmokeTarget) => { state.depths.push(seen.depth); return [version(state.clock < 60_000)]; };
  const results = await checkAfterDeploy({ ...options, smoke, confirmMs: 420_000 });
  assert.deepEqual(results.map(({ ok }) => ok), [true, false]);
  assert.match(results[1]?.name ?? "", /later/);
  assert.ok((await checkAfterDeploy({ ...world(0).options, confirmMs: 420_000 })).every(({ ok }) => ok));
});
