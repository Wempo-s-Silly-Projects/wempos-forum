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

// Two-step sign-in in the settings: switching it on (with a picture to scan),
// off, and the backup codes. There's no way around a lost phone but those
// codes, so a new set is shown once and kept nowhere.
import { api } from "../core/api.js";
import { el, panel, setMessage } from "../core/dom.js";
import { checkboxField, form, inputField } from "../core/forms.js";
import { t } from "../core/i18n.js";
import { rerender } from "../core/router.js";
import { state } from "../core/state.js";

const SVG = "http://www.w3.org/2000/svg";
const QUIET_EDGE = 4;

const password = (id, more = {}) => inputField({
  id, name: "currentPassword", label: t("twofa.currentPassword"), type: "password", maxlength: 128, required: true, autocomplete: "current-password", ...more,
});
const anyCode = (id, description) => inputField({
  id, name: "code", label: t("twofa.codeOrBackup"), maxlength: 11, required: true, autocomplete: "one-time-code", description,
});

export function twoStepPanel(on) {
  const box = panel({ icon: "shield-check", text: t("twofa.title") }, t(on ? "twofa.introOn" : "twofa.introOff"), on
    ? form("totp-disable", [anyCode("totp-disable-code", t("twofa.disableCodeHelp"))], t("twofa.disable"))
    // The password again: an open tab somebody left behind can't lock the member out.
    : form("totp-setup", [
      password("totp-setup-password", { description: t("twofa.currentPasswordHelp") }),
      checkboxField({ id: "totp-setup-sha256", name: "sha256", label: t("twofa.useSha256"), description: t("twofa.useSha256Help") }),
    ], t("twofa.enable")));
  box.dataset.totpPanel = on ? "on" : "off";
  return box;
}

/** Only while two-step sign-in is on; the codes go when it does. */
export function backupPanel() {
  const box = panel({ icon: "refresh-cw", text: t("twofa.backupTitle") }, t("twofa.backupIntro"),
    el("button", { type: "button", class: "button button-primary", icon: "refresh-cw", data: { action: "backup-generate-ask" }, text: t("twofa.generateAsk") }));
  box.dataset.backupPanel = "ready";
  return box;
}

const FEW_CODES = 3;
/** Under the backup panel's intro: how many codes are left. */
export function showCodesLeft(box, count) {
  const level = count <= 0 ? "none" : count <= FEW_CODES ? "low" : "ok";
  const left = t("account.backupLeft", { count });
  const text = { none: () => t("account.backupNone"), low: () => `${left} ${t("account.backupLow")}`, ok: () => left }[level]();
  box.querySelector("p").after(el("div", { class: "backup-codes-left form-note", data: { level }, text }));
}

/** Everything under the panel's title and intro makes way for the next step. */
function nextStep(box, ...content) {
  const [title, intro] = box.children;
  box.replaceChildren(title, intro, ...content);
}

/** The QR code of an address, drawn in the page, so the secret in it goes nowhere. */
async function qrPicture(address) {
  const { default: qrcode } = await import("/js/vendor/qrcode-generator/qrcode.mjs");
  const qr = qrcode(0, "M");
  qr.addData(address);
  qr.make();
  const size = qr.getModuleCount();
  const dots = [];
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) if (qr.isDark(row, column)) dots.push(`M${column + QUIET_EDGE} ${row + QUIET_EDGE}h1v1h-1z`);
  }
  const shape = (tag, attributes, ...children) => {
    const node = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    node.append(...children);
    return node;
  };
  const whole = size + 2 * QUIET_EDGE;
  return shape("svg", { viewBox: `0 0 ${whole} ${whole}`, class: "totp-qr", role: "img", "aria-label": t("security.qrLabel") },
    shape("rect", { width: whole, height: whole, fill: "#fff" }), shape("path", { d: dots.join(""), fill: "#000" }));
}

const toCopy = (label, value) => el("label", { class: "form-label" }, label, el("input", { class: "form-input", type: "text", readOnly: true, value }));

async function start(sent, text) {
  const { secret, otpauth } = await api("/api/me/totp/setup", {
    method: "POST", body: { currentPassword: text("currentPassword"), algorithm: text("sha256") === "on" ? "SHA256" : "SHA1" },
  });
  // Without the picture there's still the secret to type in.
  const picture = await qrPicture(otpauth).catch(() => null);
  setMessage(t("twofa.setupMessage"));
  nextStep(sent.closest("[data-totp-panel]"), ...[
    el("p", { class: "form-note", text: t("twofa.setupNote") }), picture, toCopy(t("twofa.secret"), secret), toCopy(t("twofa.otpauthUri"), otpauth),
    form("totp-confirm", [inputField({
      id: "totp-confirm-code", name: "code", label: t("twofa.confirmCode"), inputmode: "numeric", pattern: "[0-9]*", maxlength: 6, required: true,
      autocomplete: "one-time-code",
    })], t("twofa.confirmButton")),
  ].filter(Boolean));
}

async function switchTo(path, code, message) {
  const answer = await api(path, { method: "POST", body: { code } });
  if (state.user) state.user = { ...state.user, totpEnabled: answer?.totpEnabled };
  await rerender();
  setMessage(message);
}

function askForNewCodes(button) {
  nextStep(button.closest("[data-backup-panel]"),
    el("p", { class: "form-note", text: t("twofa.generateWarn") }),
    form("totp-backups-generate", [password("totp-backups-password"), anyCode("totp-backups-code", t("twofa.generateCodeHelp"))], t("twofa.generate")));
}

async function makeCodes(sent, text) {
  const { codes = [] } = await api("/api/me/totp/backups/generate", {
    method: "POST", body: { currentPassword: text("currentPassword"), code: text("code").trim() },
  });
  setMessage();
  nextStep(sent.closest("[data-backup-panel]"),
    el("p", { class: "form-note", text: t("twofa.backupShownOnce") }),
    el("pre", { class: "backup-codes", text: codes.join("\n") }),
    el("div", { class: "backup-codes-actions" },
      el("button", { type: "button", class: "button button-quiet", icon: "check", text: t("common.done"), on: { click: rerender } })));
}

export const ACTIONS = { "backup-generate-ask": askForNewCodes };
export const FORMS = {
  "totp-setup": start,
  "totp-confirm": (_sent, text) => switchTo("/api/me/totp/confirm", text("code"), t("twofa.nowOn")),
  "totp-disable": (_sent, text) => switchTo("/api/me/totp/disable", text("code").trim(), t("twofa.nowOff")),
  "totp-backups-generate": makeCodes,
};
