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
import { OWNER_CONFIG_MAX_MS, OWNER_CONFIG_TTL_MS, forgetOwnerConfig } from "../api/core/owner-config.js";

const NOW_MS = Date.UTC(2026, 11, 26);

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

test("settings and modules share one kept copy: a save drops it, time ends it, a failed read isn't kept", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW_MS });
  t.mock.method(console, "error", () => {});
  const env = testEnv();
  env.FORUM_DB.migrate();
  const write = (value) => env.FORUM_DB.prepare("INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES ('setting.suggested_topics', ?, 0)").bind(value).runSync();
  const read = () => getSetting(env, "suggested_topics", new Request("https://forum.test"));
  write("3");
  assert.equal(await read(), 3);
  write("4");
  assert.equal(await read(), 3);
  forgetOwnerConfig();
  assert.equal(await read(), 4);
  write("5");
  t.mock.timers.tick(OWNER_CONFIG_TTL_MS);
  assert.equal(await read(), 5);
  // A read that was under way when a save landed isn't kept either.
  t.mock.timers.tick(OWNER_CONFIG_TTL_MS);
  const slow = read();
  forgetOwnerConfig();
  write("6");
  await slow;
  assert.equal(await read(), 6);
  // While the table can't be read the forum is closed, and it opens again at once.
  t.mock.timers.tick(OWNER_CONFIG_MAX_MS);
  await env.FORUM_DB.exec("ALTER TABLE site_settings RENAME TO away");
  assert.equal(await getSetting(env, "login_required"), true);
  await env.FORUM_DB.exec("ALTER TABLE away RENAME TO site_settings");
  assert.equal(await getSetting(env, "login_required"), false);
});

test("an old copy costs one small read while nobody saves, and a save anywhere ends it in three seconds", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: NOW_MS });
  forgetOwnerConfig();
  const env = testEnv();
  env.FORUM_DB.migrate();
  const run = (sql) => env.FORUM_DB.prepare(sql).runSync();
  const { prepare } = env.FORUM_DB;
  let asked = [];
  env.FORUM_DB.prepare = function listen(sql) {
    asked.push(sql);
    return prepare.call(this, sql);
  };
  const fullReads = () => asked.filter((sql) => sql.includes("instance_modules")).length;
  const read = (key) => getSetting(env, key, new Request("https://forum.test"));
  assert.equal(await read("login_required"), false);
  assert.equal(fullReads(), 1);

  asked = [];
  t.mock.timers.tick(OWNER_CONFIG_TTL_MS);
  assert.equal(await read("login_required"), false);
  assert.equal(await read("login_required"), false);
  assert.deepEqual(asked, ["SELECT gen FROM guest_cache_gen WHERE id = 1"], "one small read, and it counts for three seconds again");

  // Another isolate saves: this one never hears forgetOwnerConfig().
  run("INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.login_required', 'true', 0)");
  t.mock.timers.tick(OWNER_CONFIG_TTL_MS);
  assert.equal(await read("login_required"), true);

  // A database without the triggers, changed by hand: a minute at most.
  for (const name of ["insert", "update", "delete"]) run(`DROP TRIGGER guest_cache_gen_setting_${name}`);
  run("UPDATE site_settings SET value = 'false' WHERE key = 'setting.login_required'");
  for (let passed = 0; passed < OWNER_CONFIG_MAX_MS; passed += OWNER_CONFIG_TTL_MS) {
    await read("login_required");
    t.mock.timers.tick(OWNER_CONFIG_TTL_MS);
  }
  assert.equal(await read("login_required"), false);

  // Without the counter it's a full read every time, as before.
  run("DROP TABLE guest_cache_gen");
  t.mock.timers.tick(OWNER_CONFIG_MAX_MS);
  await read("login_required");
  asked = [];
  t.mock.timers.tick(OWNER_CONFIG_TTL_MS);
  await read("login_required");
  assert.ok(fullReads() > 0);
});
