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

// "About me" fields on the desk (Discourse-parity D7, module user-fields;
// api/user-fields.ts). The owner lists the fields members can fill in, adds
// one (text, dropdown or checkbox), flips "show on profile" and "can change
// later", and removes one (two clicks; that also clears every answer to it).
// Everything is painted with textContent.
import { api, fieldOf } from "../api.js";
import { t } from "../i18n.js";

export const USER_FIELDS_ADMIN_PATH = "/api/admin/user-fields";
export const USER_FIELD_KIND_LIST = ["text", "dropdown", "checkbox"]         ;
                                                                                                               
                                
                                                                                                                        
 

const text = (key        , params                          )         => String(t(key, params));
const defaultRequest                    = (path, init) => api(path, init);
const KIND_KEYS                                   = {
  text: "userFields.desk.kindText",
  dropdown: "userFields.desk.kindDropdown",
  checkbox: "userFields.desk.kindCheckbox",
};
export const kindLabel = (kind        )         => text(KIND_KEYS[kind] ?? KIND_KEYS.text ?? "");

export function readDeskFields(data         )                  {
  const list = fieldOf(data, "fields");
  if (!Array.isArray(list)) return [];
  return list.flatMap((row         ) => {
    const id = Number(fieldOf(row, "id"));
    const label = String(fieldOf(row, "label") ?? "");
    const kind = String(fieldOf(row, "kind") ?? "");
    if (!Number.isInteger(id) || id <= 0 || !label || !(USER_FIELD_KIND_LIST                     ).includes(kind)) return [];
    const options = fieldOf(row, "options");
    return [{
      id, label, kind,
      options: Array.isArray(options) ? options.map(String) : [],
      showOnProfile: fieldOf(row, "showOnProfile") === true,
      editable: fieldOf(row, "editable") === true,
      filled: Number(fieldOf(row, "filled")) || 0,
    }];
  });
}

// splitOptions("a\n b \n\na") -> ["a", "b", "a"]: one option per line, blanks
// dropped. The server checks the count and duplicates.
export const splitOptions = (raw        )           => raw.split("\n").map((line) => line.trim()).filter(Boolean);

function node                                       (doc          , tag   , value         , className         )                           {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

function field(doc          , label        , control         )                   {
  const wrap = node(doc, "label", undefined, "user-fields-field");
  wrap.append(node(doc, "span", label), control);
  return wrap;
}

function checkbox(doc          , label        , checked         )                                       {
  const input = node(doc, "input");
  input.type = "checkbox";
  input.checked = checked;
  const wrap = node(doc, "label", undefined, "user-fields-check");
  wrap.append(input, node(doc, "span", label));
  return [wrap, input];
}

const errorText = (error         )         => String(fieldOf(error, "message") || text("userFields.failed"));

export function createUserFieldsPanel(data         , doc          , request                    = defaultRequest)              {
  const panel = node(doc, "div", undefined, "user-fields-panel");
  let fields = readDeskFields(data);
  let max = Number(fieldOf(data, "max")) || 0;
  const label = node(doc, "input");
  Object.assign(label, { type: "text", maxLength: 50, name: "label" });
  const kind = node(doc, "select", undefined, "user-fields-kind");
  for (const value of USER_FIELD_KIND_LIST) {
    const option = node(doc, "option", kindLabel(value));
    option.value = value;
    kind.append(option);
  }
  const options = node(doc, "textarea");
  Object.assign(options, { rows: 4, name: "options" });
  const optionsField = field(doc, text("userFields.desk.options"), options);
  const [showWrap, show] = checkbox(doc, text("userFields.desk.showOnProfile"), true);
  const [editWrap, edit] = checkbox(doc, text("userFields.desk.editable"), true);
  const add = node(doc, "button", text("userFields.desk.add"), "button");
  add.type = "button";
  const status = node(doc, "p", "", "user-fields-status");
  status.setAttribute("role", "status");
  const list = node(doc, "ul", undefined, "user-fields-list");
  const form = node(doc, "div", undefined, "user-fields-form");
  form.append(field(doc, text("userFields.desk.label"), label), field(doc, text("userFields.desk.kind"), kind), optionsField, showWrap, editWrap, add);
  panel.append(node(doc, "p", text("userFields.desk.note"), "muted"), form, status, list);

  const syncOptions = ()       => { optionsField.hidden = kind.value !== "dropdown"; };
  kind.addEventListener("change", syncOptions);
  syncOptions();

  async function reload()                {
    const fresh = await request(USER_FIELDS_ADMIN_PATH);
    fields = readDeskFields(fresh);
    max = Number(fieldOf(fresh, "max")) || max;
    render();
  }

  async function act(button                       , run                        )                {
    button.disabled = true;
    status.textContent = "";
    try {
      await run();
      await reload();
    } catch (error) {
      status.textContent = errorText(error);
      button.disabled = false;
    }
  }

  function row(entry               )                {
    const item = node(doc, "li", undefined, "user-fields-row");
    const head = node(doc, "div", undefined, "user-fields-head");
    head.append(node(doc, "strong", entry.label), node(doc, "span", kindLabel(entry.kind), "chip"),
      node(doc, "span", text("userFields.desk.filled", { count: entry.filled }), "muted"));
    item.append(head);
    if (entry.options.length) item.append(node(doc, "p", entry.options.join(" · "), "muted user-fields-options"));
    const tools = node(doc, "div", undefined, "user-fields-tools");
    const toggle = (key        , value         , patch                                            )       => {
      const [wrap, input] = checkbox(doc, text(key), value);
      input.addEventListener("change", () => {
        void act(input, () => request(USER_FIELDS_ADMIN_PATH + "/" + entry.id, { method: "PATCH", body: patch(input.checked) }));
      });
      tools.append(wrap);
    };
    toggle("userFields.desk.showOnProfile", entry.showOnProfile, (next) => ({ showOnProfile: next }));
    toggle("userFields.desk.editable", entry.editable, (next) => ({ editable: next }));
    const remove = node(doc, "button", text("userFields.desk.remove"), "button-link");
    remove.type = "button";
    let armed = false;
    remove.addEventListener("click", () => {
      if (!armed) {
        armed = true;
        remove.textContent = text("userFields.desk.removeConfirm");
        return;
      }
      void act(remove, () => request(USER_FIELDS_ADMIN_PATH + "/" + entry.id, { method: "DELETE" }));
    });
    tools.append(remove);
    item.append(tools);
    return item;
  }

  function render()       {
    add.disabled = max > 0 && fields.length >= max;
    if (!fields.length) {
      list.replaceChildren(node(doc, "li", text("userFields.desk.none"), "muted"));
      return;
    }
    list.replaceChildren(...fields.map(row));
  }

  add.addEventListener("click", async () => {
    add.disabled = true;
    status.textContent = "";
    try {
      const body = {
        label: label.value.trim(), kind: kind.value, showOnProfile: show.checked, editable: edit.checked,
        options: kind.value === "dropdown" ? splitOptions(options.value) : [],
      };
      await request(USER_FIELDS_ADMIN_PATH, { method: "POST", body });
      label.value = "";
      options.value = "";
      status.textContent = text("userFields.saved");
      await reload();
    } catch (error) {
      status.textContent = errorText(error);
      add.disabled = false;
    }
  });

  render();
  return panel;
}
