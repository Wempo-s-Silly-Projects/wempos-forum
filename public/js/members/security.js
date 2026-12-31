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

// The settings that keep an account safe: password, recovery email, signed-in
// devices, API keys and webhooks.
import { api } from "../core/api.js";
import { el, panel, setMessage } from "../core/dom.js";
import { checkboxField, form, inputField, submitButton } from "../core/forms.js";
import { t } from "../core/i18n.js";
import { navigate } from "../core/router.js";
import { moduleOptedIn, setting } from "../core/site.js";

const MAX_PASSWORD = 128;

const currentPassword = (id, more = {}) => inputField({
  id, name: "currentPassword", label: t("feed.currentPassword"), type: "password", autocomplete: "current-password", required: true, maxlength: MAX_PASSWORD, ...more,
});

// ---- the password -------------------------------------------------------------------

export const passwordPanel = () => panel({ icon: "key-round", text: t("feed.changePasswordTitle") }, t("feed.changePasswordNote"), form("password", [
  currentPassword("current-password", { minlength: 12 }),
  inputField({
    id: "new-password", name: "newPassword", label: t("feed.newPassword"), type: "password", autocomplete: "new-password", required: true,
    minlength: setting("min_password_length"), maxlength: MAX_PASSWORD,
  }),
], t("feed.updatePassword")));

async function changePassword(_sent, text) {
  await api("/api/me/password", { method: "PATCH", body: { currentPassword: text("currentPassword"), newPassword: text("newPassword") } });
  await navigate("/");
  setMessage(t("profile.passwordChanged"));
}

// ---- the recovery email --------------------------------------------------------------

const code = (id) => inputField({ id, name: "code", label: t("twofa.codeOrBackup"), autocomplete: "one-time-code", required: true, minlength: 6, maxlength: 16 });

function recoveryBody({ available, canAdd, twoFactor, email, pending }) {
  if (available !== true) return el("div", { class: "recovery-email-body" }, el("p", { class: "muted", text: t("errors.emailUnavailable") }));
  const now = email ? t("recoveryEmail.current", { email }) : t("recoveryEmail.none");
  const waiting = pending?.email ? ` ${t("recoveryEmail.pending", { email: pending.email })}` : "";
  const remove = email && form("recovery-email-remove", [
    currentPassword("recovery-email-remove-password"), twoFactor === true && code("recovery-email-remove-code"),
  ], t("recoveryEmail.remove"));
  if (remove) {
    remove.classList.add("recovery-email-remove");
    remove.querySelector("button[type=submit]").classList.replace("button-primary", "button-secondary");
  }
  return el("div", { class: "recovery-email-body" },
    el("p", { class: "recovery-email-status", role: "status", text: now + waiting }),
    canAdd !== false && form("recovery-email", [
      inputField({ id: "recovery-email-address", name: "email", label: t("recoveryEmail.email"), type: "email", autocomplete: "email", required: true, maxlength: 254 }),
      currentPassword("recovery-email-password"),
      twoFactor === true && code("recovery-email-code"),
      checkboxField({ id: "recovery-email-consent", name: "consent", label: t("recoveryEmail.consent") }),
    ], t("recoveryEmail.save")),
    remove);
}

async function refreshRecovery(box) {
  const saved = await api("/api/me/email");
  // A kid account can't add one, so there's only something to show when one is already there.
  if (saved.canAdd === false && !saved.email) return box.remove();
  const body = recoveryBody(saved);
  box.querySelector(".recovery-email-body")?.remove();
  box.append(body);
}

export function recoveryPanel() {
  const box = panel({ icon: "mail", text: t("recoveryEmail.title") }, t("recoveryEmail.note"));
  box.classList.add("recovery-email-panel");
  // When this can't be read, the title and the note are all there is.
  refreshRecovery(box).catch(() => {});
  return box;
}

const proof = (text) => ({ currentPassword: text("currentPassword"), ...(text("code") ? { code: text("code") } : {}) });

async function addRecovery(sent, text, values) {
  const email = text("email");
  const answer = await api("/api/me/email", { method: "POST", body: { email, consent: values.has("consent"), ...proof(text) } });
  await refreshRecovery(sent.closest(".recovery-email-panel"));
  setMessage(t("recoveryEmail.sent", { email: answer?.pending?.email ?? email }));
}

async function removeRecovery(sent, text) {
  await api("/api/me/email", { method: "DELETE", body: proof(text) });
  await refreshRecovery(sent.closest(".recovery-email-panel"));
  setMessage(t("recoveryEmail.removed"));
}

// ---- signed-in devices ------------------------------------------------------------------

export function devicesPanel() {
  const box = panel({ icon: "smartphone", text: t("account.sessionsTitle") }, t("account.sessionsNote"),
    el("div", { class: "sessions-count", role: "status" }),
    el("button", {
      type: "button", class: "button button-secondary", icon: "logout", hidden: true, data: { action: "sessions-sign-out-others" }, text: t("account.sessionsSignOut"),
    }));
  box.classList.add("sessions-panel");
  return box;
}

export function showDevices(box, others) {
  const count = Math.max(0, Number(others) || 0);
  box.querySelector(".sessions-count").textContent = count ? t("account.sessionsCount", { count }) : t("account.sessionsNone");
  box.querySelector("button").hidden = count === 0;
}

async function signOutOthers(button) {
  const box = button.closest(".sessions-panel");
  button.disabled = true;
  try {
    const answer = await api("/api/me/sessions/sign-out-others", { method: "POST", body: {} });
    showDevices(box, 0);
    box.querySelector(".sessions-count").textContent = t("account.sessionsDone", { count: Number(answer?.signedOut) || 0 });
  } finally {
    button.disabled = false;
  }
}

// ---- API keys (module user-api-keys) ------------------------------------------------------

const KEYS = "/api/api-keys";
const KEY_NAME_CHARS = 40;
const SCOPE_LABELS = Object.freeze({
  whoami: "apiKeys.scope.whoami", unread: "apiKeys.scope.unread", read: "apiKeys.scope.read", post: "apiKeys.scope.post",
  reply: "common.reply", react: "apiKeys.scope.react", notifications: "notificationsPage.title", saves: "feed.savedTitle",
});
// The rest you tick yourself: they read as you or write as you.
const TICKED = ["whoami", "unread"];

/** Something that's shown this one time, ready to copy. */
const shownOnce = (note, label, value) => [el("p", { class: "muted", text: note }), el("input", { class: "api-keys-token", type: "text", readOnly: true, value, "aria-label": label })];

const tickRow = (label, box) => el("label", { class: "api-keys-scope" }, box, " ", el("span", { text: label }));

function keyRow({ id, name, prefix, lastUsedAt, requestsToday }, { perDay, refresh, say }) {
  const remove = el("button", { type: "button", class: "button button-quiet", icon: "trash", text: t("common.delete") });
  remove.addEventListener("click", async () => {
    remove.disabled = true;
    try {
      await api(`${KEYS}/${id}`, { method: "DELETE" });
      await refresh();
    } catch (error) {
      say(error.message);
      remove.disabled = false;
    }
  });
  const used = lastUsedAt ? t("apiKeys.lastUsed", { when: new Date(lastUsedAt).toLocaleDateString() }) : t("apiKeys.neverUsed");
  const today = perDay ? ` · ${t("apiKeys.today", { count: requestsToday, max: perDay })}` : "";
  return el("li", { class: "api-key" }, el("strong", { text: name }), " ", el("code", { text: `wk_${prefix}…` }), " ", el("span", { class: "muted", text: used + today }), " ", remove);
}

function keyManager(first) {
  const count = el("p", { class: "muted" });
  const list = el("ul", { class: "api-keys-list" });
  const once = el("div", { class: "api-keys-reveal", hidden: true });
  const status = el("p", { class: "api-keys-status", role: "status" });
  const say = (text) => { status.textContent = text; };
  const paint = ({ keys = [], max, requestsPerDay }) => {
    count.textContent = t("apiKeys.count", { count: keys.length, max });
    list.replaceChildren(...keys.map((key) => keyRow(key, { perDay: requestsPerDay, refresh, say })));
  };
  const refresh = async () => paint(await api(KEYS));

  const name = el("input", { class: "api-keys-name", type: "text", maxlength: KEY_NAME_CHARS, required: true, "aria-label": t("apiKeys.name"), placeholder: t("apiKeys.name") });
  const scopes = (first.scopes ?? []).map((scope) => ({ scope, box: el("input", { type: "checkbox", checked: TICKED.includes(scope) }) }));
  const make = submitButton(t("apiKeys.create"));
  const create = async (event) => {
    event.preventDefault();
    make.disabled = true;
    try {
      const made = await api(KEYS, { method: "POST", body: { name: name.value, scopes: scopes.filter(({ box }) => box.checked).map(({ scope }) => scope) } });
      name.value = "";
      say("");
      once.replaceChildren(...shownOnce(t("apiKeys.once"), t("apiKeys.title"), made.token));
      once.hidden = false;
      await refresh();
    } catch (error) {
      say(error.message);
    } finally {
      make.disabled = false;
    }
  };
  paint(first);
  return el("div", { class: "api-keys" }, count,
    el("form", { class: "api-keys-form", on: { submit: create } }, name,
      scopes.map(({ scope, box }) => tickRow(SCOPE_LABELS[scope] ? t(SCOPE_LABELS[scope]) : scope, box)), make),
    once, list, status);
}

/** The panel, or null when the feature is off or the list can't be read. */
export async function apiKeysPanel() {
  if (!moduleOptedIn("user-api-keys")) return null;
  const answer = await api(KEYS).catch(() => null);
  if (!answer) return null;
  const box = panel({ icon: "key-round", text: t("apiKeys.title") }, t(answer.scopes?.includes("read") ? "apiKeys.introFull" : "apiKeys.intro"), keyManager(answer));
  box.classList.add("api-keys-panel");
  return box;
}

// ---- webhooks (module webhooks) -----------------------------------------------------------

const HOOKS = "/api/webhooks";
const EVENT_LABELS = Object.freeze({ post: "boardWatch.first", reply: "feed.repliesTitle", mention: "notifPrefs.kindMention", report: "admin.section.allReports" });
/** What a webhook event is called, in the reader's words. */
const eventLabel = (event) => t(EVENT_LABELS[event.split(".")[0]] ?? event);

/** A button that does `work`, and says what went wrong. */
function rowButton(picture, text, work, say) {
  const button = el("button", { type: "button", class: "button button-quiet", icon: picture, text });
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await work();
    } catch (error) {
      say(error.message);
    } finally {
      button.disabled = false;
    }
  });
  return button;
}

function hookRow({ id, url, events, isOff }, { refresh, say }) {
  const test = rowButton("send", t("webhooks.test"), async () => {
    const { ok, status } = await api(`${HOOKS}/${id}/test`, { method: "POST", body: {} });
    await refresh();
    say(ok ? t("webhooks.arrived") : t("webhooks.failed", { status }));
  }, say);
  const remove = rowButton("trash", t("common.delete"), async () => {
    await api(`${HOOKS}/${id}`, { method: "DELETE" });
    await refresh();
  }, say);
  return el("li", { class: "api-key" }, el("code", { text: url }), " ", el("span", { class: "muted", text: events.map(eventLabel).join(", ") }), " ",
    isOff && el("strong", { text: t("webhooks.off") }), " ", test, " ", remove);
}

function hookManager(first) {
  const list = el("ul", { class: "api-keys-list" });
  const once = el("div", { class: "api-keys-reveal", hidden: true });
  const status = el("p", { class: "api-keys-status", role: "status" });
  const say = (text) => { status.textContent = text; };
  const address = el("input", { class: "api-keys-name", type: "url", required: true, "aria-label": t("webhooks.address"), placeholder: t("webhooks.address") });
  const events = first.events.map((event) => ({ event, box: el("input", { type: "checkbox" }) }));
  const save = submitButton(t("common.save"));
  const create = async (event) => {
    event.preventDefault();
    save.disabled = true;
    try {
      const made = await api(HOOKS, { method: "POST", body: { url: address.value, events: events.filter(({ box }) => box.checked).map((one) => one.event) } });
      address.value = "";
      say("");
      once.replaceChildren(...shownOnce(t("webhooks.once"), t("twofa.secret"), made.secret));
      once.hidden = false;
      await refresh();
    } catch (error) {
      say(error.message);
    } finally {
      save.disabled = false;
    }
  };
  const make = el("form", { class: "api-keys-form", on: { submit: create } }, address, events.map(({ event, box }) => tickRow(eventLabel(event), box)), save);
  const paint = ({ webhooks, max }) => {
    make.hidden = webhooks.length >= max;
    list.replaceChildren(...webhooks.map((hook) => hookRow(hook, { refresh, say })));
  };
  const refresh = async () => paint(await api(HOOKS));
  paint(first);
  return el("div", { class: "api-keys" }, make, once, list, status);
}

/** The panel, or null when webhooks are off here or the list can't be read. */
export async function webhooksPanel() {
  if (!moduleOptedIn("webhooks")) return null;
  const answer = await api(HOOKS).catch(() => null);
  if (!answer) return null;
  const box = panel({ icon: "terminal", text: t("modules.label.webhooks") }, t("webhooks.intro"), hookManager(answer));
  box.classList.add("webhooks-panel");
  return box;
}

export const ACTIONS = { "sessions-sign-out-others": signOutOthers };
export const FORMS = { password: changePassword, "recovery-email": addRecovery, "recovery-email-remove": removeRecovery };
