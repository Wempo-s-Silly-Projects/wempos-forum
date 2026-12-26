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

// The notification part of public/sw.js that talks back to the forum: a tap
// counts once as a daily total, and a subscription the browser dropped or
// swapped is renewed. Plus the sign-out, the start-up words and the install
// button on the page side.
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { asFake, makeFakeDocument } from "./helpers/fake-dom.ts";
import { createInstallPanel } from "../src/client/install-app.ts";
import { forgetPushDevice, keepPushFresh, PUSH_STRINGS_MESSAGE, pushMember } from "../src/client/push-settings.ts";

const ORIGIN = "https://wempos-forum.com";
interface Asked { path: string; method: string; body: unknown; csrf: string | null }

function pushWorker({ pushManager = {}, session = { csrfToken: "tok", user: { id: 7 } }, owner = 7 }: { pushManager?: unknown; session?: unknown; owner?: number } = {}) {
  const asked: Asked[] = [];
  const opened: string[] = [];
  const listeners: Record<string, ((event: unknown) => void)[]> = {};
  const self = {
    registration: { pushManager },
    location: new URL(ORIGIN + "/sw.js?build=1@a"),
    navigator: { languages: ["en"] },
    addEventListener: (type: string, fn: (event: unknown) => void) => { (listeners[type] ??= []).push(fn); },
    clients: { matchAll: async () => [], openWindow: async (url: string) => { opened.push(url); } },
  };
  const fetchImpl = async (path: string, init?: RequestInit) => {
    asked.push({
      path, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : null,
      csrf: new Headers(init?.headers).get("X-CSRF-Token"),
    });
    return Response.json(path === "/api/session" ? session : path === "/api/me/push" ? { publicKey: "AQAB" } : {});
  };
  vm.runInContext(readFileSync(new URL("../public/sw.js", import.meta.url), "utf8"), vm.createContext({
    self, fetch: fetchImpl, caches: { open: async () => ({ match: async (key: string) => (key.includes("owner") ? Response.json(owner) : undefined) }) }, URL, Response, Request, Headers, TextDecoder, atob, btoa, Uint8Array, setTimeout,
  }));
  const fire = async (type: string, fields: Record<string, unknown>) => {
    const waits: Promise<unknown>[] = [];
    for (const listener of listeners[type] ?? assert.fail(type)) {
      listener({ ...fields, waitUntil: (promise: Promise<unknown>) => { waits.push(promise); } });
    }
    await Promise.all(waits);
  };
  return { asked, opened, fire };
}

test("a tap opens the page and counts once, only within an hour and only for real notifications", async () => {
  const at = Math.floor(Date.now() / 1000);
  const tap = async (data: Record<string, unknown>, session?: unknown) => {
    const worker = pushWorker(session ? { session } : {});
    await worker.fire("notificationclick", { notification: { close() {}, data } });
    return { asked: worker.asked.filter((entry) => entry.method === "POST"), opened: worker.opened };
  };
  const good = await tap({ url: "/posts/5", opened: { type: "reply", at } });
  assert.deepEqual(good.opened, [ORIGIN + "/posts/5"]);
  assert.deepEqual(good.asked, [{ path: "/api/me/push/opened", method: "POST", body: { type: "reply", at }, csrf: "tok" }]);
  for (const opened of [{ type: "reply", at: at - 4000 }, { type: "test", at }, { type: "safety", at }, undefined]) {
    const quiet = await tap({ url: "/", opened });
    assert.deepEqual(quiet.asked, []);
    assert.equal(quiet.opened.length, 1, "it still opens");
  }
  assert.deepEqual((await tap({ url: "/", opened: { type: "reply", at } }, { user: null })).asked, [], "no session, no count");
});

test("a dropped or swapped subscription is renewed and handed to the forum", async () => {
  const device = { endpoint: "https://fcm.googleapis.com/new", keys: { p256dh: "p", auth: "a" } };
  const sub = { endpoint: device.endpoint, toJSON: () => device };
  const made: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }[] = [];
  const dropped = pushWorker({ pushManager: {
    getSubscription: async () => null,
    subscribe: async (options: { userVisibleOnly: boolean; applicationServerKey: Uint8Array }) => { made.push(options); return sub; },
  } });
  await dropped.fire("pushsubscriptionchange", { newSubscription: null, oldSubscription: { endpoint: "https://fcm.googleapis.com/old" } });
  assert.deepEqual(made.map((options) => [options.userVisibleOnly, [...options.applicationServerKey]]), [[true, [1, 0, 1]]]);
  assert.deepEqual(dropped.asked.at(-1), {
    path: "/api/me/push/subscriptions", method: "POST", csrf: "tok",
    body: { ...device, replaces: "https://fcm.googleapis.com/old" },
  });
  const swapped = pushWorker({ pushManager: { getSubscription: async () => assert.fail("the browser already gave the new one") } });
  await swapped.fire("pushsubscriptionchange", { newSubscription: sub, oldSubscription: null });
  assert.deepEqual(swapped.asked.at(-1)?.body, device);
  const someoneElse = pushWorker({ owner: 8 });
  await someoneElse.fire("pushsubscriptionchange", { newSubscription: sub, oldSubscription: null });
  assert.deepEqual(someoneElse.asked.map((entry) => entry.method), ["GET"], "never handed to another member's account");
});

// ---- the page side -----------------------------------------------------------

function browser(permission: string, owner: unknown = null) {
  const log: string[] = [];
  const sent: unknown[] = [];
  const store = new Map<string, string>(owner ? [["wempo-push-owner", JSON.stringify(owner)]] : []);
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
  };
  const sub = { toJSON: () => ({ endpoint: "x" }), endpoint: "https://fcm.googleapis.com/x", unsubscribe: async () => { log.push("unsubscribe"); return true; } };
  const reg = { pushManager: { getSubscription: async () => sub }, active: { postMessage: (message: unknown) => sent.push(message) } };
  const apiFn = async (path: string, options: { body?: unknown }) => { log.push(path + " " + JSON.stringify(options.body)); return {}; };
  return {
    log, sent, apiFn, store,
    nav: { serviceWorker: { getRegistration: async () => reg } } as never,
    win: { Notification: { permission }, localStorage } as never,
  };
}

test("signing out takes this browser off the list; one without notifications does nothing", async () => {
  const on = browser("granted");
  await forgetPushDevice(on.nav, on.win, on.apiFn);
  assert.deepEqual(on.log, ["unsubscribe", '/api/me/push/unsubscribe {"endpoint":"https://fcm.googleapis.com/x"}']);
  const off = browser("default");
  await forgetPushDevice(off.nav, off.win, off.apiFn);
  assert.deepEqual(off.log, []);
  const broken = browser("granted");
  await forgetPushDevice(broken.nav, broken.win, async () => { throw new Error("offline"); });
});

test("start-up: words for the same sign-in, a new registration after signing in again, off for anyone else", async () => {
  const alice = await pushMember(7, "token-1");
  assert.match(alice.signIn, /^[0-9a-f]{16}$/);
  const start = async (permission: string, owner: unknown, who: typeof alice | null) => {
    const page = browser(permission, owner);
    await keepPushFresh(who, page.nav, page.win, page.apiFn);
    return { log: page.log.map((line) => line.split(" ")[0]), owner: JSON.parse(page.store.get("wempo-push-owner") ?? "null") as unknown,
      sent: page.sent.map((message) => (({ type, owner: id }) => [type, id])(message as { type: string; owner: number })) };
  };
  const words = [[PUSH_STRINGS_MESSAGE, 7]];
  assert.deepEqual(await start("granted", alice, alice), { log: [], owner: alice, sent: words });
  const again = await pushMember(7, "token-2");
  assert.deepEqual(await start("granted", alice, again), { log: ["/api/me/push/subscriptions"], owner: again, sent: words });
  const off = { log: ["unsubscribe"], owner: null, sent: [] };
  assert.deepEqual(await start("granted", alice, await pushMember(8, "token-3")), off, "another member");
  assert.deepEqual(await start("granted", null, alice), off, "nobody we know");
  assert.deepEqual(await start("granted", null, null), off);
  assert.deepEqual(await start("granted", alice, null), { log: [], owner: alice, sent: [] }, "signed out: the forum stopped already");
  assert.deepEqual(await start("denied", alice, alice), { log: [], owner: alice, sent: [] });
});

const ANDROID = { userAgent: "Mozilla/5.0 (Linux; Android 16) Chrome/140" };
const IPHONE = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)" };
function installPanel({ nav = ANDROID, standalone = false, outcome = "accepted", offered = true } = {}) {
  const win = Object.assign(new EventTarget(), {
    matchMedia: () => ({ matches: standalone }),
    forumInstallPrompt: offered ? { prompt: async () => {}, userChoice: Promise.resolve({ outcome }) } : null,
  });
  const panel = createInstallPanel(makeFakeDocument(), { win: win as never, nav: nav as never });
  const [, , button, status] = asFake(panel).children;
  assert.ok(button && status);
  return { win, button, says: () => status.textContent };
}
const settle = () => new Promise((done) => { setTimeout(done, 5); });

test("install: the button shows when the browser offers it, once, and says when it's done", async () => {
  const yes = installPanel();
  assert.equal(yes.button.hidden, false);
  yes.button.dispatch("click");
  await settle();
  assert.equal(yes.button.hidden, true);
  assert.equal(yes.says(), "install.done");
  assert.equal(yes.win.forumInstallPrompt, null);
  const no = installPanel({ outcome: "dismissed" });
  no.button.dispatch("click");
  await settle();
  assert.equal(no.says(), "install.menu");
});

test("install: no offer, an iPhone and the installed app each get their own line", () => {
  assert.equal(installPanel({ offered: false }).says(), "install.menu");
  assert.equal(installPanel({ offered: false, nav: IPHONE }).says(), "push.iosHint");
  const inside = installPanel({ standalone: true });
  assert.equal(inside.button.hidden, true);
  assert.equal(inside.says(), "install.done");
});
