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

// The lab wires the Workers from its own map (bindings.mjs). These tests hold
// that map to each repo's real wrangler config, so a wrong service, entrypoint
// or caller name in a config fails here instead of on the live sites.
import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { existsSync, realpathSync } from "node:fs";
import { join } from "node:path";
import {
  DOORS, FORUM_ROOT, RATE_LIMITS, REPOS, SERVICE_BINDINGS, WORKER_NAMES, missingRepos, workersFor,
} from "./bindings.mjs";
import { bundleWorker } from "./boot.mjs";

const absent = missingRepos();
const SKIP_ALL = absent.length ? `sibling repos not checked out: ${absent.join(", ")}` : false;
const requireHere = createRequire(realpathSync(join(FORUM_ROOT, "package.json")));

// The deployed name of each Worker, as other Workers bind to it.
const SERVICES = { forum: "wempos-forum", accounts: "accounts", blog: "wempos-blog", chat: "wempo-chat" };

function readConfig(worker) {
  const { unstable_readConfig: read } = requireHere("wrangler");
  const file = ["wrangler.toml", "wrangler.jsonc"].map((name) => join(REPOS[worker], name)).find((path) => existsSync(path));
  return read({ config: file }, { hideWarnings: true });
}

const byBinding = (list) => [...list].sort((a, b) => a.binding.localeCompare(b.binding));

describe("sign-in lab: the map matches the real wrangler configs", { skip: SKIP_ALL }, () => {
  for (const worker of WORKER_NAMES) {
    test(`${worker}: service name, bindings, entrypoints and caller names`, () => {
      const config = readConfig(worker);
      assert.equal(config.name, SERVICES[worker]);
      const real = config.services.map(({ binding, service, entrypoint, props }) => ({ binding, service, entrypoint, caller: props?.caller }));
      const mapped = SERVICE_BINDINGS[worker].map(({ names, door, caller }) => ({
        binding: names[0], service: SERVICES[DOORS[door].worker], entrypoint: DOORS[door].entrypoint, caller,
      }));
      assert.deepEqual(byBinding(real), byBinding(mapped));
    });

    test(`${worker}: rate limits`, () => {
      const real = Object.fromEntries(readConfig(worker).ratelimits.map(({ name, simple }) => [name, simple.limit]));
      for (const [name, limit] of Object.entries(RATE_LIMITS[worker])) assert.equal(real[name], limit, name);
    });
  }

  test("every door is exported by the Worker that answers it", async () => {
    const roots = { ...REPOS, nodeModules: {} };
    assert.ok(workersFor(roots).forum.entry);
    for (const { worker, entrypoint } of Object.values(DOORS)) {
      const { exports } = await bundleWorker(worker, roots);
      assert.ok(exports.includes(entrypoint), `${worker} doesn't export ${entrypoint}`);
    }
  });
});
