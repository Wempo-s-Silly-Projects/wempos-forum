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

// Worker Previews (trial, 2026-12-17): each git branch gets its own Preview
// URL under the BETA Worker, built with `pnpm run preview:beta`
// (`wrangler preview --env beta`, through scripts/preview-beta.ts). These pins keep Previews away from prod:
// - prod's top level has no `previews` block, so a run that forgets
//   `--env beta` stops in CI instead of uploading under wempos-forum;
// - every Preview binding points at beta's own resources, never prod's;
// - no service bindings (they'd call a deployed Worker, maybe prod's).
// Docs: https://developers.cloudflare.com/workers/previews/compare-workflows/#wrangler-environments
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { experimental_readRawConfig, unstable_readConfig } from "wrangler";
import { previewConfig } from "../scripts/preview-beta.ts";

const configPath = new URL("../wrangler.toml", import.meta.url).pathname;
const prod = unstable_readConfig({ config: configPath });
const beta = unstable_readConfig({ config: configPath, env: "beta" });
const previews = beta.previews;
const pv = () => {
  assert.ok(previews);
  return previews;
};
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
  assert.deepEqual((pv().d1_databases ?? []).map((d) => d.binding).sort(), ["FORUM_DB", "SEARCH_DB"]);
  for (const d of pv().d1_databases ?? []) {
    assert.ok(!prodIds.has(d.database_id), `${d.binding} must not be a prod database`);
    assert.equal(d.database_id, betaIds.get(d.binding), `${d.binding} uses beta's database`);
  }
});

test("Preview R2 is beta's bucket", () => {
  const betaBuckets = new Set((beta.r2_buckets || []).map((b) => b.bucket_name));
  for (const b of pv().r2_buckets || []) assert.ok(betaBuckets.has(b.bucket_name), b.bucket_name);
});

test("Previews have no service bindings, routes or Accounts", () => {
  assert.equal((pv().services || []).length, 0);
  assert.equal(Reflect.get(pv(), "routes"), undefined);
  assert.equal(pv().vars?.ACCOUNTS_ORIGIN, undefined);
});

test("Preview vars keep each Preview on its own host", () => {
  // Unset = the request's own origin (api/core/site.ts) and the desk stays at
  // /admin (api/admin-host.ts). Beta's or prod's origin here would bounce
  // Preview visitors to beta or prod.
  assert.equal(pv().vars?.SITE_ORIGIN, undefined);
  assert.equal(pv().vars?.ADMIN_ORIGIN, undefined);
  assert.equal(pv().vars?.RELAY_WORKER_NAME, "wempos-forum-beta");
});

test("Preview rate limits use their own namespaces", () => {
  const used = new Set([...prod.ratelimits, ...beta.ratelimits].map((r) => r.namespace_id));
  const mine = (pv().ratelimits ?? []).map((r) => r.name).sort();
  assert.deepEqual(mine, beta.ratelimits.map((r) => r.name).sort());
  for (const r of pv().ratelimits ?? []) assert.ok(!used.has(r.namespace_id), r.name);
});

// Every migration a Preview applies takes namespaces from the account's 100.
test("Previews go up without Durable Objects, and beta keeps its own", () => {
  assert.ok(beta.migrations.length > 0 && beta.durable_objects.bindings.length > 0);
  assert.equal(pv().durable_objects?.bindings.length ?? 0, 0);
  assert.equal(pv().vars?.CAPTCHA, "off");
  const folder = mkdtempSync(join(tmpdir(), "preview-config-"));
  try {
    const { rawConfig } = experimental_readRawConfig({ config: configPath });
    const file = join(folder, "wrangler.json");
    writeFileSync(file, JSON.stringify(previewConfig({ ...rawConfig })));
    const sent = unstable_readConfig({ config: file, env: "beta" });
    assert.equal(sent.name, "wempos-forum-beta");
    assert.deepEqual([sent.migrations, sent.durable_objects.bindings], [[], []]);
    assert.deepEqual(JSON.parse(JSON.stringify(sent.previews)), JSON.parse(JSON.stringify(previews)));
    assert.equal(unstable_readConfig({ config: file }).previews, undefined);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("the preview script always targets beta and stamps the commit", () => {
  assert.equal(pkg.scripts["preview:beta"], "node scripts/preview-beta.ts");
  const script = readFileSync(new URL("../scripts/preview-beta.ts", import.meta.url), "utf8");
  assert.match(script, /"wrangler", "preview", "--env", "beta"/);
  assert.match(script, /COMMIT_SHA:\$\{commit\}/);
});
