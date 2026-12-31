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
import worker from "../worker.js";
import { cspSources } from "./helpers/csp.js";
import { testEnv } from "./helpers/d1.js";

test("GET /api/version/schema names the migrations this database has had", async () => {
  const env = testEnv();
  env.FORUM_DB.exec("CREATE TABLE d1_migrations (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO d1_migrations (name) VALUES ('0002_b.sql'), ('0001_a.sql')");
  const response = await worker.fetch(new Request("https://forum.test/api/version/schema"), env, {});
  assert.deepEqual(await response.json(), { migrations: ["0001_a.sql", "0002_b.sql"] });
});

test("GET /api/version answers the build stamp", async () => {
  const env = testEnv({ VERSION: "5.2XTENDED", COMMIT_SHA: "abc1234" });
  const response = await worker.fetch(new Request("https://forum.test/api/version"), env, {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { version: "5.2XTENDED", commit: "abc1234" });
});

test("an unknown API path is a 404 with Vary: Accept", async () => {
  const env = testEnv();
  env.FORUM_DB.migrate();
  const response = await worker.fetch(new Request("https://forum.test/api/nope"), env, {});
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("Vary"), "Accept");
  assert.equal((await response.json()).error, "that API endpoint doesn't exist!");
});

test("the API answers 503 without a database", async () => {
  const response = await worker.fetch(new Request("https://forum.test/api/version"), {}, {});
  assert.equal(response.status, 503);
});

test("workers.dev redirects to the canonical origin", async () => {
  const env = testEnv({ SITE_ORIGIN: "https://wempos-forum.com" });
  const response = await worker.fetch(new Request("https://wempos-forum.x.workers.dev/p/1?a=b"), env, {});
  assert.equal(response.status, 301);
  assert.equal(response.headers.get("Location"), "https://wempos-forum.com/p/1?a=b");
});

test("static files ride the page security headers", async () => {
  const env = testEnv({ ASSETS: { fetch: async () => new Response("<html></html>", { headers: { "Content-Type": "text/html" } }) } });
  env.FORUM_DB.migrate();
  const response = await worker.fetch(new Request("https://forum.test/"), env, {});
  assert.equal(response.status, 200);
  assert.ok(cspSources(response, "script-src").some((source) => source === "https://cdn.jsdelivr.net/npm/"));
});

test("the sign-in routes answer through the worker: guest session, then a bad login is 401", async () => {
  const env = testEnv({ PASSWORD_PEPPER: "p".repeat(40) });
  env.FORUM_DB.migrate();
  const first = await worker.fetch(new Request("https://forum.test/api/session"), env, {});
  assert.equal(first.status, 200);
  const { csrfToken } = await first.json();
  const cookie = first.headers.get("Set-Cookie").split(";")[0];
  const login = await worker.fetch(new Request("https://forum.test/api/auth/login", {
    method: "POST",
    headers: { Cookie: cookie, "X-CSRF-Token": csrfToken, Origin: "https://forum.test", "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" },
    body: JSON.stringify({ username: "nobody", password: "whatever whatever" }),
  }), env, {});
  assert.equal(login.status, 401);
  assert.equal((await login.json()).error, "that username or password isn't right.");
  const branding = await worker.fetch(new Request("https://forum.test/api/branding"), env, {});
  assert.equal((await branding.json()).name, "Wempo's Forum");
});

test("the owner's saved word list is loaded before any API route answers", async () => {
  const env = testEnv();
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync();
  run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, flair) VALUES (1, 'Ann', 'ann', 's', 'h', 1, 'zorble fan')");
  run("INSERT INTO site_settings (key, value, updated_at) VALUES ('filtered_words', 'zorble', 1)");
  const response = await worker.fetch(new Request("https://forum.test/api/users/ann"), env, {});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).flair, "###### fan");
});
