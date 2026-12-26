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
import { testEnv } from "./helpers/d1.js";

test("GET /api/version answers the build stamp", async () => {
  const env = testEnv({ VERSION: "5.2XTENDED", COMMIT_SHA: "abc1234" });
  const response = await worker.fetch(new Request("https://forum.test/api/version"), env, {});
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { version: "5.2XTENDED", commit: "abc1234" });
});

test("an unknown API path is a 404 with Vary: Accept", async () => {
  const response = await worker.fetch(new Request("https://forum.test/api/nope"), testEnv(), {});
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
  const response = await worker.fetch(new Request("https://forum.test/"), env, {});
  assert.equal(response.status, 200);
  assert.match(response.headers.get("Content-Security-Policy"), /cdn\.jsdelivr\.net/);
});
