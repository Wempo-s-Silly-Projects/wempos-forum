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
  SETTINGS, cleanValue, encodeValue, getNumberSetting, getSetting, publicSettings, readSettingRows, settingByKey,
  storedKey,
} from "../api/core/settings.js";
import { testEnv } from "./helpers/d1.js";

function envWith(rows) {
  const env = testEnv();
  env.FORUM_DB.migrate();
  for (const [key, value] of Object.entries(rows)) {
    const entry = settingByKey(key);
    env.FORUM_DB.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, 0)").bind(storedKey(key), entry ? encodeValue(entry, value) : value).runSync();
  }
  return env;
}

test("every setting has a unique key and a default that passes its own check", () => {
  assert.equal(new Set(SETTINGS.map((entry) => entry.key)).size, SETTINGS.length);
  for (const entry of SETTINGS) assert.deepEqual(cleanValue(entry, entry.default), entry.default, entry.key);
});

test("defaults without a database", async () => {
  assert.equal(await getSetting(null, "login_required"), false);
  assert.equal(await getNumberSetting(undefined, "min_password_length"), 12);
  assert.deepEqual(await publicSettings(null), {});
});

test("stored values win and only changed public ones are published", async () => {
  const env = envWith({ login_required: true, suggested_topics: 9, global_notice: "hi there" });
  assert.equal(await getSetting(env, "login_required"), true);
  assert.equal(await getNumberSetting(env, "suggested_topics"), 9);
  assert.deepEqual(await publicSettings(env), { login_required: true, global_notice: "hi there" });
});

test("a stored value that no longer fits reads as the default", async () => {
  const env = envWith({});
  env.FORUM_DB.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.suggested_topics', '999', 0)").runSync();
  env.FORUM_DB.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.default_text_size', 'tiny', 0)").runSync();
  const rows = await readSettingRows(env);
  assert.equal(rows.has("suggested_topics"), false);
  assert.equal(rows.has("default_text_size"), false);
});

test("a failed read closes the access switches", async (t) => {
  t.mock.method(console, "error", () => {});
  const env = { FORUM_DB: { prepare: () => ({ all: async () => { throw new Error("D1 down"); } }) } };
  const rows = await readSettingRows(env);
  assert.equal(rows.get("login_required"), true);
  assert.equal(rows.get("invite_only"), true);
});

test("cleanValue checks each type and format", () => {
  const entry = (key) => settingByKey(key);
  assert.throws(() => cleanValue(entry("login_required"), "yes"), /true or false/);
  assert.throws(() => cleanValue(entry("suggested_topics"), 1.5), /whole number/);
  assert.throws(() => cleanValue(entry("suggested_topics"), 26), /from 0 to 25/);
  assert.throws(() => cleanValue(entry("default_text_size"), "tiny"), /listed choices/);
  assert.throws(() => cleanValue(entry("global_notice"), "a\nb"), /one line/);
  assert.throws(() => cleanValue(entry("tos_url"), "javascript:alert(1)"), /https:\/\//);
  assert.equal(cleanValue(entry("tos_url"), " /rules "), "/rules");
  assert.equal(cleanValue(entry("top_menu"), "New|latest|new|??"), "new|latest");
  assert.equal(cleanValue(entry("reserved_usernames"), "Admin|mod*"), "admin|mod*");
  assert.throws(() => cleanValue(entry("reserved_usernames"), "***"), /letters, numbers/);
  assert.equal(cleanValue(entry("discourse_reactions_enabled_reactions"), "👍 👍 🎉"), "👍 🎉");
  assert.throws(() => cleanValue(entry("discourse_reactions_enabled_reactions"), "a b"), /only emoji/);
  assert.throws(() => cleanValue(entry("discourse_reactions_reaction_for_like"), "👍👍"), /one emoji/);
  assert.throws(() => cleanValue(entry("kid_consent_inbox"), "nope"), /email address/);
});
