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

// Shared steps for the owner specs (not a spec itself: no .e2e.ts): getting
// into the desk on the admin host, its pages, and the Site settings rows.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import type { Locator } from "playwright";
import { ADMIN_URL, BASE_URL, PASSWORD, type Answer, Person } from "./browser.ts";
import { callAs } from "./people.ts";

// Opens the admin panel's own host and signs in through the forum (the
// handoff in api/admin-host.ts), the way staff do.
export async function openDesk(person: Person, who: string): Promise<void> {
  const page = person.page;
  await page.goto(ADMIN_URL + "/admin", { waitUntil: "domcontentloaded" });
  await person.settle();
  await page.locator('a[href^="/admin-handoff/start"]').click();
  await page.waitForURL(`${ADMIN_URL}/admin`);
  await page.locator(".desk-signin").filter({ hasText: `signed in as ${who}` }).waitFor();
  await person.settle();
  await person.expectClean("signing in on the admin host");
}

export async function ownerAtDesk(label: string): Promise<Person> {
  const owner = await Person.open(label, "owner");
  await openDesk(owner, "wempo_owner");
  return owner;
}

// One desk page by its address; waits for its heading.
export async function deskPage(person: Person, slug: string, heading?: string): Promise<void> {
  await person.page.goto(`${ADMIN_URL}/admin/${slug}`, { waitUntil: "domcontentloaded" });
  const title = person.page.locator(".desk-content h1");
  await (heading ? title.filter({ hasText: heading }) : title).first().waitFor();
  await person.settle();
}

export async function seeStatus(person: Person, text: string): Promise<void> {
  await person.page.locator("#status-message").filter({ hasText: text }).waitFor();
}

export async function userId(person: Person, username: string): Promise<number> {
  const found = await callAs(person, "GET", `/api/users/${username}`);
  const data = found.data as { user?: { id?: number }; id?: number } | null;
  const id = Number(data?.user?.id ?? data?.id);
  assert.ok(id > 0, `look up ${username}: ${JSON.stringify(found)}`);
  return id;
}

// Opens a page as somebody and waits for the text on it.
export async function seesText(person: Person, path: string, text: string): Promise<void> {
  await person.goto(path);
  await person.page.getByText(text).first().waitFor();
}

// Fills and sends the sign-up form, whatever the forum answers (people.ts's
// signUp insists on a 201).
export async function trySignUp(person: Person, username: string, path = "/signin"): Promise<Answer> {
  await person.goto(path);
  const page = person.page;
  await page.fill("#signup-username", username);
  await page.fill("#signup-password", PASSWORD);
  await page.selectOption("#signup-birth-month", { index: 1 });
  await page.selectOption("#signup-birth-year", "1990");
  await page.selectOption("#signup-consent-country", { label: "Canada" });
  for (const box of await page.locator("form:has(#signup-username) input[type=checkbox]:visible").all()) await box.check();
  return person.write("POST", /^\/api\/auth\/register$/, () => page.click('form:has(#signup-username) button:has-text("sign up")'));
}

// A picture nobody else has: a one-dot GIF with two random colours. (A GIF
// is sent as it is; the page redraws a still PNG or JPEG before sending it.)
export function freshPicture(): { name: string; mimeType: string; buffer: Buffer } {
  const buffer = Buffer.concat([
    Buffer.from("GIF89a", "latin1"), Buffer.from([1, 0, 1, 0, 0x80, 0, 0]), randomBytes(6),
    Buffer.from([0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 1, 0, 0x3b]),
  ]);
  return { name: "dot.gif", mimeType: "image/gif", buffer };
}

// ---- Site settings ----

export const SETTINGS_PATH = /^\/api\/admin\/settings$/;

// Finds one setting the way the owner does: the search box, then its row.
export async function settingRow(owner: Person, key: string): Promise<Locator> {
  const page = owner.page;
  if (!page.url().startsWith(`${ADMIN_URL}/admin/settings`)) await deskPage(owner, "settings", "site settings");
  await page.locator('.desk-settings-search input[type="search"]').fill(key);
  const row = page.locator(`.desk-setting[data-key="${key}"]`);
  await row.waitFor();
  return row;
}

const settingsStatus = (owner: Person): Locator => owner.page.locator(".desk-settings-status");

// Changes one setting with its own control; returns the server's answer.
async function changeSetting(owner: Person, key: string, value: boolean | number | string): Promise<Answer> {
  const row = await settingRow(owner, key);
  if (typeof value === "boolean") {
    const box = row.locator(".desk-setting-head input[type=checkbox]");
    assert.equal(await box.isChecked(), !value, `${key} starts the other way round`);
    return owner.write("PUT", SETTINGS_PATH, () => box.click());
  }
  const edit = row.locator(":scope > .desk-setting-edit");
  const input = edit.locator("input, select");
  if (await edit.locator("select").count()) await input.selectOption(String(value));
  else await input.fill(String(value));
  return owner.write("PUT", SETTINGS_PATH, () => edit.locator("button").click());
}

async function shownValue(owner: Person, key: string): Promise<string | boolean> {
  const row = await settingRow(owner, key);
  const box = row.locator(".desk-setting-head input[type=checkbox]");
  if (await box.count()) return box.isChecked();
  return row.locator(":scope > .desk-setting-edit").locator("input, select").inputValue();
}

// Saves a setting and proves it stuck: the row says so, and still after a reload.
export async function saveSetting(owner: Person, key: string, value: boolean | number | string): Promise<void> {
  const saved = await changeSetting(owner, key, value);
  assert.equal(saved.status, 200, `saving ${key}: ${saved.text}`);
  await settingsStatus(owner).filter({ hasText: "saved!" }).waitFor();
  const want = typeof value === "boolean" ? value : String(value);
  await deskPage(owner, "settings", "site settings");
  assert.equal(await shownValue(owner, key), want, `${key} is still what the owner saved after a reload`);
  await owner.expectClean(`saving the setting ${key}`);
}

// "reset to default": the button goes away again and the row shows `value`.
export async function resetSetting(owner: Person, key: string, value: boolean | number | string): Promise<void> {
  const row = await settingRow(owner, key);
  const reset = row.getByRole("button", { name: "reset to default" });
  const answer = await owner.write("PUT", SETTINGS_PATH, () => reset.click());
  assert.equal(answer.status, 200, `resetting ${key}: ${answer.text}`);
  await reset.waitFor({ state: "detached" });
  await deskPage(owner, "settings", "site settings");
  assert.equal(await shownValue(owner, key), typeof value === "boolean" ? value : String(value), `${key} is back to its default`);
  assert.equal(await (await settingRow(owner, key)).getByRole("button", { name: "reset to default" }).count(), 0);
  await owner.expectClean(`resetting the setting ${key}`);
}

// A value the server must refuse: a 400, the reason on the page, the stored
// value back in the box and still there after a reload.
export async function refuseSetting(owner: Person, key: string, value: number | string, reason: string): Promise<void> {
  const before = await shownValue(owner, key);
  owner.allow({ method: "PUT", path: SETTINGS_PATH, status: 400 });
  const refused = await changeSetting(owner, key, value);
  assert.equal(refused.status, 400, `${key} = ${value} is refused: ${refused.text}`);
  await settingsStatus(owner).filter({ hasText: reason }).waitFor();
  assert.equal(await shownValue(owner, key), before, `${key} shows the stored value again`);
  await deskPage(owner, "settings", "site settings");
  assert.equal(await shownValue(owner, key), before, `${key} kept its value`);
  await owner.expectClean(`a refused value for ${key}`);
}

// Clean-up for a finally block only: the owner in a browser of their own
// (Person.run has closed the test's by then), without the pages.
export async function cleanUp(steps: (owner: Person) => Promise<unknown>): Promise<void> {
  const owner = await Person.open("owner-cleanup", "owner");
  try {
    await owner.goto("/about");
    await steps(owner);
  } finally {
    await owner.close();
  }
}

export async function clearSettings(...keys: string[]): Promise<void> {
  await cleanUp(async (owner) => {
    for (const key of keys) {
      const reset = await callAs(owner, "PUT", "/api/admin/settings", { key, reset: true });
      assert.equal(reset.status, 200, `clean up ${key}: ${JSON.stringify(reset)}`);
    }
  });
}

// ---- desk forms that sit in a panel, one label per box ----

// Presses a button in a panel and checks the server took it and the panel
// says so.
export async function pressAndSee(
  owner: Person, method: string, path: RegExp, button: Locator, want: { status: number; note?: Locator; text?: string },
): Promise<Answer> {
  if (want.status >= 400) owner.allow({ method, path, status: want.status });
  const answer = await owner.write(method, path, () => button.click());
  assert.equal(answer.status, want.status, `${method} ${path}: ${answer.text}`);
  if (want.note && want.text) await want.note.filter({ hasText: want.text }).waitFor();
  return answer;
}

// The panel that sits under a feature's own switch on the settings page.
export async function switchPanel(owner: Person, key: string, selector: string): Promise<Locator> {
  await deskPage(owner, "settings", "site settings");
  await settingRow(owner, key);
  const panel = owner.page.locator(selector);
  await panel.waitFor();
  return panel;
}

// ---- refusals ----

export type Call = readonly [method: string, path: string, body?: unknown];

// The server's own refusal for calls this person has no button for: each
// one a 403 that says why.
export async function expectRefused(person: Person, calls: readonly Call[]): Promise<void> {
  await person.goto("/about");
  for (const [method, path, body] of calls) {
    const { pathname } = new URL(path, BASE_URL);
    person.allow({ method, path: new RegExp(`^${pathname}$`), status: 403 });
    const refused = await callAs(person, method, path, body ?? {});
    assert.equal(refused.status, 403, `${method} ${path} as ${person.name}: ${JSON.stringify(refused).slice(0, 300)}`);
    const message = String((refused.data as { error?: unknown } | null)?.error ?? "");
    assert.ok(message.length > 0, `${method} ${path} says why it refused`);
  }
  await person.expectClean("being refused the owner's tools");
}
