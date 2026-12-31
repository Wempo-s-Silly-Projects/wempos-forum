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

// beta2.wempos-forum.com, the pnpm 13 experiment: it must not be able to touch
// beta or the live site, and nobody may get in around Cloudflare Access.
import assert from "node:assert/strict";
import { test } from "node:test";
import { unstable_readConfig as readConfig } from "wrangler";
import { requireBeta2 } from "../scripts/release/deploy.js";
import { isOurs, readIdentity } from "../scripts/release/route.js";

const config = new URL("../wrangler.toml", import.meta.url).pathname;
const root = new URL("..", import.meta.url).pathname;
const [live, beta, beta2] = [undefined, "beta", "beta2"].map((env) => readConfig({ config, env }));

test("beta2 has its own name, address, database and rate limits", async () => {
  assert.equal(beta2.name, "wempos-forum-beta2");
  assert.deepEqual(beta2.routes.map((route) => ({ ...route })), [{ pattern: "beta2.wempos-forum.com", custom_domain: true }]);
  assert.equal(beta2.vars.SITE_ORIGIN, "https://beta2.wempos-forum.com");
  assert.equal(beta2.vars.ADMIN_ORIGIN, undefined);
  assert.equal(isOurs(await readIdentity(root, "beta2")), false);
  const others = [live, beta, beta.previews];
  const taken = new Set(others.flatMap((site) => [...site.d1_databases.map((d) => d.database_id), ...site.ratelimits.map((r) => r.namespace_id)]));
  assert.deepEqual(beta2.d1_databases.map((d) => d.binding), ["FORUM_DB"]);
  for (const id of [...beta2.d1_databases.map((d) => d.database_id), ...beta2.ratelimits.map((r) => r.namespace_id)]) assert.ok(!taken.has(id), id);
  assert.deepEqual(beta2.ratelimits.map((r) => r.name).sort(), beta.ratelimits.map((r) => r.name).sort());
});

test("beta2 takes nothing the live site needs, and has no address Access doesn't cover", () => {
  assert.deepEqual([beta2.migrations, beta2.durable_objects.bindings, beta2.r2_buckets, beta2.services, beta2.triggers.crons], [[], [], [], [], []]);
  assert.equal(beta2.ai, undefined);
  assert.deepEqual([beta2.workers_dev, beta2.preview_urls], [false, false]);
});

test("the pnpm-13 branch deploys beta2 and nothing else, and nothing else deploys beta2", () => {
  const build = (branch) => ({ WORKERS_CI: "1", WORKERS_CI_BRANCH: branch });
  requireBeta2(build("pnpm-13"), "beta2", false);
  for (const env of [undefined, "beta", "preview"]) assert.throws(() => requireBeta2(build("pnpm-13"), env, true), /may only deploy/);
  assert.throws(() => requireBeta2(build("development"), "beta2", false), /only a build of the branch/);
  assert.throws(() => requireBeta2({}, "beta2", false), /--by-hand/);
  requireBeta2({}, "beta2", true);
  requireBeta2(build("development"), "beta", false);
  requireBeta2(build("production"), undefined, false);
});
