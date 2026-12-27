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

// What scripts/release/gate.ts says about the settings wrangler would use.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { formatGate, isGreen } from "../../scripts/release/gate.ts";
import { CONFIG } from "./gate-fixtures.ts";
import { assertStops, run, setup } from "./gate-setup.ts";

const CONFIG_CASES: readonly (readonly [string, string, string, string, RegExp])[] = [
  ["another worker", 'name = "wempos-forum"\n', 'name = "other"\n', "same worker", /top-level name/],
  ["another route", '"wempos-forum.com", c', '"www.wempos-forum.com", c', "same worker", /top-level routes/],
  ["another database", '"prod-id"', '"new-id"', "same worker", /top-level d1/],
  ["an empty version", 'VERSION = "6.0 Alpha 3"\n\n[[d1', 'VERSION = " "\n\n[[d1', "release settings", /VERSION is empty/],
  ["maintenance mode", "[vars]\n", '[vars]\nMAINTENANCE_MODE = "on"\n', "release settings", /MAINTENANCE_MODE/],
  ["every script through the Worker", "[vars]\n", '[assets]\nrun_worker_first = true\n\n[vars]\n', "release settings", /run_worker_first/],
  ["a route list without the scripts", "[vars]\n", '[assets]\nrun_worker_first = ["/*", "!/fonts/*"]\n\n[vars]\n', "release settings", /run_worker_first/],
  ["maintenance mode set to off", "[vars]\n", '[vars]\nMAINTENANCE_MODE = "off"\n', "release settings", /MAINTENANCE_MODE/],
];
for (const [what, from, to, name, detail] of CONFIG_CASES) {
  test(`wrangler.toml with ${what} stops`, async (t) => {
    const state = setup(t);
    assert.ok(CONFIG.includes(from));
    assertStops(await run(state, state.repo.commit({ "wrangler.toml": CONFIG.replace(from, to) })), name, detail);
  });
}

test("an acknowledged change passes, but only that one", async (t) => {
  const state = setup(t);
  const commit = state.repo.commit({ "wrangler.toml": CONFIG.replace('"prod-id"', '"new-id"') });
  assert.ok(isGreen(await run(state, commit, { acknowledge: ["d1"] })));
  assertStops(await run(state, commit, { acknowledge: ["name"] }), "same worker", /top-level d1/);
});

test("beta's settings on top stop even when acknowledged", async (t) => {
  const state = setup(t);
  const commit = state.repo.commit({ "wrangler.toml": CONFIG.replace('"prod-id"', '"beta-id"') });
  assertStops(await run(state, commit, { acknowledge: ["d1"] }), "release settings", /\[env\.beta\]'s database/);
});

test("a wrangler.toml that doesn't parse stops", async (t) => {
  const state = setup(t);
  const results = await run(state, state.repo.commit({ "wrangler.toml": "name = \n[[" }));
  assert.equal(isGreen(results), false);
  assert.equal(results.find(({ name }) => name === "release settings")?.ok, false);
});

test("whatever makes wrangler read another config stops", async (t) => {
  const state = setup(t);
  assertStops(await run(state, state.live, {}, { CLOUDFLARE_ENV: "beta" }), "release settings", /CLOUDFLARE_ENV/);
  const ignoring = state.repo.commit({ ".gitignore": ".env\n.wrangler/\n" });
  writeFileSync(join(state.repo.root, ".env"), "SECRET_THING=hunter2\nCLOUDFLARE_ENV=beta\n");
  const results = await run(state, ignoring);
  assertStops(results, "release settings", /set in \.env/);
  assert.doesNotMatch(formatGate(results), /hunter2/);
  writeFileSync(join(state.repo.root, ".env"), "");
  mkdirSync(join(state.repo.root, ".wrangler/deploy"), { recursive: true });
  writeFileSync(join(state.repo.root, ".wrangler/deploy/config.json"), "{}");
  assertStops(await run(state, ignoring), "release settings", /would be used instead/);
});
