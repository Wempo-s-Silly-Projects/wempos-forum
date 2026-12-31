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

// Labelled form fields. The router finds a form by its data-form name and
// hands the submit to whoever listed that name (core/pages.js).
import { el, isPickingWord } from "./dom.js";
import { t } from "./i18n.js";

// The counter gets loud (and speaks up for screen readers) in the last tenth.
const NEARLY_FULL = 0.1;

const note = (id, text) => el("small", { id: `${id}-description`, class: "form-note", text });

const field = (input, { id, label, description }, ...extras) => {
  if (description) input.setAttribute("aria-describedby", `${id}-description`);
  return el("div", { class: "form-field" }, el("label", { for: id, text: label }), input, ...extras, description && note(id, description));
};

/** { id, label, name, type, required, autocomplete, minlength, maxlength, accept, inputmode, pattern, value, description } */
export function inputField({ id, name = id, label, description, type = "text", ...rest }) {
  return field(el("input", { id, name, type, ...rest }), { id, label, description });
}

/** options: [{ value, label }]; value picks one. */
export function selectField({ id, name = id, label, description, options, value, required }) {
  const select = el("select", { id, name, required }, options.map((option) => el("option", { value: option.value, text: option.label })));
  if (value !== undefined) select.value = value;
  return field(select, { id, label, description });
}

export function checkboxField({ id, name = id, label, checked = false, description }) {
  const box = el("input", { id, name, type: "checkbox", checked, "aria-describedby": description ? `${id}-description` : null });
  return el("div", { class: "form-field form-field-checkbox" }, el("label", { for: id }, box, " " + label), description && note(id, description));
}

const grouped = (number) => String(number).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
export const charactersLeft = (limit, text) => Math.max(0, limit - text.length);
export const charactersLeftText = (limit, text) => t("limits.charsLeft", { remaining: grouped(charactersLeft(limit, text)) });
export function fullness(limit, text) {
  const left = charactersLeft(limit, text);
  if (left === 0) return "full";
  return left <= Math.ceil(limit * NEARLY_FULL) ? "near" : "ok";
}

function counter(area, limit) {
  const shown = el("div", { data: { charCounter: area.id } });
  const spoken = el("span", { class: "visually-hidden", role: "status", data: { charAnnouncer: area.id } });
  let last = fullness(limit, area.value);
  const paint = () => {
    shown.textContent = charactersLeftText(limit, area.value);
    shown.className = last === "ok" ? "char-counter" : "char-counter char-counter-near";
  };
  paint();
  area.addEventListener("input", () => {
    const now = fullness(limit, area.value);
    if (now !== last) spoken.textContent = now === "ok" ? "" : charactersLeftText(limit, area.value);
    last = now;
    paint();
  });
  return [shown, spoken];
}

// What to type and what it does.
const FORMATS = Object.freeze([
  ["**…**", "bold"], ["*…*", "italic"], ["~~…~~", "strike"], ["`…`", "code"], ["||…||", "spoiler"], ["[…](https://…)", "link"],
  ["@…", "mention"], ["- …", "list"], ["> …", "quote"], ["# …", "heading"], ["```", "codeBlock"],
]);

const formatHelp = () => el("details", { class: "format-help" },
  el("summary", { text: t("format.summary") }),
  el("dl", { class: "format-help-list" }, FORMATS.map(([typed, name]) => [
    el("dt", {}, el("code", { text: typed })), el("dd", { text: t(`format.${name}`) }),
  ])),
  el("p", { class: "form-note format-help-note", text: t("format.note") }));

/** Ctrl+Enter or Cmd+Enter sends the form, with the browser's own checks. */
export function sendWithShortcut(area) {
  area.setAttribute("aria-keyshortcuts", "Control+Enter Meta+Enter");
  area.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.shiftKey || event.altKey || isPickingWord(event)) return;
    if (!area.form) return;
    event.preventDefault();
    if (area.form.dataset.submitting !== "true") area.form.requestSubmit();
  });
  return el("small", { class: "form-note composer-shortcut", text: t("composer.sendShortcut") });
}

/** counter, shortcut (Ctrl+Enter sends) and help (how to format) are off unless asked for. */
export function textareaField({ id, name = id, label, rows = 3, maxlength, required, description, value, ...extras }) {
  const area = el("textarea", { id, name, rows, maxlength, required, value });
  return field(area, { id, label, description },
    extras.counter && maxlength ? counter(area, maxlength) : null,
    extras.shortcut ? sendWithShortcut(area) : null,
    extras.help ? formatHelp() : null);
}

export const submitButton = (label, picture = "check") => el("button", { type: "submit", class: "button button-primary", icon: picture, text: label });

// The icon on a form's button, where a tick doesn't fit.
const SUBMIT_ICONS = Object.freeze({
  "post-create": "send", reply: "reply", signin: "log-in", signup: "user-plus", "password-forgot": "send",
  "recovery-email-remove": "trash", "ownership-offer": "crown", "owner-recovery": "key-round", "accounts-v2-upgrade": "sparkles",
  "ban-appeal": "send", "case-appeal": "send", "totp-setup": "shield-check", "totp-disable": "shield-off", "totp-backups-generate": "refresh-cw",
  "passkey-add": "fingerprint", "app-signin-desk": "shield-check", avatar: "cloud-upload", "profile-editor": "save", "branding-save": "save", "saturday-fools-save": "save",
  "filter-save": "save", "filter-bulk-add": "plus", "admin-member-search": "magnifier", "admin-ban": "ban", "admin-unban": "undo-2",
});

/** A form the router will hand to the handler listed under `name`. */
export const form = (name, fields, submitLabel) => el("form", { data: { form: name } }, ...fields, submitLabel && submitButton(submitLabel, SUBMIT_ICONS[name]));
