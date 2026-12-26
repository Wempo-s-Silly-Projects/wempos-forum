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

// The first-run form: POST /api/setup makes the owner and takes the forum's
// name and language along, so a new forum is ready after one form.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import worker from "../worker.ts";
import { isValidSetupSecret } from "../api/core/passwords.ts";
import { getSetting, settingByKey } from "../api/core/site-settings.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession } from "./helpers/seed.ts";
import { LOCALES } from "#client/i18n.js";

const CODE = "correct horse battery staple and two more words";
const OWNER = { username: "firstowner", password: "a long enough passphrase", setupKey: CODE };

function freshForum(): { env: TestEnv; submit: (extra?: Record<string, unknown>) => Promise<Response> } {
  const env = makeEnv({ CAPTCHA: "off", SETUP_SECRET: CODE });
  // A new guest each time: signing in retires the session that did it.
  return { env, submit: (extra = {}) => call(env, "/api/setup",
    { method: "POST", session: forgeSession(env.__sqlite, null), body: { ...OWNER, ...extra } }) };
}
const stored = (env: TestEnv) => Object.fromEntries(
  (env.__sqlite.prepare("SELECT key, value FROM site_settings WHERE key IN ('site_name', 'setting.default_locale')").all() as
    { key: string; value: string }[]).map((row) => [row.key, row.value]));
const owners = (env: TestEnv) =>
  (env.__sqlite.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get() as { n: number }).n;

test("setup saves the forum's name and language with the owner", async () => {
  const { env, submit } = freshForum();

  const reply = await submit({ siteName: "  Cat Club ", locale: "pt" });

  assert.equal(reply.status, 201);
  assert.equal(owners(env), 1);
  assert.deepEqual(stored(env), { site_name: "Cat Club", "setting.default_locale": "pt" });
  const branding = await (await call(env, "/api/branding")).json<{ name: string }>();
  assert.equal(branding.name, "Cat Club");
});

test("when the name can't be saved, setup says so and can be tried again", async () => {
  const { env, submit } = freshForum();
  env.__sqlite.exec("CREATE TRIGGER broken BEFORE INSERT ON site_settings WHEN NEW.key = 'site_name' BEGIN SELECT RAISE(ABORT, 'broken'); END");
  assert.equal((await submit({ siteName: "Cat Club" })).status, 500);
  env.__sqlite.exec("DROP TRIGGER broken");
  assert.equal((await submit({ siteName: "Cat Club" })).status, 201);
  assert.deepEqual(stored(env), { site_name: "Cat Club" });
});

test("name and language are optional, and leaving them out stores nothing", async () => {
  for (const extra of [{}, { siteName: "", locale: "" }]) {
    const { env, submit } = freshForum();
    assert.equal((await submit(extra)).status, 201);
    assert.deepEqual(stored(env), {});
  }
});

test("a bad name or language is refused before any owner exists", async () => {
  for (const extra of [{ siteName: "x".repeat(61) }, { siteName: "two\nlines" }, { siteName: 5 }, { locale: "xx" }, { locale: 5 }]) {
    const { env, submit } = freshForum();
    assert.equal((await submit(extra)).status, 400, JSON.stringify(extra));
    assert.equal(owners(env), 0);
    assert.deepEqual(stored(env), {});
  }
});

test("a setup code that's too short or easy to guess stays locked", async () => {
  for (const weak of ["short", "a".repeat(40), "12".repeat(20), "1234567".repeat(6), "password".repeat(4), "password123".repeat(4), "qwertyuiop".repeat(3) + "qwe",
    "12345678".repeat(4), "abcdefghijklmnopqrstuvwxyz0123456789", "qwertyuiopasdfghjklzxcvbnm1234567890",
    "1a2b3c4d5e6f7g8h9i0j1k2l3m4n5o6p", "password1password2password3password4",
    "poiuytrewqlkjhgfdsamnbvcxz0987654321", "1qaz2wsx3edc4rfv5tgb6yhn7ujm8ik9ol0p", "🐱🐱🐱abcdefghijklmnopqrstuvwxyz0123456789"]) {
    const env = makeEnv({ CAPTCHA: "off", SETUP_SECRET: weak });
    assert.equal((await (await call(env, "/api/setup/status")).json<{ secretConfigured: boolean }>()).secretConfigured, false, weak);
    const reply = await call(env, "/api/setup", { method: "POST", session: forgeSession(env.__sqlite, null), body: { ...OWNER, setupKey: weak } });
    assert.equal(reply.status, 503, weak);
    assert.equal(owners(env), 0);
  }
});

test("random codes and random words are never refused", () => {
  // Hashes of 0, 1, 2 …: as random as a real code, but the same on every run.
  for (let i = 0; i < 50_000; i += 1) {
    const code = createHash("sha256").update(String(i)).digest("hex").slice(0, 32);
    assert.ok(isValidSetupSecret(code), code);
  }
  for (const code of [CODE, "maple-orbit-candle-river-tiger-lamp", "k7wm-2hjq-x9ap-4rtd-m3vz-8bne-c5yf-6gus"]) assert.ok(isValidSetupSecret(code), code);
});

test("nobody can sign up before the owner exists", async () => {
  const { env, submit } = freshForum();
  const signUp = async () => (await call(env, "/api/auth/register", {
    method: "POST", body: { username: "early" }, session: forgeSession(env.__sqlite, null),
  })).status;
  assert.equal(await signUp(), 403);
  assert.equal((await submit()).status, 201);
  assert.equal(await signUp(), 400); // past the gate: now it's the missing password
});

test("nobody can rename the forum with the wrong code or after setup", async () => {
  const { env, submit } = freshForum();
  assert.equal((await submit({ setupKey: "z".repeat(40), siteName: "stolen" })).status, 403);
  assert.deepEqual(stored(env), {});
  assert.equal((await submit({ siteName: "Mine" })).status, 201);
  assert.equal((await submit({ siteName: "stolen", username: "second" })).status, 409);
  assert.deepEqual(stored(env), { site_name: "Mine" });
});

test("every page says which language the owner picked, even on a members-only forum", async () => {
  const { env, submit } = freshForum();
  assert.equal(await getSetting(env, "default_locale"), ""); // the setup page just read the settings
  await submit({ locale: "ja" });
  assert.equal(await getSetting(env, "default_locale"), "ja");
  env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.login_required', 'true', 0)").run();
  const page = await worker.fetch(new Request("https://wempos-forum.com/signin", { headers: { Accept: "text/html" } }), env,
    { waitUntil() {} } as unknown as ExecutionContext);
  assert.match(await page.text(), /default_locale[^>]*ja/);
});

test("the language setting offers exactly the forum's languages", async () => {
  assert.deepEqual(settingByKey("default_locale")?.choices, ["", ...LOCALES.map((locale) => locale.code)]);
});

test("the setup page learns whether this copy runs on its own server", async () => {
  for (const [flag, expected] of [[undefined, false], ["true", true]] as const) {
    const env = makeEnv({ CAPTCHA: "off", SETUP_SECRET: CODE, SELF_HOSTED: flag });
    assert.equal((await (await call(env, "/api/setup/status")).json<{ selfHosted: boolean }>()).selfHosted, expected);
  }
});
