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

// This browser's own side of phone notifications: turning them on and off,
// and making sure they only ever belong to the member who said yes here.
// public/sw.js shows them, api/push.js sends them.
import { api, signInMark } from "../core/api.js";
import { t } from "../core/i18n.js";
import { state } from "../core/state.js";
import { device } from "../core/storage.js";
import { isApple, isInstalled } from "./install.js";

export const PUSH_PATH = "/api/me/push";
const OWNER = "wempo-push-owner"; // { id, signIn }: who said yes in this browser, in which sign-in
const READY_WAIT_MS = 15_000;
const SIGN_OUT_WAIT_MS = 3000;
// The service worker shows these, and it can't look texts up itself.
const WORDS = Object.freeze({ title: "shell.brand", reply: "push.msgReply", mention: "push.msgMention", thread: "push.msgThread", test: "push.msgTest" });

/** The text that says why this browser can't do it, or null when it can. */
export function whyNot() {
  if (isApple(navigator) && !isInstalled()) return "push.iosHint";
  return "serviceWorker" in navigator && "PushManager" in globalThis && "Notification" in globalThis ? null : "push.unsupported";
}

const BROWSERS = [[/SamsungBrowser/, "Samsung Internet"], [/Edg\//, "Edge"], [/Firefox|FxiOS/, "Firefox"], [/OPR\//, "Opera"], [/Chrome|CriOS/, "Chrome"], [/Safari/, "Safari"]];
const SYSTEMS = [[/Android/, "Android"], [/iPhone|iPad|iPod/, "iOS"], [/Windows/, "Windows"], [/Mac OS X/, "macOS"], [/Linux/, "Linux"]];
/** "Firefox · Android": enough to tell your own devices apart. */
export const deviceName = (agent) => [BROWSERS, SYSTEMS].map((list) => list.find(([shape]) => shape.test(agent))?.[1]).filter(Boolean).join(" · ");

function keyBytes(text) {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(text.length / 4) * 4, "=");
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

const timeout = (ms) => new Promise((done) => { setTimeout(done, ms); });

/** The page's service worker. js/boot-loader.js registers it on a deployed forum, never while developing. */
async function registration() {
  const ready = await Promise.race([navigator.serviceWorker.ready, timeout(READY_WAIT_MS)]);
  if (!ready) throw new Error("the service worker never got ready");
  return ready;
}

/** { worker, pass } when this browser gets notifications right now, else null. */
async function whatIsOn() {
  if (globalThis.Notification?.permission !== "granted") return null;
  const worker = await navigator.serviceWorker?.getRegistration("/");
  const pass = await worker?.pushManager.getSubscription();
  return pass ? { worker, pass } : null;
}

/** Gives the worker the words in the page's language, and whose they are. */
function handWords({ active, waiting, installing }) {
  const strings = Object.fromEntries(Object.entries(WORDS).map(([name, key]) => [name, t(key)]));
  (active ?? waiting ?? installing)?.postMessage({ type: "forum-push-strings", strings, owner: state.user?.id ?? 0 });
}

/** Is this browser on? Then the worker gets the page's words once more too. */
export async function isOn() {
  const on = await whatIsOn();
  if (on) handWords(on.worker);
  return Boolean(on);
}

async function tellForum(pass) {
  const { id } = state.user;
  await api(`${PUSH_PATH}/subscriptions`, { method: "POST", body: { ...pass.toJSON(), label: deviceName(navigator.userAgent) } });
  device.set(OWNER, JSON.stringify({ id, signIn: await signInMark() }));
}

/** Asks the member, then turns this browser on. False when they said no. */
export async function turnOn(publicKey) {
  if (await Notification.requestPermission() !== "granted") return false;
  const worker = await registration();
  const key = keyBytes(publicKey);
  let pass = await worker.pushManager.getSubscription();
  // One made for an older key pair of the forum is no use.
  const oldKey = pass?.options?.applicationServerKey;
  if (oldKey && new Uint8Array(oldKey).join() !== key.join()) {
    await pass.unsubscribe();
    pass = null;
  }
  pass ??= await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await tellForum(pass);
  handWords(worker);
  return true;
}

export async function turnOff() {
  device.remove(OWNER);
  const pass = await (await navigator.serviceWorker.getRegistration("/"))?.pushManager.getSubscription();
  if (!pass) return;
  const { endpoint } = pass;
  await pass.unsubscribe();
  await api(`${PUSH_PATH}/unsubscribe`, { method: "POST", body: { endpoint } });
}

/**
 * Once it's known who is here. The forum only sends while the sign-in that
 * turned them on is good, so the same member in a new sign-in is registered
 * again. For anyone else they go off: it wasn't their choice. With nobody
 * signed in the forum has already stopped sending.
 */
export async function keepFresh() {
  const on = await whatIsOn();
  if (!on) return;
  const { user } = state;
  const owner = JSON.parse(device.get(OWNER) ?? "null");
  if (user ? owner?.id !== user.id : !owner) {
    device.remove(OWNER);
    await on.pass.unsubscribe();
    return;
  }
  if (!user) return;
  if (owner.signIn !== await signInMark()) await tellForum(on.pass);
  handWords(on.worker);
}

/**
 * On the way out: the next person here never sees this member's. The forum
 * forgot the device together with the sign-in. Without a line it may not work,
 * and then the next visit does it.
 */
export async function forgetDevice() {
  device.remove(OWNER);
  const off = whatIsOn().then((on) => on?.pass.unsubscribe()).catch(() => {});
  await Promise.race([off, timeout(SIGN_OUT_WAIT_MS)]);
}
