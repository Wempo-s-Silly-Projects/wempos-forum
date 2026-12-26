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

// Default preferences (Discourse-parity G15): default_hide_profile and
// default_text_size, Discourse's names and defaults. Defaults that only
// apply to members who haven't chosen.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { makeAssets, makeEnv } from "./helpers/d1.ts";
import type { TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";
import { makeFakeDocument } from "./helpers/fake-dom.ts";
import { textSizeAttribute } from "#client/site-settings.js";
import { TEXT_SIZE_STORAGE_KEY, createTextSizePicker } from "#client/text-size.js";

const SHELL = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
const now = () => Math.floor(Date.now() / 1000);

async function setup() {
  const env = makeEnv({ CAPTCHA: "off", ASSETS: makeAssets(() => new Response(SHELL, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } })) });
  const id = await seedUser(env.__sqlite, { username: "dpowner", role: "admin" });
  const owner = { id, session: forgeSession(env.__sqlite, id) };
  const set = (key: string, value: unknown) => call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key, value } });
  return { env, set };
}

async function register(env: TestEnv, username: string) {
  const token = randomBytes(33).toString("base64url");
  const csrf = randomBytes(24).toString("base64url");
  env.__sqlite.prepare("INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, NULL, ?, ?, ?)")
    .run(createHash("sha256").update(token).digest("hex"), csrf, now(), now() + 3600);
  const res = await call(env, "/api/auth/register", {
    method: "POST", body: { username, password: "correct-horse-battery", consent: { agree: true, country: "CA" }, age: { birthYear: 1990, birthMonth: 1 } },
    session: { cookie: "__Host-wempo_session=" + token, csrf },
  });
  assert.equal(res.status, 201, await res.clone().text());
  return Number(env.__sqlite.prepare("SELECT id FROM users WHERE username_key = ?").get(username.toLowerCase())?.id);
}
const hiddenRow = (env: TestEnv, id: number | string) => env.__sqlite.prepare("SELECT 1 AS hit FROM site_settings WHERE key = ?").get("hide_profile." + id);

test("default_hide_profile: off by default, on writes the new member's hide row", async () => {
  const { env, set } = await setup();
  const plain = await register(env, "dpplain");
  assert.equal(hiddenRow(env, plain), undefined);
  assert.equal((await set("default_hide_profile", true)).status, 200);
  const quiet = await register(env, "dpquiet");
  assert.ok(hiddenRow(env, quiet));
  assert.equal(hiddenRow(env, plain), undefined, "existing members are left alone");
});

test("default_hide_profile only hides while members may hide profiles", async () => {
  const { env, set } = await setup();
  assert.equal((await set("default_hide_profile", true)).status, 200);
  const id = await register(env, "dpgated");
  const username = "dpgated";
  assert.equal((await call(env, "/api/users/" + username)).status === 404, false, "allow_users_to_hide_profile is off, so still public");
  assert.equal((await set("allow_users_to_hide_profile", true)).status, 200);
  assert.ok(hiddenRow(env, id));
});

test("textSizeAttribute maps Discourse's sizes onto ours", () => {
  assert.equal(textSizeAttribute("normal"), "");
  assert.equal(textSizeAttribute("larger"), "large");
  assert.equal(textSizeAttribute("largest"), "larger");
  assert.equal(textSizeAttribute("smallest"), "");
  assert.equal(textSizeAttribute("__proto__"), "");
  // @ts-expect-error -- a missing value, on purpose
  assert.equal(textSizeAttribute(undefined), "");
});

test("default_text_size: the worker paints it on <html>; normal adds nothing; bad values are refused", async () => {
  const { env, set } = await setup();
  const plain = await (await call(env, "/")).text();
  assert.doesNotMatch(plain, /<html[^>]*data-text-size/);
  assert.equal((await set("default_text_size", "small")).status, 400);
  assert.equal((await set("default_text_size", "largest")).status, 200);
  const big = await (await call(env, "/")).text();
  assert.match(big, /<html data-text-size="larger" lang="en">/);
});

test("theme-preload: a saved Default beats the site default", () => {
  const source = readFileSync(new URL("../public/js/theme-preload.js", import.meta.url), "utf8");
  assert.match(source, /if \(storedTextSize === "default"\) delete document\.documentElement\.dataset\.textSize;/);
});

test("the picker shows the page's size until the member saves one", () => {
  const doc = makeFakeDocument();
  doc.documentElement = { dataset: { textSize: "large" } };
  const empty = { getItem: () => null, setItem() {} };
  assert.equal(createTextSizePicker(doc, empty).querySelector("select").value, "large");
  const saved = { getItem: (key: string) => (key === TEXT_SIZE_STORAGE_KEY ? "default" : null), setItem() {} };
  assert.equal(createTextSizePicker(doc, saved).querySelector("select").value, "default");
});
