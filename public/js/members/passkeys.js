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

// Passkeys: the settings panel with yours, and signing in with one. The
// library that talks to the device is fetched when somebody starts.
import { api, setCsrfToken } from "../core/api.js";
import { el, panel, setMessage } from "../core/dom.js";
import { form, inputField } from "../core/forms.js";
import { t } from "../core/i18n.js";
import { state } from "../core/state.js";

const webauthn = () => import("/js/vendor/simplewebauthn-browser/index.js");
const supported = () => typeof globalThis.PublicKeyCredential === "function";
const day = (seconds) => new Date(seconds * 1000).toLocaleDateString();

function passkeyRow({ id, name, createdAt }) {
  return el("li", { class: "passkey-item" },
    el("span", { class: "passkey-name", text: name }),
    el("span", { class: "muted", text: ` ${t("security.passkeyAddedOn", { date: day(createdAt) })}` }),
    el("button", { type: "button", class: "button button-quiet", icon: "trash", data: { action: "passkey-remove", passkeyId: id }, text: t("security.passkeyRemove") }));
}

async function refresh(box) {
  const answer = await api("/api/me/passkeys");
  const rows = answer?.passkeys ?? [];
  box.querySelector(".passkey-list").replaceChildren(
    ...(rows.length ? rows.map(passkeyRow) : [el("li", { class: "muted", text: t("security.passkeyNone") })]));
}

export function passkeyPanel() {
  const box = panel({ icon: "fingerprint", text: t("security.passkeysTitle") }, t("security.passkeysIntro"),
    // A new password or signing out everywhere takes passkeys away, so say it first.
    el("p", { class: "form-note passkey-reset-note", text: t("security.passkeysResetNote") }));
  box.dataset.passkeyPanel = "ready";
  if (!supported()) {
    box.append(el("p", { class: "form-note", text: t("security.passkeyUnsupported") }));
    return box;
  }
  box.append(el("ul", { class: "passkey-list" }), form("passkey-add", [
    inputField({
      id: "passkey-add-password", name: "currentPassword", label: t("twofa.currentPassword"), type: "password",
      maxlength: 128, required: true, autocomplete: "current-password",
    }),
    state.user?.totpEnabled && inputField({
      id: "passkey-add-code", name: "code", label: t("twofa.codeOrBackup"), minlength: 6, maxlength: 16, required: true, autocomplete: "one-time-code",
    }),
    inputField({ id: "passkey-add-name", name: "name", label: t("security.passkeyName"), maxlength: 64 }),
  ], t("security.passkeyAdd")));
  refresh(box).catch((error) => setMessage(error.message, true));
  return box;
}

async function add(sent, text) {
  const options = await api("/api/me/passkeys/options", {
    method: "POST", body: { currentPassword: text("currentPassword"), ...(state.user?.totpEnabled ? { code: text("code") } : {}) },
  });
  const response = await (await webauthn()).startRegistration({ optionsJSON: options });
  await api("/api/me/passkeys", { method: "POST", body: { response, name: text("name") } });
  sent.reset();
  setMessage(t("security.passkeyAdded"));
  await refresh(sent.closest("[data-passkey-panel]"));
}

async function remove(button) {
  await api(`/api/me/passkeys/${button.dataset.passkeyId}`, { method: "DELETE" });
  setMessage(t("security.passkeyRemoved"));
  await refresh(button.closest("[data-passkey-panel]"));
}

/** The guests' button, or null where the browser can't do it. */
export const passkeySignIn = () => supported() && el("button", {
  type: "button", class: "button button-quiet passkey-sign-in", icon: "log-in", data: { action: "passkey-sign-in" }, text: t("security.passkeySignIn"),
});

async function signIn(button) {
  button.disabled = true;
  try {
    const options = await api("/api/auth/passkey/options", { method: "POST", body: {} });
    const response = await (await webauthn()).startAuthentication({ optionsJSON: options });
    const answer = await api("/api/auth/passkey", { method: "POST", body: { response } });
    setCsrfToken(answer?.csrfToken);
    location.reload();
  } finally {
    button.disabled = false;
  }
}

export const ACTIONS = { "passkey-sign-in": signIn, "passkey-remove": remove };
export const FORMS = { "passkey-add": add };
