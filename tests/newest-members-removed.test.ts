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
// 2026-12-15, Wempo: "Remove newest members". The home page's "Newest
// members" list is gone, and with it GET /api/members/newest and the home
// highlights box it was the last thing in. These pins keep it from creeping
// back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { makeEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("newest members removed: GET /api/members/newest is not a route any more", async () => {
  const env = makeEnv();
  const member = await seedUser(env.__sqlite, { username: "ann" });
  for (const session of [undefined, forgeSession(env.__sqlite, member)]) {
    const res = await call(env, "/api/members/newest", session ? { session } : {});
    assert.notEqual(res.status, 200);
    assert.doesNotMatch(await res.text(), /"members"|ann/);
  }
});

test("newest members removed: no module, no home box, no styles", () => {
  assert.equal(existsSync(new URL("../api/newcomers.mjs", import.meta.url)), false);
  assert.equal(existsSync(new URL("../public/js/newest-members.js", import.meta.url)), false);
  for (const path of ["worker.ts", "constants.ts", "api/profiles.ts", "public/js/routes/feed.js", "public/styles.css", "public/responsive.css"]) {
    assert.doesNotMatch(read(path), /members\/newest|newest-member|NEWEST_MEMBERS|home-highlights|handleNewcomerRoutes/, path);
  }
});

test("newest members removed: its string is gone from every locale", () => {
  const files = readdirSync(new URL("../public/locales/", import.meta.url)).filter((name) => name.endsWith(".json"));
  for (const file of files) assert.equal(JSON.parse(read("public/locales/" + file))["newestMembers.title"], undefined, file);
});
