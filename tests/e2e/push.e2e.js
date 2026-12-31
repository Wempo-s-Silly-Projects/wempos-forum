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

// Phone notifications in a real browser: the settings panel from off to on to
// off, and a push the way the browser hands one over. Google's and Mozilla's
// push services are out of reach here, so the browser's address with them is
// made up. What the forum sends is in tests/push.test.js.
/* global ServiceWorkerRegistration, caches, document */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createECDH, randomBytes } from "node:crypto";
import { after, before, test } from "node:test";
import { chromium } from "playwright";
import { startForum, ROOT } from "./server.js";
import { BASE_URL, BROWSER, closeBrowser, openBrowser, ownerIsSetUp, signUp, visitor } from "./visitor.js";

const GERMAN = { locale: "de-DE", reducedMotion: "reduce" };

function keyPair() {
  const pair = createECDH("prime256v1");
  pair.generateKeys();
  // Node leaves out leading zeros (one key in 256), and the forum only takes all 32 bytes.
  const privateKey = Buffer.from(pair.getPrivateKey("hex").padStart(64, "0"), "hex").toString("base64url");
  return { publicKey: pair.getPublicKey("base64url"), privateKey };
}

/** Asks the page until it has an answer. (waitForFunction doesn't wait for a promise's answer.) */
async function until(page, what, look, arg) {
  for (let tries = 0; tries < 100; tries += 1) {
    const found = await page.evaluate(look, arg);
    if (found) return found;
    await page.waitForTimeout(200);
  }
  return assert.fail(`never saw ${what}`);
}

let forum;
before(async () => {
  // Only a build with a commit in its name uses the worker.
  const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: ROOT, encoding: "utf8" }).trim();
  const { publicKey, privateKey } = keyPair();
  forum = await startForum({ COMMIT_SHA: commit, VAPID_PUBLIC_KEY: publicKey, VAPID_PRIVATE_KEY: privateKey, VAPID_SUBJECT: "mailto:owner@example.com" });
  await openBrowser(forum);
  await ownerIsSetUp();
});
after(async () => {
  await closeBrowser();
  await forum?.stop();
});

/** Runs in the page: a push service that always says yes, and a member who does too. */
function pretendPushService(device) {
  let pass = null;
  const make = () => ({ ...device, options: {}, toJSON: () => device, unsubscribe: async () => { pass = null; } });
  const manager = { getSubscription: async () => pass, subscribe: async () => { pass = make(); return pass; } };
  Object.defineProperty(ServiceWorkerRegistration.prototype, "pushManager", { get: () => manager });
  globalThis.PushManager ??= class {};
  const notification = { permission: "default", requestPermission: async () => { notification.permission = "granted"; return "granted"; } };
  Object.defineProperty(globalThis, "Notification", { value: notification });
}

test("a member turns it on, picks what may buzz, and turns it off again", async () => {
  const member = await visitor(GERMAN);
  await signUp(member, "buzzy");
  const { page } = member;
  const device = { endpoint: "https://fcm.googleapis.com/fcm/send/e2e", keys: { p256dh: keyPair().publicKey, auth: randomBytes(16).toString("base64url") } };
  await page.addInitScript(pretendPushService, device);
  await page.goto(`${BASE_URL}/?settings`);
  const panel = page.locator(".push-panel");
  await panel.waitFor({ state: "attached" });
  const tab = await panel.evaluate((node) => node.closest('[role="tabpanel"]').getAttribute("aria-labelledby"));
  await page.locator(`#${tab.replace("group", "tab")}`).click();
  const [power, reply] = [panel.locator(".notification-pref input").nth(0), panel.locator(".notification-pref input").nth(1)];
  await power.waitFor();
  assert.deepEqual([await power.isChecked(), await reply.isChecked(), await panel.locator("li").count()], [false, true, 0]);

  await power.click();
  await panel.locator("li").waitFor();
  assert.ok((await panel.locator(".push-status").innerText()).trim());
  assert.equal(await power.isChecked(), true);
  assert.equal((await member.get("/api/me/push")).devices.length, 1);

  await reply.click();
  await until(page, "the choice", async () => !(await (await fetch("/api/me/push")).json()).prefs.reply);
  assert.equal(await reply.isChecked(), false);

  await power.click();
  await panel.locator("li").waitFor({ state: "detached" });
  assert.equal(await power.isChecked(), false);
  assert.deepEqual((await member.get("/api/me/push")).devices, []);
  await member.close();
});

test("a push shows up in the member's language", { skip: BROWSER !== "chromium" && "only Chromium lets a test hand over a push" }, async () => {
  // The whole browser: the small headless one can't show notifications.
  const whole = await chromium.launch({ channel: "chromium" });
  const context = await whole.newContext({ ...GERMAN, permissions: ["notifications"] });
  await context.route((url) => url.origin !== BASE_URL, (route) => route.abort());
  const page = await context.newPage();
  await page.goto(`${BASE_URL}/`);
  await page.waitForFunction(() => document.querySelector("#version-tag")?.textContent);
  // What the settings hand over once it's on.
  await page.evaluate(async () => {
    const [{ t }, worker] = await Promise.all([import("/js/core/i18n.js"), navigator.serviceWorker.ready]);
    worker.active.postMessage({ type: "forum-push-strings", strings: { reply: t("push.msgReply"), mention: t("push.msgMention") }, owner: 1 });
  });
  await until(page, "the words", async () => (await (await caches.open("forum-push-strings")).keys()).length === 2);

  const line = await context.newCDPSession(page);
  const registrationId = new Promise((found) => {
    line.on("ServiceWorker.workerRegistrationUpdated", ({ registrations }) => {
      const live = registrations.find(({ isDeleted }) => !isDeleted);
      if (live) found(live.registrationId);
    });
  });
  await line.send("ServiceWorker.enable");
  const push = async (data) => {
    await line.send("ServiceWorker.deliverPushMessage", { origin: BASE_URL, registrationId: await registrationId, data: JSON.stringify(data) });
    return until(page, "the notification", async (tag) => {
      const [first] = await (await navigator.serviceWorker.ready).getNotifications({ tag });
      return first && { body: first.body, url: first.data.url };
    }, data.tag);
  };
  assert.deepEqual(await push({ type: "reply", actor: "bob", url: "/posts/1", tag: "post-2" }), { body: "bob hat dir geantwortet", url: "/posts/1" });
  assert.deepEqual(await push({ type: "mention", actor: "bob", url: "/posts/1", tag: "post-3" }), { body: "bob hat dich erwähnt", url: "/posts/1" });
  await whole.close();
});
