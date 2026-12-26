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

// "About me" fields (Discourse-parity D7, module user-fields;
// api/user-fields.ts): the profile's "about me" list and the member's own
// settings panel. Fields and answers are plain text painted with
// textContent. Private answers only ever come from /api/me/user-fields.
import { api, fieldOf } from "./api.js";
                                           
import { t } from "./i18n.js";
import { siteModuleOptedIn } from "./site-modules.js";

export const USER_FIELDS_MODULE = "user-fields";
export const ME_USER_FIELDS_PATH = "/api/me/user-fields";
export const PROFILE_FIELDS_PATH = "/api/user-fields/u/";
export const MAX_ANSWER_CHARS = 200;
export const userFieldsOn = (doc                       = globalThis.document)          => siteModuleOptedIn(USER_FIELDS_MODULE, doc);

                                                         
                                                                                                                                          
                                                                                
                                                                        

const KINDS                    = ["text", "dropdown", "checkbox"];
const text = (key        )         => String(t(key));

export function readFields(data         )                 {
  const list = fieldOf(data, "fields");
  if (!Array.isArray(list)) return [];
  return list.flatMap((row         ) => {
    const id = Number(fieldOf(row, "id"));
    const kind = String(fieldOf(row, "kind"));
    const label = String(fieldOf(row, "label") ?? "");
    if (!Number.isSafeInteger(id) || !KINDS.includes(kind) || !label) return [];
    const options = fieldOf(row, "options");
    return [{
      id, label, kind: kind             , options: Array.isArray(options) ? options.map(String) : [],
      showOnProfile: fieldOf(row, "showOnProfile") !== false, editable: fieldOf(row, "editable") !== false,
    }];
  });
}

export function readAnswers(data         )                  {
  if (fieldOf(data, "available") !== true) return [];
  const list = fieldOf(data, "fields");
  if (!Array.isArray(list)) return [];
  return list.flatMap((row         ) => {
    const kind = String(fieldOf(row, "kind"));
    const label = String(fieldOf(row, "label") ?? "");
    const value = String(fieldOf(row, "value") ?? "");
    return KINDS.includes(kind) && label && value ? [{ label, kind: kind             , value }] : [];
  });
}

// The text a profile shows for an answer: a ticked checkbox reads "yes".
export const answerText = (answer               )         => (answer.kind === "checkbox" ? text("userFields.yes") : answer.value);

function node                                       (doc          , tag   , value         , className         )                           {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

export function createAboutMe(doc          , answers                          )              {
  const section = node(doc, "section", undefined, "about-me");
  const list = node(doc, "dl");
  for (const answer of answers) list.append(node(doc, "dt", answer.label), node(doc, "dd", answerText(answer)));
  section.append(node(doc, "h3", text("userFields.profileTitle")), list);
  return section;
}

// Appends a slot now (so the page order holds), then fills or removes it.
export async function renderProfileFields(
  container         ,
  profile                                                 ,
  doc          ,
  { request = api, isCurrent = () => true }                                                   = {},
)                              {
  if (!userFieldsOn(doc) || !profile?.username) return null;
  const slot = node(doc, "div", undefined, "about-me-slot");
  container.append(slot);
  let answers                 ;
  try {
    answers = readAnswers(await request(PROFILE_FIELDS_PATH + encodeURIComponent(profile.username)));
  } catch {
    answers = [];
  }
  if (!isCurrent() || !answers.length) {
    slot.remove();
    return null;
  }
  const section = createAboutMe(doc, answers);
  slot.replaceWith(section);
  return section;
}

                                                                                                                      

function controlFor(doc          , field              , value        )          {
  const locked = !field.editable && Boolean(value);
  if (field.kind === "checkbox") {
    const box = node(doc, "input");
    box.type = "checkbox";
    box.checked = value === "1";
    box.disabled = locked;
    return { field, element: box, read: () => box.checked };
  }
  if (field.kind === "dropdown") {
    const select = node(doc, "select");
    const none = node(doc, "option", text("userFields.noAnswer"));
    none.value = "";
    select.append(none, ...field.options.map((choice) => {
      const option = node(doc, "option", choice);
      option.value = choice;
      return option;
    }));
    select.value = value;
    select.disabled = locked;
    return { field, element: select, read: () => select.value };
  }
  const input = node(doc, "input");
  Object.assign(input, { type: "text", maxLength: MAX_ANSWER_CHARS, value });
  input.disabled = locked;
  return { field, element: input, read: () => input.value.trim() };
}

function fieldRow(doc          , control         , value        )              {
  const row = node(doc, "label", undefined, "about-me-field");
  const notes           = [];
  if (!control.field.showOnProfile) notes.push(text("userFields.private"));
  if (!control.field.editable) notes.push(text(value ? "userFields.locked" : "userFields.lockOnce"));
  if (control.field.kind === "checkbox") row.append(control.element, node(doc, "span", control.field.label));
  else row.append(node(doc, "span", control.field.label), control.element);
  if (notes.length) row.append(node(doc, "small", notes.join(" · "), "muted"));
  return row;
}

// fillAboutMePanel(panel, doc, data, request) -> false when the owner hasn't
// made any fields (the caller drops the panel). Saving re-fills the same panel.
export function fillAboutMePanel(panel             , doc          , data         , request          = api, notice = "")          {
  const fields = readFields(data);
  if (!fields.length) return false;
  const stored = fieldOf(data, "values");
  const values = (stored && typeof stored === "object" ? stored : {})                           ;
  const body = node(doc, "div", undefined, "about-me-fields");
  const controls = fields.map((field) => {
    const value = String(values[String(field.id)] ?? "");
    const control = controlFor(doc, field, value);
    body.append(fieldRow(doc, control, value));
    return control;
  });
  const save = node(doc, "button", text("userFields.save"), "button");
  save.type = "button";
  const status = node(doc, "p", notice, "muted");
  status.setAttribute("role", "status");
  save.addEventListener("click", async () => {
    save.disabled = true;
    status.textContent = "";
    const answers                                   = {};
    for (const control of controls) if (!control.element.disabled) answers[String(control.field.id)] = control.read();
    try {
      const fresh = await request(ME_USER_FIELDS_PATH, { method: "PUT", body: { values: answers } });
      fillAboutMePanel(panel, doc, fresh, request, text("userFields.saved"));
    } catch (error) {
      status.textContent = String(fieldOf(error, "message") || text("userFields.failed"));
      save.disabled = false;
    }
  });
  panel.replaceChildren(node(doc, "h2", text("userFields.title")), node(doc, "p", text("userFields.hint"), "muted"), body, save, status);
  panel.hidden = false;
  return true;
}

export function createAboutMeShell(doc          )              {
  const panel = node(doc, "section", undefined, "panel about-me-panel");
  panel.append(node(doc, "h2", text("userFields.title")));
  panel.hidden = true;
  return panel;
}

// Settings hook: the panel (with its heading, so the settings tabs file it
// under "profile") goes in now; it fills in, or goes away, once loaded.
export async function renderAboutMeSettings(container         , doc           = globalThis.document, request          = api)                              {
  if (!userFieldsOn(doc)) return null;
  const panel = createAboutMeShell(doc);
  container.append(panel);
  let filled         ;
  try {
    filled = fillAboutMePanel(panel, doc, await request(ME_USER_FIELDS_PATH), request);
  } catch {
    filled = false;
  }
  if (!filled) panel.remove();
  return filled ? panel : null;
}
