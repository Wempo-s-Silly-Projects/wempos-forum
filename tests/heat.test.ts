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

// Heat colours (Discourse-parity A19): topic_views_heat_* and
// topic_post_like_heat_*. All six start at 0 (off), only the owner can set
// them, the like ones take decimals (the new FLOAT setting type), and the
// card helpers only add a heat class once a threshold is on and reached.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { makeFakeDocument, toDom } from "./helpers/fake-dom.ts";
import { applyHeat, heatLevel, likeHeat, viewHeat } from "#client/heat.js";
import { PUBLIC_SETTING_DEFAULTS } from "#client/site-settings.js";

const KEYS = ["topic_views_heat_low", "topic_views_heat_medium", "topic_views_heat_high",
  "topic_post_like_heat_low", "topic_post_like_heat_medium", "topic_post_like_heat_high"];

// A document whose site-settings meta holds `settings`.
const docWith = (settings: unknown) => ({
  querySelector: (selector: string) => (selector.includes("site-settings")
    ? { getAttribute: () => JSON.stringify(settings) } : null),
});

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "heat" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}
const put = (env: TestEnv, who: { session: ForgedSession }, key: string, value: unknown) =>
  call(env, "/api/admin/settings", { method: "PUT", session: who.session, body: { key, value } });

test("heatLevel: highest reached threshold wins, 0 means that step is off", () => {
  assert.equal(heatLevel(5, [1, 0, 4]), "high");
  assert.equal(heatLevel(3, [1, 0, 4]), "low");
  assert.equal(heatLevel(0.5, [1, 2, 3]), "");
  assert.equal(heatLevel(100, [0, 0, 0]), "", "all off = no heat");
  assert.equal(heatLevel("nope", [1, 2, 3]), "");
  assert.equal(heatLevel(2, [1, 2, 3]), "medium", "reaching a threshold counts");
});

test("defaults: all six are 0 on the client, so cards look the same", () => {
  for (const key of KEYS) assert.equal((PUBLIC_SETTING_DEFAULTS as Readonly<Record<string, unknown>>)[key], 0, key);
  const doc = docWith({});
  assert.equal(viewHeat(1e9, doc), "");
  assert.equal(likeHeat(1e9, 0, doc), "");
});

test("viewHeat and likeHeat read the thresholds; likes are per post in the thread", () => {
  const doc = docWith({ topic_views_heat_low: 100, topic_views_heat_medium: 500, topic_views_heat_high: 1000,
    topic_post_like_heat_low: 0.5, topic_post_like_heat_medium: 1, topic_post_like_heat_high: 2 });
  assert.equal(viewHeat(99, doc), "");
  assert.equal(viewHeat(100, doc), "low");
  assert.equal(viewHeat(750, doc), "medium");
  assert.equal(viewHeat(1000, doc), "high");
  assert.equal(likeHeat(4, 1, doc), "high", "4 likes over 2 posts = 2");
  assert.equal(likeHeat(4, 3, doc), "medium", "4 likes over 4 posts = 1");
  assert.equal(likeHeat(1, 1, doc), "low", "1 like over 2 posts = 0.5");
  assert.equal(likeHeat(1, 9, doc), "");
  assert.equal(likeHeat(3, -5, doc), "high", "a bad reply count counts as no replies");
});

test("applyHeat adds one heat class, and nothing when there's no level", () => {
  const doc = makeFakeDocument();
  const cold = doc.createElement("span");
  applyHeat(toDom(cold), "");
  for (const level of ["low", "medium", "high"]) assert.equal(cold.classList.contains("heat-" + level), false);
  const hot = doc.createElement("span");
  applyHeat(toDom(hot), "medium");
  assert.equal(hot.classList.contains("heat-medium"), true);
});

test("owner sets heat thresholds; decimals only where Discourse allows them", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  assert.equal((await put(env, owner, "topic_post_like_heat_low", 0.25)).status, 200);
  assert.equal((await put(env, owner, "topic_views_heat_low", 250)).status, 200);
  assert.equal((await put(env, owner, "topic_views_heat_low", 2.5)).status, 400, "views are whole numbers");
  assert.equal((await put(env, owner, "topic_post_like_heat_low", "lots")).status, 400);
  assert.equal((await put(env, owner, "topic_post_like_heat_low", -1)).status, 400);
  assert.equal((await put(env, owner, "topic_post_like_heat_low", 1001)).status, 400);
  assert.equal((await put(env, owner, "topic_post_like_heat_low", Number.NaN)).status, 400);
  const row = env.__sqlite.prepare("SELECT value FROM site_settings WHERE key = ?").get("setting.topic_post_like_heat_low");
  assert.equal(JSON.parse(String(row?.value)), 0.25);
});

test("members and admins can't set heat thresholds", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  const member = await person(env);
  const admin = await person(env, "moderator");
  assert.equal((await put(env, member, "topic_views_heat_high", 5)).status, 403);
  assert.equal((await put(env, admin, "topic_views_heat_high", 5)).status, 403);
});
