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

// Phone notifications on the browser's side: what public/sw.js shows and does
// with a push, whose browser they stay on for, and the script that makes the
// owner's keys. The sending side is in tests/push.test.js.
import assert from "node:assert/strict";
import { createECDH } from "node:crypto";
import { closeSync, fstatSync, mkdtempSync, openSync, readFileSync, readSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import vm from "node:vm";
import { vapidKeysFrom } from "../api/core/web-push.js";
import { setCsrfToken, signInMark } from "../public/js/core/api.js";
import { state } from "../public/js/core/state.js";
import { deviceName, forgetDevice, keepFresh, turnOff, turnOn } from "../public/js/members/push-device.js";
import { instructions, makeVapidKeys } from "../scripts/vapid-keys.js";

const SITE = "https://forum.test";
// Slow browsers get 15 seconds here. Once the tests are done, nobody has to wait for that.
const { setTimeout: startTimer } = globalThis;
globalThis.setTimeout = (...args) => startTimer(...args).unref();
const WORKER = readFileSync(new URL("../public/sw.js", import.meta.url), "utf8");
const seconds = () => Math.floor(Date.now() / 1000);

// ---- The worker

/** The worker with one member signed in (or nobody), and what it did. */
function startWorker({ pushManager = {}, session = { csrfToken: "tok", user: { id: 7 } }, windows = [] } = {}) {
  const did = { asked: [], shown: [], opened: [] };
  const heard = {};
  const kept = new Map();
  const cache = { match: async (key) => kept.get(key)?.clone(), put: async (key, reply) => { kept.set(key, reply); } };
  const self = {
    location: new URL(`${SITE}/sw.js?build=1@abcdefg`), navigator: { languages: ["en"] },
    addEventListener: (type, listener) => { heard[type] = listener; },
    registration: { pushManager, showNotification: async (title, options) => { did.shown.push({ title, ...options }); } },
    clients: { matchAll: async () => windows, openWindow: async (url) => { did.opened.push(url); } },
  };
  vm.runInNewContext(WORKER, {
    self, caches: { open: async () => cache }, URL, Request, Response, atob, setTimeout,
    fetch: async (path, { method = "GET", body, headers } = {}) => {
      did.asked.push({ path, method, body: body && JSON.parse(body), token: headers?.["X-CSRF-Token"] });
      return Response.json(path === "/api/session" ? session : { publicKey: "AQAB" });
    },
  });
  const send = async (type, event = {}) => {
    const waits = [];
    heard[type]({ ...event, waitUntil: (work) => { waits.push(work); } });
    await Promise.all(waits);
    return did;
  };
  return {
    send,
    push: async (data) => (await send("push", { data: data && { json: () => JSON.parse(data) } })).shown.at(-1),
    words: (strings, owner = 7, origin = SITE) => send("message", { origin, ports: [], data: { type: "forum-push-strings", strings, owner } }),
    tap: (data) => send("notificationclick", { notification: { data, close: () => {} } }),
  };
}
const writes = ({ asked }) => asked.filter(({ method }) => method === "POST");

test("a push is shown in the member's words, English until there are any", async () => {
  const worker = startWorker();
  const reply = JSON.stringify({ type: "reply", actor: "bob", url: "/posts/5", tag: "post-9", at: 1 });
  const first = await worker.push(reply);
  assert.deepEqual([first.title, first.body, first.tag], ["Wempo's Forum", "bob replied to you", "post-9"]);
  assert.deepEqual({ ...first.data }, { url: "/posts/5", type: "reply", at: 1 });

  await worker.words({ reply: "{name} hat dir geantwortet", mention: 5, thread: " ", test: "x".repeat(201), other: "?" });
  assert.equal((await worker.push(reply)).body, "bob hat dir geantwortet");
  assert.equal((await worker.push('{"type":"mention","actor":"bob"}')).body, "bob mentioned you");
  assert.equal((await worker.push('{"type":"test"}')).body, "phone notifications are working :3");

  await worker.words({ reply: "gotcha" }, 7, "https://evil.test");
  assert.equal((await worker.push(reply)).body, "bob hat dir geantwortet", "another site has no say");
});

test("a push we can't read still shows something, and says nothing", async () => {
  const worker = startWorker();
  for (const data of [null, "not json", "null", "{}", '{"type":"title"}', '{"type":"constructor","actor":"bob"}', '{"type":"dm","actor":"bob"}']) {
    const shown = await worker.push(data);
    assert.deepEqual([shown.title, shown.body, shown.data.url], ["Wempo's Forum", "", "/"], String(data));
  }
});

test("a tap only ever opens the forum, and leaves other tabs alone", async () => {
  for (const [url, address] of [["/posts/5?x=1#p", "/posts/5?x=1#p"], ["https://evil.test/", "/"], ["//evil.test/", "/"], [String.raw`/\evil.test`, "/"], [undefined, "/"]]) {
    const { opened } = await startWorker().tap({ url });
    assert.deepEqual(opened, [SITE + address], String(url));
  }
  const focused = [];
  const tabs = ["/", "/posts/5"].map((path) => ({ url: SITE + path, focus: async () => { focused.push(path); } }));
  const { opened } = await startWorker({ windows: tabs }).tap({ url: "/posts/5" });
  assert.deepEqual([focused, opened], [["/posts/5"], []]);
});

test("a tap counts once, within the hour, and only for real notifications", async () => {
  const at = seconds();
  assert.deepEqual(writes(await startWorker().tap({ url: "/posts/5", type: "reply", at })), [
    { path: "/api/me/push/opened", method: "POST", body: { type: "reply", at }, token: "tok" },
  ]);
  for (const data of [{ type: "reply", at: at - 4000 }, { type: "reply" }, { type: "test", at }, {}]) {
    const did = await startWorker().tap({ url: "/", ...data });
    assert.deepEqual([writes(did), did.opened.length], [[], 1], JSON.stringify(data));
  }
  assert.deepEqual(writes(await startWorker({ session: { user: null } }).tap({ url: "/", type: "reply", at })), []);
});

test("an address the browser dropped or swapped is renewed, for the member who said yes only", async () => {
  const device = { endpoint: "https://fcm.googleapis.com/new", keys: { p256dh: "p", auth: "a" } };
  const pass = { ...device, toJSON: () => device };
  const made = [];
  const dropped = startWorker({ pushManager: { getSubscription: async () => null, subscribe: async (options) => { made.push(options); return pass; } } });
  await dropped.words({}, 7);
  const did = await dropped.send("pushsubscriptionchange", { newSubscription: null, oldSubscription: { endpoint: "https://fcm.googleapis.com/old" } });
  assert.deepEqual(made.map(({ userVisibleOnly, applicationServerKey }) => [userVisibleOnly, [...applicationServerKey]]), [[true, [1, 0, 1]]]);
  assert.deepEqual(writes(did), [
    { path: "/api/me/push/subscriptions", method: "POST", token: "tok", body: { ...device, replaces: "https://fcm.googleapis.com/old" } },
  ]);

  const swapped = startWorker();
  await swapped.words({}, 7);
  assert.deepEqual(writes(await swapped.send("pushsubscriptionchange", { newSubscription: pass }))[0].body, device);
  const someoneElse = startWorker();
  await someoneElse.words({}, 8);
  assert.deepEqual(writes(await someoneElse.send("pushsubscriptionchange", { newSubscription: pass })), []);
  assert.deepEqual(writes(await startWorker().send("pushsubscriptionchange", { newSubscription: pass })), [], "nobody known");
});

// ---- The page

const OWNER = "wempo-push-owner";

/** This process as a browser. key: which of the forum's keys its address was made for, null for no address yet. */
function browser(t, { permission = "granted", owner = null, key = [1, 0, 1], answer = "granted" } = {}) {
  const log = [];
  const stored = new Map(owner ? [[OWNER, JSON.stringify(owner)]] : []);
  const passFor = (bytes) => ({
    endpoint: "https://fcm.googleapis.com/x", options: { applicationServerKey: Uint8Array.from(bytes).buffer },
    toJSON: () => ({ endpoint: "https://fcm.googleapis.com/x" }), unsubscribe: async () => { log.push("unsubscribe"); },
  });
  let pass = key && passFor(key);
  const pushManager = { getSubscription: async () => pass, subscribe: async ({ applicationServerKey }) => { log.push("subscribe"); pass = passFor(applicationServerKey); return pass; } };
  const worker = { pushManager, active: { postMessage: ({ type, owner: id }) => log.push(`${type} ${id}`) } };
  const pretend = {
    navigator: { userAgent: "Mozilla/5.0 (Android 16; Mobile; rv:150.0) Gecko/150.0 Firefox/150.0", serviceWorker: { getRegistration: async () => worker, ready: Promise.resolve(worker) } },
    Notification: { permission, requestPermission: async () => { log.push("ask"); return answer; } },
    localStorage: { getItem: (name) => stored.get(name) ?? null, setItem: (name, value) => { stored.set(name, value); }, removeItem: (name) => { stored.delete(name); } },
    fetch: async (path, { method, body }) => { log.push(`${method} ${path} ${body}`); return Response.json({}); },
  };
  for (const [name, value] of Object.entries(pretend)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    t.after(() => (before ? Object.defineProperty(globalThis, name, before) : delete globalThis[name]));
  }
  return { log, owner: () => JSON.parse(stored.get(OWNER) ?? "null") };
}

async function signIn(id, token) {
  state.user = id && { id };
  setCsrfToken(token);
  return { id, signIn: await signInMark() };
}
const REGISTERED = 'POST /api/me/push/subscriptions {"endpoint":"https://fcm.googleapis.com/x","label":"Firefox · Android"}';

test("turning it on asks first, and an address for an older key is made anew", async (t) => {
  const alice = await signIn(7, "token-1");
  const said = browser(t, { permission: "default", answer: "denied", key: null });
  assert.equal(await turnOn("AQAB"), false);
  assert.deepEqual([said.log, said.owner()], [["ask"], null]);

  const fresh = browser(t, { key: null });
  assert.equal(await turnOn("AQAB"), true);
  assert.deepEqual([fresh.log, fresh.owner()], [["ask", "subscribe", REGISTERED, "forum-push-strings 7"], alice]);
  const same = browser(t);
  await turnOn("AQAB");
  assert.deepEqual(same.log, ["ask", REGISTERED, "forum-push-strings 7"]);
  const older = browser(t, { key: [9, 9, 9] });
  await turnOn("AQAB");
  assert.deepEqual(older.log.slice(0, 3), ["ask", "unsubscribe", "subscribe"]);
});

test("a visit keeps it going for whoever turned it on, and stops it for anyone else", async (t) => {
  const alice = await signIn(7, "token-1");
  assert.match(alice.signIn, /^[0-9a-f]{16}$/);
  const visit = async (options) => {
    const page = browser(t, options);
    await keepFresh();
    return [page.log, page.owner()];
  };
  assert.deepEqual(await visit({ owner: alice }), [["forum-push-strings 7"], alice]);
  assert.deepEqual(await visit({ owner: alice, permission: "denied" }), [[], alice]);
  assert.deepEqual(await visit({}), [["unsubscribe"], null], "nobody we know turned it on");
  const again = await signIn(7, "token-2");
  assert.deepEqual(await visit({ owner: alice }), [[REGISTERED, "forum-push-strings 7"], again], "a new sign-in registers again");
  await signIn(8, "token-3");
  assert.deepEqual(await visit({ owner: alice }), [["unsubscribe"], null], "somebody else");
  await signIn(null, "");
  assert.deepEqual(await visit({ owner: alice }), [[], alice], "signed out: the forum stopped by itself");
  assert.deepEqual(await visit({}), [["unsubscribe"], null]);
});

test("turning it off tells the forum; signing out takes this browser off too", async (t) => {
  const alice = await signIn(7, "token-1");
  const off = browser(t, { owner: alice });
  await turnOff();
  assert.deepEqual([off.log, off.owner()], [["unsubscribe", 'POST /api/me/push/unsubscribe {"endpoint":"https://fcm.googleapis.com/x"}'], null]);
  const out = browser(t, { owner: alice });
  await forgetDevice();
  assert.deepEqual([out.log, out.owner()], [["unsubscribe"], null]);
});

test("a device is named after its browser and system", () => {
  const name = (rest) => deviceName(`Mozilla/5.0 ${rest}`);
  assert.equal(name("(Linux; Android 16) Chrome/140 Mobile Safari/537"), "Chrome · Android");
  assert.equal(name("(Linux; Android 16) SamsungBrowser/30 Chrome/140 Safari/537"), "Samsung Internet · Android");
  assert.equal(name("(Windows NT 10.0) Chrome/140 Safari/537 Edg/140"), "Edge · Windows");
  assert.equal(name("(iPhone; CPU iPhone OS 26_0 like Mac OS X) Version/26 Safari/604"), "Safari · iOS");
  assert.equal(name("(X11; Linux x86_64; rv:150.0) Gecko Firefox/150"), "Firefox · Linux");
  assert.equal(deviceName("curl/8"), "");
});

// ---- The owner's keys

test("the key script makes a pair the forum takes, keeps the private one quiet, and never writes over it", (t) => {
  const folder = join(mkdtempSync(join(tmpdir(), "wempo-vapid-")), "keys");
  const files = makeVapidKeys(folder);
  const key = openSync(files.privatePath);
  t.after(() => closeSync(key));
  const secret = readFileSync(key, "utf8");
  assert.equal(fstatSync(key).mode & 0o777, 0o600);
  assert.equal(readFileSync(files.publicPath, "utf8"), files.publicKey);
  const pair = createECDH("prime256v1");
  pair.setPrivateKey(secret, "base64url");
  assert.equal(pair.getPublicKey("base64url"), files.publicKey);
  assert.ok(vapidKeysFrom({ VAPID_PUBLIC_KEY: files.publicKey, VAPID_PRIVATE_KEY: secret, VAPID_SUBJECT: "mailto:you@example.com" }));

  const said = instructions(files);
  assert.ok(said.includes(files.publicKey) && !said.includes(secret));
  assert.throws(() => makeVapidKeys(folder), /already exists/);
  // Read again through the open file, and the path still leads to that same file.
  const after = Buffer.alloc(Buffer.byteLength(secret) + 1);
  assert.equal(after.toString("utf8", 0, readSync(key, after, 0, after.length, 0)), secret);
  assert.equal(statSync(files.privatePath).ino, fstatSync(key).ino);
});
