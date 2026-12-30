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

// Shared steps for the member-account specs (not a spec itself: no .e2e.js).
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BASE_URL, Person } from "./browser.js";
import { callAs } from "./people.js";
import { ROOT } from "./server.js";

const EN = JSON.parse(readFileSync(join(ROOT, "public", "locales", "en.json"), "utf8"));

// The English line a person reads for one string key.
export function say(key, vars = {}) {
  const line = EN[key];
  assert.ok(line, `no English string called ${key}`);
  return line.replace(/\{(\w+)\}/g, (_, name) => vars[name] ?? "");
}

// Opens one tab of the settings hub and waits until it's drawn.
export async function openSettings(person, tab) {
  await person.goto(`/?settings=${tab}`);
  await person.page.locator(`#settings-pane-${tab}`).waitFor();
}

export async function userId(person, username) {
  const found = await callAs(person, "GET", `/api/users/${username}`);
  const data = found.data;
  const id = Number(data?.user?.id ?? data?.id);
  assert.ok(id > 0, `looking up ${username}: ${JSON.stringify(found)}`);
  return id;
}

// Looks at the forum as somebody else for a moment (a saved person, or a
// signed-out visitor), then closes that browser. A failure leaves a snapshot.
export async function seenBy(who, label, look) {
  const other = await Person.open(`${who ?? "visitor"}-looking`, who ?? undefined);
  await other.run(label, async () => { await look(other); });
}

// The sign-in form with any name and password; what the server said comes back.
export async function trySignIn(person, username, password) {
  await person.goto("/signin");
  await person.page.fill("#signin-username", username);
  await person.page.fill("#signin-password", password);
  return await person.write("POST", /^\/api\/auth\/login$/, () =>
    person.page.locator('form[data-form="signin"] button[type=submit]').click());
}

// Who this browser is signed in as, according to the forum (null: nobody).
// Asked from a second tab: the first may be reloading itself after a sign-in.
export async function whoAmI(person) {
  const page = await person.context.newPage();
  try {
    const answer = await page.goto(`${BASE_URL}/api/session`);
    assert.equal(answer.status(), 200, "asking who is signed in");
    return (await answer.json()).user?.username ?? null;
  } finally {
    await page.close();
  }
}

const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

// The six digits an authenticator app shows, `ahead` steps of 30 s from now.
export function authenticatorCode(secret, ahead = 0, algorithm = "sha1") {
  const bits = [...secret.replace(/[\s=]/g, "").toUpperCase()].map((c) => BASE32.indexOf(c).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + ahead));
  const mac = createHmac(algorithm, key).update(counter).digest();
  const at = (mac[mac.length - 1] ?? 0) & 15;
  return String((mac.readUInt32BE(at) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
