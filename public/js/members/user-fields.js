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

// "About me" (module user-fields): questions the owner thought up, and what
// members answered. Private answers only ever come to the member.
import { api } from "../core/api.js";
import { el, panel } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { moduleOptedIn } from "../core/site.js";

const MINE = "/api/me/user-fields";
const MAX_CHARS = 200;
const on = () => moduleOptedIn("user-fields");

// ---- on a profile ---------------------------------------------------------------------

/** Keeps its place on the page and fills it once the answers are here. Null while the module is off. */
export function aboutMe(username) {
  if (!on()) return null;
  const slot = el("div", { class: "about-me-slot" });
  api(`/api/user-fields/u/${encodeURIComponent(username)}`).then(({ available, fields }) => {
    const answers = available === true ? fields.filter(({ label, value }) => label && value) : [];
    if (!answers.length) return slot.remove();
    return slot.replaceWith(el("section", { class: "about-me" }, el("h3", { icon: "user-round", text: t("userFields.profileTitle") }), el("dl", {},
      answers.map(({ label, kind, value }) => [el("dt", { text: label }), el("dd", { text: kind === "checkbox" ? t("userFields.yes") : value })]))));
  }).catch(() => slot.remove());
  return slot;
}

// ---- in the settings ---------------------------------------------------------------------

const INPUTS = Object.freeze({
  checkbox: (value) => el("input", { type: "checkbox", checked: value === "1" }),
  dropdown: (value, options) => el("select", { value }, el("option", { value: "", text: t("userFields.noAnswer") }),
    options.map((option) => el("option", { value: option, text: option }))),
  text: (value) => el("input", { type: "text", maxlength: MAX_CHARS, value }),
});

function question({ id, label, kind, options = [], showOnProfile, editable }, value) {
  const input = INPUTS[kind](value, options);
  input.disabled = editable === false && value !== "";
  const name = el("span", { text: label });
  const notes = [
    showOnProfile === false && t("userFields.private"),
    editable === false && t(value ? "userFields.locked" : "userFields.lockOnce"),
  ].filter(Boolean).join(" · ");
  return {
    id, input, answer: () => (kind === "checkbox" ? input.checked : input.value.trim()),
    row: el("label", { class: "about-me-field" }, kind === "checkbox" ? [input, name] : [name, input], notes && el("small", { class: "muted", text: notes })),
  };
}

function fill(box, { fields = [], values = {} }, said = "") {
  const questions = fields.filter(({ kind, label }) => Object.hasOwn(INPUTS, kind) && label).map((field) => question(field, String(values[field.id] ?? "")));
  const status = el("p", { class: "muted", role: "status", text: said });
  const save = el("button", { type: "button", class: "button button-primary", icon: "save", text: t("userFields.save") });
  save.addEventListener("click", async () => {
    save.disabled = true;
    status.textContent = "";
    const answers = Object.fromEntries(questions.filter(({ input }) => !input.disabled).map(({ id, answer }) => [id, answer()]));
    try {
      fill(box, await api(MINE, { method: "PUT", body: { values: answers } }), t("userFields.saved"));
    } catch (error) {
      status.textContent = error.message || t("userFields.failed");
      save.disabled = false;
    }
  });
  // The heading stays: the settings page knows the panel by it.
  box.replaceChildren(box.querySelector("h2"), el("p", { class: "muted", text: t("userFields.hint") }),
    el("div", { class: "about-me-fields" }, questions.map(({ row }) => row)), save, status);
  return questions.length > 0;
}

/** Null when the module is off, there are no questions, or they can't be read. */
export async function aboutMePanel() {
  if (!on()) return null;
  const box = panel({ icon: "user-round", text: t("userFields.title") });
  box.classList.add("about-me-panel");
  try {
    return fill(box, await api(MINE)) ? box : null;
  } catch {
    return null;
  }
}
