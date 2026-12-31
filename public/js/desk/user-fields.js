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

// The owner's "about me" fields: what members can fill in on their profile.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { button, labelled, list, listEditor, muted, picker, tick } from "./parts.js";

const PATH = "/api/admin/user-fields";
const KINDS = Object.freeze({ text: "kindText", dropdown: "kindDropdown", checkbox: "kindCheckbox" });
const text = (name, vars) => t(`userFields.desk.${name}`, vars);

/** One choice per line. The server counts them and finds doubles. */
export const choicesIn = (lines) => lines.split("\n").map((line) => line.trim()).filter(Boolean);

function fieldRow(field, change) {
  const patch = (name, words) => {
    const { box, label } = tick("user-fields-check", words, {
      checked: field[name] === true,
      on: { change: (event) => change(() => api(`${PATH}/${field.id}`, { method: "PATCH", body: { [name]: box.checked } }))(event) },
    });
    return label;
  };
  // Removing a field clears everybody's answer to it, so it takes two clicks.
  const really = change(() => api(`${PATH}/${field.id}`, { method: "DELETE" }));
  let asked = false;
  const remove = button(text("remove"), "trash", (event) => {
    if (asked) return really(event);
    asked = true;
    remove.textContent = text("removeConfirm");
  }, "button-link");
  return el("li", { class: "user-fields-row" },
    el("div", { class: "user-fields-head" }, el("strong", { text: field.label }), el("span", { class: "chip", text: text(KINDS[field.kind]) }),
      el("span", { class: "muted", text: text("filled", { count: Number(field.filled) || 0 }) })),
    list(field.options).length > 0 && el("p", { class: "muted user-fields-options", text: field.options.join(" · ") }),
    el("div", { class: "user-fields-tools" }, patch("showOnProfile", text("showOnProfile")), patch("editable", text("editable")), remove));
}

function userFieldsPage(first) {
  const name = el("input", { type: "text", maxlength: 50, name: "label" });
  const kind = picker(Object.keys(KINDS).map((id) => [id, text(KINDS[id])]), { class: "user-fields-kind" });
  const options = el("textarea", { rows: 4, name: "options" });
  const optionsField = labelled("user-fields-field", text("options"), options);
  const shown = tick("user-fields-check", text("showOnProfile"), { checked: true });
  const editable = tick("user-fields-check", text("editable"), { checked: true });
  const follow = () => { optionsField.hidden = kind.value !== "dropdown"; };
  kind.addEventListener("change", follow);
  follow();
  let full = false;
  const editor = listEditor({
    name: { panel: "user-fields-panel", form: "user-fields-form", status: "user-fields-status", list: "user-fields-list" },
    intro: [muted(text("note"))],
    fields: [labelled("user-fields-field", text("label"), name), labelled("user-fields-field", text("kind"), kind), optionsField, shown.label, editable.label],
    addLabel: text("add"),
    add: async () => {
      await api(PATH, { method: "POST", body: {
        label: name.value.trim(), kind: kind.value, showOnProfile: shown.box.checked, editable: editable.box.checked,
        options: kind.value === "dropdown" ? choicesIn(options.value) : [],
      } });
      name.value = options.value = "";
      return t("userFields.saved");
    },
    load: () => api(PATH),
    rows: ({ fields, max }, { change }) => {
      full = max > 0 && list(fields).length >= max;
      return list(fields).filter((field) => Object.hasOwn(KINDS, field.kind)).map((field) => fieldRow(field, change));
    },
    canAdd: () => !full,
    none: text("none"),
    failed: "userFields.failed",
    first,
  });
  return editor.node;
}

export const userFields = { load: (ask) => ask(PATH), build: userFieldsPage };
