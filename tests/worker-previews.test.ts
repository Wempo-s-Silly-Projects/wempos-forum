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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-tests.json (docs/typescript.md)
// Worker Previews (trial, 2026-12-17): each git branch gets its own Preview
// URL under the BETA Worker, built with `pnpm run preview:beta`
// (= `wrangler preview --env beta`). These pins keep Previews away from prod:
// - prod's top level has no `previews` block, so a run that forgets
//   `--env beta` stops in CI instead of uploading under wempos-forum;
// - every Preview binding points at beta's own resources, never prod's;
// - no service bindings (they'd call a deployed Worker, maybe prod's).
// Docs: https://developers.cloudflare.com/workers/previews/compare-workflows/#wrangler-environments
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unstable_readConfig } from "wrangler";

const configPath = new URL("../wrangler.toml", import.meta.url).pathname;
const prod = unstable_readConfig({ config: configPath });
const beta = unstable_readConfig({ config: configPath, env: "beta" });
const previews = beta.previews;
const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));

test("prod's top level has no previews block", () => {
  assert.equal(prod.name, "wempos-forum");
  assert.equal(prod.previews, undefined);
});

test("beta defines a previews block", () => {
  assert.equal(beta.name, "wempos-forum-beta");
  assert.ok(previews && typeof previews === "object");
});

test("Preview D1 bindings are beta's databases, never prod's", () => {
  const prodIds = new Set(prod.d1_databases.map((d) => d.database_id));
  const betaIds = new Map(beta.d1_databases.map((d) => [d.binding, d.database_id]));
  assert.deepEqual(previews.d1_databases.map((d) => d.binding).sort(), ["FORUM_DB", "SEARCH_DB"]);
  for (const d of previews.d1_databases) {
    assert.ok(!prodIds.has(d.database_id), `${d.binding} must not be a prod database`);
    assert.equal(d.database_id, betaIds.get(d.binding), `${d.binding} uses beta's database`);
  }
});

test("Preview R2 is beta's bucket", () => {
  const betaBuckets = new Set((beta.r2_buckets || []).map((b) => b.bucket_name));
  for (const b of previews.r2_buckets || []) assert.ok(betaBuckets.has(b.bucket_name), b.bucket_name);
});

test("Previews have no service bindings, routes or Accounts", () => {
  assert.equal((previews.services || []).length, 0);
  assert.equal(previews.routes, undefined);
  assert.equal(previews.vars.ACCOUNTS_ORIGIN, undefined);
});

test("Preview vars keep each Preview on its own host", () => {
  // Unset = the request's own origin (api/core/site.ts) and the desk stays at
  // /admin (api/admin-host.ts). Beta's or prod's origin here would bounce
  // Preview visitors to beta or prod.
  assert.equal(previews.vars.SITE_ORIGIN, undefined);
  assert.equal(previews.vars.ADMIN_ORIGIN, undefined);
  assert.equal(previews.vars.RELAY_WORKER_NAME, "wempos-forum-beta");
});

test("Preview rate limits use their own namespaces", () => {
  const used = new Set([...prod.ratelimits, ...beta.ratelimits].map((r) => r.namespace_id));
  const mine = previews.ratelimits.map((r) => r.name).sort();
  assert.deepEqual(mine, beta.ratelimits.map((r) => r.name).sort());
  for (const r of previews.ratelimits) assert.ok(!used.has(r.namespace_id), r.name);
});

test("Anubis's Durable Object binding is declared for Previews", () => {
  assert.deepEqual(previews.durable_objects.bindings.map((b) => b.name), ["ANUBIS"]);
});

test("the preview script always targets beta", () => {
  assert.match(pkg.scripts["preview:beta"], /wrangler preview --env beta\b/);
  assert.match(pkg.scripts["preview:beta"], /COMMIT_SHA:\$\(git rev-parse --short HEAD\)/);
});
