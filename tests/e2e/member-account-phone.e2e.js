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

// Phone notifications in Settings: on, the switches, the devices list, the
// test button and off. The browser's push service is a site far away and this
// forum has no build stamp, so no service worker: those two are played here.
// The worker and the notification itself are push.phone.js.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { openSettings, say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { freshMember, saves } from "./kit.js";

after(closeBrowser);

// The shape of a real subscription, with an address nobody has.
const FAKE_PUSH_SERVICE = `(() => {
  let sub = null;
  const make = (key) => ({
    endpoint: "https://fcm.googleapis.com/fcm/send/browser-check",
    options: { applicationServerKey: key },
    toJSON() { return { endpoint: this.endpoint, keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } }; },
    async unsubscribe() { sub = null; return true; },
  });
  const pushManager = {
    getSubscription: async () => sub,
    subscribe: async ({ applicationServerKey }) => (sub = make(applicationServerKey)),
  };
  const registration = { pushManager };
  navigator.serviceWorker.getRegistration = async () => registration;
  Object.defineProperty(navigator.serviceWorker, "ready", { get: () => Promise.resolve(registration) });
  Object.defineProperty(Notification, "permission", { get: () => "granted" });
  Notification.requestPermission = async () => "granted";
})();`;

const said = (person, key) => person.page.locator(".push-status", { hasText: say(key) }).waitFor();

test("a member turns phone notifications on, picks what buzzes, drops the device and turns them off", async () => {
  const { person } = await freshMember("buzz");
  await person.run("phone-notifications", async () => {
    const page = person.page;
    await page.addInitScript(FAKE_PUSH_SERVICE);
    const panel = page.locator(".push-panel");
    const toggle = panel.getByLabel(say("push.toggle"));
    const devices = panel.locator(".push-devices li");
    const replies = panel.getByLabel(say("push.typeReply"));
    const turnOn = async () => {
      await saves(person, "turning phone notifications on", "POST", /^\/api\/me\/push\/subscriptions$/, () => toggle.check());
      await said(person, "push.turnedOn");
      await devices.first().waitFor();
      assert.equal(await devices.count(), 1, "this browser is on the list once");
    };

    await openSettings(person, "account");
    await toggle.waitFor();
    assert.equal(await toggle.isChecked(), false, "off until the member asks");
    await turnOn();

    await saves(person, "no buzz for replies", "PUT", /^\/api\/me\/push\/prefs$/, () => replies.uncheck());
    await said(person, "notifPrefs.saved");
    await openSettings(person, "account");
    await devices.first().waitFor();
    assert.equal(await replies.isChecked(), false, "the switch stays off after a reload");
    assert.equal(await panel.getByLabel(say("push.typeMention")).isChecked(), true, "another switch changed too");

    await saves(person, "removing the device", "DELETE", /^\/api\/me\/push\/subscriptions\/\d+$/, () => devices.first().getByRole("button").click());
    await devices.first().waitFor({ state: "detached" });
    // With no device on the list the forum has nobody to send to.
    await saves(person, "the test button", "POST", /^\/api\/me\/push\/test$/, () => panel.getByRole("button", { name: say("push.test") }).click());
    await said(person, "push.testSent");

    await openSettings(person, "account");
    await toggle.waitFor();
    await turnOn();
    await saves(person, "turning phone notifications off", "POST", /^\/api\/me\/push\/unsubscribe$/, () => toggle.uncheck());
    await said(person, "push.turnedOff");
    await devices.first().waitFor({ state: "detached" });
    await person.expectClean("phone notifications");
  });
});
