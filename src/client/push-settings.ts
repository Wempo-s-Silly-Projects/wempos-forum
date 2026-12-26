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

// Phone notifications (Web Push) in Settings: one switch, OFF until the
// member taps it (the browser's permission prompt only shows then), the
// per-type switches, what a private message may show on the lock screen,
// the devices list and a test button. The server side is api/push.ts; the
// notification itself is drawn by the "Push notifications" section of
// public/sw.js, with words this page hands it in the member's language.
import { api, fieldOf } from "./api.ts";
import type { ApiOptions } from "./api.ts";
import { t } from "./i18n.ts";
import { serviceWorkerUrl } from "./sw-register.ts";

export const PUSH_PATH = "/api/me/push";
const DEVICES_PATH = PUSH_PATH + "/subscriptions";
// Message type the service worker listens for (protocol value, never painted).
export const PUSH_STRINGS_MESSAGE = "forum-push-strings";
// The words the service worker needs, by its own name for each.
export const PUSH_STRING_KEYS: Readonly<Record<string, string>> = Object.freeze({
  title: "shell.brand",
  reply: "push.msgReply",
  mention: "push.msgMention",
  thread: "push.msgThread",
  dm: "push.msgDm",
  dmFrom: "push.msgDmFrom",
  picture: "push.msgPicture",
  test: "push.msgTest",
});
const TYPE_KEYS = Object.freeze([
  ["reply", "push.typeReply"], ["mention", "push.typeMention"], ["dm", "push.typeDm"],
] as const);
const PREVIEW_KEYS = Object.freeze([
  ["none", "push.previewNone"], ["sender", "push.previewSender"], ["text", "push.previewText"],
] as const);

type PushApi = (path: string, options: ApiOptions) => Promise<unknown>;
type Nav = Navigator & { standalone?: boolean };
interface Prefs { reply: boolean; mention: boolean; dm: boolean; dmPreview: string }
interface Deps { win?: Window; nav?: Nav; apiFn?: PushApi }
interface Device { id: number; label: string }

// iPhone/iPad (iPadOS reports itself as a Mac with touch).
export function isIos(nav: Nav): boolean {
  const ua = String(nav.userAgent || "");
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && Number(nav.maxTouchPoints) > 1);
}

export function isStandalone(win: Window, nav: Nav): boolean {
  return nav.standalone === true || Boolean(win.matchMedia?.("(display-mode: standalone)").matches); // i18n-ignore: media query
}

// "ok", "ios-browser" (iPhone outside the home-screen app: Apple only allows
// push there) or "unsupported".
export function pushSupport(win: Window, nav: Nav): "ok" | "ios-browser" | "unsupported" {
  const capable = "serviceWorker" in nav && "PushManager" in win && "Notification" in win; // i18n-ignore: API names
  if (isIos(nav) && !isStandalone(win, nav)) return "ios-browser";
  return capable ? "ok" : "unsupported";
}

export function urlBase64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const base64 = (value + "===".slice((value.length + 3) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) out[index] = binary.charCodeAt(index);
  return out;
}

// A short device name for the devices list: browser and system names only.
export function deviceLabel(ua: string): string {
  const browser = /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Edg\//.test(ua) ? "Edge" // i18n-ignore: product names
    : /Firefox|FxiOS/.test(ua) ? "Firefox" : /OPR\//.test(ua) ? "Opera" // i18n-ignore: product names
      : /Chrome|CriOS/.test(ua) ? "Chrome" : /Safari/.test(ua) ? "Safari" : ""; // i18n-ignore: product names
  const system = /Android/.test(ua) ? "Android" : /iPhone|iPad|iPod/.test(ua) ? "iOS" // i18n-ignore: product names
    : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : ""; // i18n-ignore: product names
  return [browser, system].filter(Boolean).join(" · ").slice(0, 60);
}

export function pushStrings(): Record<string, string> {
  return Object.fromEntries(Object.entries(PUSH_STRING_KEYS).map(([name, key]) => [name, t(key)]));
}

// The page's service worker registration, registering /sw.js when the page
// has none yet (local dev registers no worker at boot).
async function registration(nav: Nav, doc: Document): Promise<ServiceWorkerRegistration> {
  const existing = await nav.serviceWorker.getRegistration("/");
  if (existing) return existing;
  const build = doc.querySelector<HTMLMetaElement>('meta[name="app-build"]')?.content || "local";
  await nav.serviceWorker.register(serviceWorkerUrl(build), { scope: "/" });
  return nav.serviceWorker.ready;
}

// Who is signed in here: the id, and a fingerprint of this sign-in.
export interface PushMember { readonly id: number; readonly signIn: string }
let member: PushMember | null = null;
export async function pushMember(id: unknown, csrfToken: unknown): Promise<PushMember> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(csrfToken)));
  return { id: Number(id), signIn: Array.from(new Uint8Array(digest).slice(0, 8), (byte) => byte.toString(16).padStart(2, "0")).join("") };
}

// Which member turned notifications on in this browser, and in which sign-in.
const OWNER_KEY = "wempo-push-owner";
function readOwner(win: Window): PushMember | null {
  try {
    const raw: unknown = JSON.parse(win.localStorage.getItem(OWNER_KEY) ?? "null");
    const id = Number(fieldOf(raw, "id"));
    return id > 0 ? { id, signIn: String(fieldOf(raw, "signIn") ?? "") } : null;
  } catch {
    return null;
  }
}
function writeOwner(win: Window, owner: PushMember | null): void {
  try {
    if (owner) win.localStorage.setItem(OWNER_KEY, JSON.stringify(owner));
    else win.localStorage.removeItem(OWNER_KEY);
  } catch { /* no storage: the next start-up turns this browser off again */ }
}
// Sign-out wipe. If the browser couldn't be turned off just then (offline),
// the next start-up finds no known member and turns it off.
export function clearAllPushOwner(win: Window = window): void {
  writeOwner(win, null);
}

// The service worker gets the owner too: it must not hand a renewed
// subscription to whoever happens to be signed in then.
function handStrings(reg: ServiceWorkerRegistration | null | undefined): void {
  const worker = reg?.active ?? reg?.waiting ?? reg?.installing;
  worker?.postMessage({ type: PUSH_STRINGS_MESSAGE, strings: pushStrings(), owner: member?.id ?? 0 });
}

const prefsFrom = (value: unknown): Prefs => {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  return {
    reply: raw.reply !== false, mention: raw.mention !== false, dm: raw.dm !== false,
    dmPreview: typeof raw.dmPreview === "string" ? raw.dmPreview : "none",
  };
};
const devicesFrom = (value: unknown): Device[] => (Array.isArray(value) ? value : [])
  .map((entry: unknown) => ({ id: Number(fieldOf(entry, "id")), label: String(fieldOf(entry, "label") ?? "") }))
  .filter((device) => device.id > 0);

function note(doc: Document, key: string): HTMLParagraphElement {
  const p = doc.createElement("p");
  p.className = "muted push-note";
  p.textContent = t(key);
  return p;
}

function checkbox(doc: Document, labelKey: string, checked: boolean): [HTMLLabelElement, HTMLInputElement] {
  const label = doc.createElement("label");
  label.className = "notification-pref";
  const box = doc.createElement("input");
  box.type = "checkbox";
  box.checked = checked;
  label.append(box, doc.createTextNode(" " + t(labelKey)));
  return [label, box];
}

// Per-type switches and the lock-screen preview pick, saved on every change.
function createPrefsControls(doc: Document, prefs: Prefs, privateMessages: boolean, save: (next: Prefs) => Promise<boolean>): HTMLDivElement {
  const wrap = doc.createElement("div");
  wrap.className = "push-prefs";
  let current = { ...prefs };
  const boxes = new Map<string, HTMLInputElement>();
  for (const [name, key] of TYPE_KEYS) {
    if (name === "dm" && !privateMessages) continue;
    const [label, box] = checkbox(doc, key, current[name]);
    boxes.set(name, box);
    box.addEventListener("change", () => void commit({ ...current, [name]: box.checked }));
    wrap.append(label);
  }
  const previewLabel = doc.createElement("label");
  previewLabel.className = "push-preview";
  previewLabel.append(doc.createTextNode(t("push.previewLabel") + " "));
  const select = doc.createElement("select");
  for (const [value, key] of PREVIEW_KEYS) {
    const option = doc.createElement("option");
    option.value = value;
    option.textContent = t(key);
    select.append(option);
  }
  select.value = current.dmPreview;
  select.addEventListener("change", () => void commit({ ...current, dmPreview: select.value }));
  previewLabel.append(select);
  if (privateMessages) wrap.append(previewLabel);
  async function commit(next: Prefs): Promise<void> {
    if (await save(next)) current = next;
    for (const [name, box] of boxes) box.checked = current[name as keyof Prefs] === true;
    select.value = current.dmPreview;
  }
  return wrap;
}

function createDeviceList(doc: Document, devices: Device[], remove: (id: number) => void): HTMLDivElement {
  const wrap = doc.createElement("div");
  wrap.className = "push-devices";
  if (devices.length === 0) return wrap;
  const heading = doc.createElement("h3");
  heading.textContent = t("push.devicesTitle");
  const list = doc.createElement("ul");
  for (const device of devices) {
    const item = doc.createElement("li");
    const name = doc.createElement("span");
    name.textContent = device.label || t("push.deviceUnknown");
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "button-secondary";
    button.textContent = t("common.remove");
    button.addEventListener("click", () => remove(device.id));
    item.append(name, doc.createTextNode(" "), button);
    list.append(item);
  }
  wrap.append(heading, list);
  return wrap;
}

async function register(sub: PushSubscription, nav: Nav, win: Window, apiFn: PushApi): Promise<void> {
  await apiFn(DEVICES_PATH, { method: "POST", body: { ...sub.toJSON(), label: deviceLabel(String(nav.userAgent || "")) } });
  writeOwner(win, member);
}

// Turns this browser on: permission (only now), subscribe, tell the server.
async function turnOn(nav: Nav, doc: Document, win: Window, publicKey: string, apiFn: PushApi): Promise<"ok" | "denied"> {
  const NotificationApi = (win as Window & { Notification: typeof Notification }).Notification;
  const permission = await NotificationApi.requestPermission();
  if (permission !== "granted") return "denied";
  const reg = await registration(nav, doc);
  const key = urlBase64ToBytes(publicKey);
  let sub = await reg.pushManager.getSubscription();
  // A subscription made for an older key pair can't be used: replace it.
  const oldKey = sub?.options?.applicationServerKey;
  if (sub && oldKey && new Uint8Array(oldKey).join() !== key.join()) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await register(sub, nav, win, apiFn);
  handStrings(reg);
  return "ok";
}

async function turnOff(nav: Nav, win: Window, apiFn: PushApi): Promise<void> {
  writeOwner(win, null);
  const reg = await nav.serviceWorker.getRegistration("/");
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  const endpoint = sub.endpoint;
  await sub.unsubscribe();
  await apiFn(PUSH_PATH + "/unsubscribe", { method: "POST", body: { endpoint } });
}

async function thisBrowserIsOn(nav: Nav, win: Window): Promise<ServiceWorkerRegistration | null> {
  const permission = (win as Window & { Notification?: { permission?: string } }).Notification?.permission;
  if (permission !== "granted") return null;
  const reg = await nav.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ? reg ?? null : null;
}

// At start-up, once it's known who is signed in. The forum only sends to a
// browser while the sign-in that turned notifications on is good, so:
// - the same member in a new sign-in: this browser is registered again;
// - someone else (or nobody we know): it's turned off, it wasn't their pick;
// - nobody signed in: nothing, the forum has already stopped sending.
// The service worker's words follow the language the page is in now.
export async function keepPushFresh(who: PushMember | null, nav: Nav = navigator, win: Window = window, apiFn: PushApi = api): Promise<void> {
  member = who;
  const reg = await thisBrowserIsOn(nav, win);
  const sub = await reg?.pushManager.getSubscription();
  if (!reg || !sub) return;
  const owner = readOwner(win);
  if (!who ? !owner : owner?.id !== who.id) {
    writeOwner(win, null);
    await sub.unsubscribe();
    return;
  }
  if (!who) return;
  if (owner?.signIn !== who.signIn) await register(sub, nav, win, apiFn);
  handStrings(reg);
}

const SIGN_OUT_WAIT_MS = 3000;
// Before a sign-out: this browser stops getting the member's notifications,
// so the next person using it never sees them. Never holds the sign-out up.
export async function forgetPushDevice(nav: Nav = navigator, win: Window = window, apiFn: PushApi = api): Promise<void> {
  const forget = async (): Promise<void> => { if (await thisBrowserIsOn(nav, win)) await turnOff(nav, win, apiFn); };
  await Promise.race([forget().catch(() => {}), new Promise<void>((done) => { setTimeout(done, SIGN_OUT_WAIT_MS); })]);
}

// Fills the panel once GET /api/me/push answered.
async function fillPanel(panel: HTMLElement, doc: Document, data: unknown, { win, nav, apiFn }: Required<Deps>): Promise<void> {
  if (fieldOf(data, "configured") !== true) {
    panel.append(note(doc, "push.notSetUp"));
    return;
  }
  const support = pushSupport(win, nav);
  if (support === "ios-browser") panel.append(note(doc, "push.iosHint"));
  if (support === "unsupported") panel.append(note(doc, "push.unsupported"));
  const status = doc.createElement("p");
  status.className = "muted push-status";
  status.setAttribute("role", "status");
  const say = (key: string) => { status.textContent = t(key); };
  let devicesNode = createDeviceList(doc, [], () => {});
  const showDevices = (value: unknown) => {
    const next = createDeviceList(doc, devicesFrom(value), (id) => void removeDevice(id));
    devicesNode.replaceWith(next);
    devicesNode = next;
  };
  async function removeDevice(id: number) {
    try {
      showDevices(fieldOf(await apiFn(DEVICES_PATH + "/" + id, { method: "DELETE" }), "devices"));
      say("notifPrefs.saved");
    } catch {
      say("notifPrefs.saveError");
    }
  }
  const [toggleLabel, toggle] = checkbox(doc, "push.toggle", false);
  toggle.disabled = support !== "ok";
  if (support === "ok") {
    const reg = await thisBrowserIsOn(nav, win).catch(() => null);
    toggle.checked = Boolean(reg);
    // Keep the service worker's words in the member's current language.
    if (reg) handStrings(reg);
  }
  toggle.addEventListener("change", () => void (async () => {
    toggle.disabled = true;
    try {
      if (toggle.checked) {
        const result = await turnOn(nav, doc, win, String(fieldOf(data, "publicKey")), apiFn);
        toggle.checked = result === "ok";
        say(result === "ok" ? "push.turnedOn" : "push.denied");
      } else {
        await turnOff(nav, win, apiFn);
        say("push.turnedOff");
      }
      showDevices(fieldOf(await apiFn(PUSH_PATH, {}), "devices"));
    } catch {
      toggle.checked = !toggle.checked;
      say("notifPrefs.saveError");
    } finally {
      toggle.disabled = false;
    }
  })());
  const save = async (next: Prefs): Promise<boolean> => {
    try {
      await apiFn(PUSH_PATH + "/prefs", { method: "PUT", body: next });
      say("notifPrefs.saved");
      return true;
    } catch {
      say("notifPrefs.saveError");
      return false;
    }
  };
  const testButton = doc.createElement("button");
  testButton.type = "button";
  testButton.className = "button-secondary";
  testButton.textContent = t("push.test");
  testButton.addEventListener("click", () => void apiFn(PUSH_PATH + "/test", { method: "POST" })
    .then((result) => { showDevices(fieldOf(result, "devices")); say("push.testSent"); }, () => say("notifPrefs.saveError")));
  panel.append(toggleLabel, createPrefsControls(doc, prefsFrom(fieldOf(data, "prefs")), fieldOf(data, "privateMessages") !== false, save), devicesNode, testButton, status);
  showDevices(fieldOf(data, "devices"));
}

// The Settings panel. Returns at once; the server's answer fills it in.
export function createPushPanel(doc: Document, deps: Deps = {}): HTMLElement {
  const full: Required<Deps> = { win: deps.win ?? window, nav: deps.nav ?? navigator, apiFn: deps.apiFn ?? api };
  const panel = doc.createElement("section");
  panel.className = "panel push-panel";
  const heading = doc.createElement("h2");
  heading.textContent = t("push.title");
  panel.append(heading, note(doc, "push.help"));
  void full.apiFn(PUSH_PATH, {}).then(
    (data) => fillPanel(panel, doc, data, full),
    () => { panel.append(note(doc, "notifPrefs.loadError")); },
  );
  return panel;
}
