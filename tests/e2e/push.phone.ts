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

// Notifications in a real browser (`pnpm e2e:phone push`): the service worker
// gets a push the way the browser hands one over, and the notification it
// shows is read back: right words, the member's language, nothing private.
// What the server encrypts and sends is tested in tests/push.test.ts. Only
// Chromium lets a test hand the worker a push.
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { chromium, type Browser, type CDPSession } from "playwright";
import { BASE_URL, stateFile } from "./browser.ts";

let browser: Browser | null = null;
after(async () => { await browser?.close(); });

interface Shown { title: string; body: string; data: { url: string } }
const WAIT_MS = 20_000;

async function waitFor<T>(what: string, look: () => Promise<T | null | undefined | false>): Promise<T> {
  const deadline = Date.now() + WAIT_MS;
  while (Date.now() < deadline) {
    const found = await look().catch(() => null);
    if (found) return found;
    await new Promise((wake) => { setTimeout(wake, 100); });
  }
  throw new Error("never saw " + what);
}

async function registrationId(cdp: CDPSession): Promise<string> {
  const found = new Promise<string>((done) => {
    cdp.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
      const live = registrations.find((registration) => !registration.isDeleted);
      if (live) done(live.registrationId);
    });
  });
  await cdp.send("ServiceWorker.enable");
  return found;
}

test("a push shows a notification in the member's language, and a private message shows nothing private", async () => {
  // The full browser: the headless shell can't show notifications.
  browser = await chromium.launch({ channel: "chromium" });
  const context = await browser.newContext({ storageState: stateFile("member_a"), locale: "de-DE", permissions: ["notifications"] });
  const page = await context.newPage();
  await page.goto(BASE_URL + "/?settings");
  await waitFor("the worker", () => page.evaluate<boolean>("navigator.serviceWorker.ready.then((reg) => Boolean(reg.active))"));
  await waitFor("the install panel", () => page.evaluate<boolean>(`Boolean(document.querySelector(".install-panel h2")?.textContent)`));
  // The words a member's own settings page hands over when they turn it on.
  await page.evaluate(`import("/js/push-settings.js").then(async ({ pushStrings, PUSH_STRINGS_MESSAGE }) => {
    (await navigator.serviceWorker.ready).active.postMessage({ type: PUSH_STRINGS_MESSAGE, strings: pushStrings() });
  })`);
  await waitFor("the stored words", () => page.evaluate<boolean>(`caches.open("forum-push-strings").then((cache) => cache.match("/__forum-push-strings.json")).then(Boolean)`));

  const cdp = await context.newCDPSession(page);
  const id = await registrationId(cdp);
  const push = async (payload: object): Promise<Shown> => {
    await page.evaluate(`navigator.serviceWorker.ready.then(async (reg) => { for (const old of await reg.getNotifications()) old.close(); })`);
    await cdp.send("ServiceWorker.deliverPushMessage", { origin: BASE_URL, registrationId: id, data: JSON.stringify(payload) });
    return waitFor("a notification", async () => (await page.evaluate<Shown[]>(
      `navigator.serviceWorker.ready.then(async (reg) => (await reg.getNotifications()).map(({ title, body, data }) => ({ title, body, data })))`,
    ))[0]);
  };
  const at = Math.floor(Date.now() / 1000);
  const reply = await push({ type: "reply", actor: "member_b", url: "/posts/1", tag: "post-2", at });
  assert.equal(reply.body, "member_b hat dir geantwortet");
  assert.equal(reply.data.url, "/posts/1");
  const mention = await push({ type: "mention", actor: "member_b", url: "/posts/1", tag: "post-3", at });
  assert.equal(mention.body, "member_b hat dich erwähnt");
  const dm = await push({ type: "dm", url: "/", tag: "dm-1", at });
  assert.equal(dm.body, "du hast eine neue private Nachricht");
  assert.equal(JSON.stringify(dm).includes("member_b"), false);
  await context.close();
});
