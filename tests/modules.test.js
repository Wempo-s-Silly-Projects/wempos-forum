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
import {
  MODULES, MODULE_REASONS, dependentsOf, gateModulePath, isModuleOn, moduleForPath, offClientModuleIds,
  optInClientModuleIds, resolveModules,
} from "../api/core/modules.js";
import worker from "../worker.js";
import { testEnv } from "./helpers/d1.js";

const BETA_ENV = Object.freeze({ AUTOMOD_ENABLED: "true", AUTOMOD_KEY: "k", ANALYTICS_ENABLED: "true", SATURDAY_FOOLS: "on" });

test("ids are unique and dependencies exist", () => {
  const ids = new Set(MODULES.map((entry) => entry.id));
  assert.equal(ids.size, MODULES.length);
  for (const entry of MODULES) for (const dep of entry.deps) assert.ok(ids.has(dep), entry.id + " -> " + dep);
});

test("env, setup, stored and default resolve in that order", () => {
  const states = resolveModules({ ...BETA_ENV, MODULE_POLLS: "off" }, new Map([["wall", false], ["polls", true], ["captcha", false]]));
  assert.deepEqual(states.get("polls"), { enabled: false, reason: MODULE_REASONS.ENV, stored: true });
  assert.equal(states.get("wall").reason, MODULE_REASONS.STORED);
  assert.equal(states.get("wall").enabled, false);
  assert.equal(states.get("search").reason, MODULE_REASONS.SETUP);
  // captcha is read-only: a stored row doesn't change it.
  assert.equal(states.get("captcha").enabled, true);
  assert.equal(states.get("automod").enabled, true);
});

test("a module whose dependency is off is off too", () => {
  const states = resolveModules({ ...BETA_ENV, MODULE_FUN: "off" });
  assert.equal(states.get("saturday-fools").enabled, false);
  assert.equal(states.get("saturday-fools").reason, MODULE_REASONS.DEP);
  assert.deepEqual(dependentsOf("fun"), ["saturday-fools"]);
});

test("paths map to their module", () => {
  assert.equal(moduleForPath("/api/posts/12/poll"), "polls");
  assert.equal(moduleForPath("/api/search/posts"), "search");
  assert.equal(moduleForPath("/api/search"), null);
  assert.equal(moduleForPath("/api/admin/threads/4/unlist"), "unlist");
});

test("an off module's route is a 404 before any handler", async () => {
  const env = testEnv(BETA_ENV);
  env.FORUM_DB.migrate();
  const request = new Request("https://forum.test/api/post-votes");
  await assert.rejects(gateModulePath(request, env, "/api/post-votes"), (error) => error.status === 404);
  const response = await worker.fetch(new Request("https://forum.test/api/banner"), env, {});
  assert.equal(response.status, 404);
  assert.equal((await response.json()).error, "couldn't find that.");
});

test("the owner's row turns a module on", async () => {
  const env = testEnv(BETA_ENV);
  env.FORUM_DB.migrate();
  env.FORUM_DB.prepare("INSERT INTO instance_modules (id, enabled, updated_at) VALUES ('banner', 1, 0)").runSync();
  assert.equal(await isModuleOn(env, "banner"), true);
  assert.ok((await optInClientModuleIds(env)).includes("banner"));
  assert.ok(!(await offClientModuleIds(env)).includes("banner"));
});

test("only these modules start switched on", () => {
  // A new feature ships off. One that changes this list needs Wempo's word.
  assert.deepEqual(MODULES.filter((entry) => entry.default === "on").map(({ id }) => id).sort(), [
    "analytics", "automod", "captcha", "embeds", "emoji-picker", "fun", "link-previews", "polls", "saturday-fools",
    "translate", "wall", "web-vitals",
  ]);
});
