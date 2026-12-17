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

import { charsLeftLabel, counterBand } from "./composer-limits.js";
import { t } from "./i18n.js";

                        
             
                
                
                     
                                   
 

                                                    
                
                                      
                                 
                                 
                              
                             
                                 
                               
 

                                                     
                                                                             
 

                                                       
                
                                 
                    
                             
                           
                       
 

                                                       
                    
 

export function createForm(document          , name        , fields                , submitLabel        )                  {
  const form = document.createElement("form");
  form.dataset.form = name;
  for (const field of fields) form.append(field);
  const submit = document.createElement("button");
  submit.type = "submit";
  submit.className = "button button-primary";
  submit.textContent = submitLabel;
  form.append(submit);
  return form;
}

export const createInput = (document          , {
  id, name = id, label, type = "text", autoComplete, required = false,
  minLength, maxLength, accept, description, value, inputMode, pattern,
}              )                 => {
  const wrapper = document.createElement("div");
  wrapper.className = "form-field";
  const inputLabel = document.createElement("label");
  inputLabel.htmlFor = id;
  inputLabel.textContent = label;
  const input = document.createElement("input");
  input.id = id;
  input.name = name;
  input.type = type;
  input.required = required;
  if (autoComplete) input.autocomplete = autoComplete;
  if (minLength !== undefined) input.minLength = minLength;
  if (maxLength !== undefined) input.maxLength = maxLength;
  if (accept) input.accept = accept;
  if (inputMode) input.inputMode = inputMode;
  if (pattern) input.pattern = pattern;
  // Optional prefill (the ban-appeal username). A property assignment only —
  // prefilled values can never parse as markup.
  if (value !== undefined) input.value = value;
  wrapper.append(inputLabel, input);
  if (description) {
    const help = document.createElement("small");
    help.id = `${id}-description`;
    help.className = "form-note";
    help.textContent = description;
    input.setAttribute("aria-describedby", help.id);
    wrapper.append(help);
  }
  return wrapper;
}

// A labeled fixed-choice <select> — same wrapper/label/help shape as
// createInput so forms read uniformly (the ban dialog's duration picker).
export const createSelect = (document          , { id, name = id, label, options, required = false, description }               )                 => {
  const wrapper = document.createElement("div");
  wrapper.className = "form-field";
  const inputLabel = document.createElement("label");
  inputLabel.htmlFor = id;
  inputLabel.textContent = label;
  const select = document.createElement("select");
  select.id = id;
  select.name = name;
  select.required = required;
  for (const { value, label: optionLabel } of options) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = optionLabel;
    select.append(option);
  }
  wrapper.append(inputLabel, select);
  if (description) {
    const help = document.createElement("small");
    help.id = `${id}-description`;
    help.className = "form-note";
    help.textContent = description;
    select.setAttribute("aria-describedby", help.id);
    wrapper.append(help);
  }
  return wrapper;
}

// Wave 30: the visible count updates per keystroke but is NOT a live region;
// a visually hidden role=status announcer speaks only when the band changes
// into "near" (last 10%) or "full", and goes quiet again below it.
function createCharCounter(
  document          ,
  id        ,
  textarea                     ,
  maxLength        ,
  value                    ,
)                                    {
  const counterElement = document.createElement("div");
  counterElement.dataset.charCounter = id;
  const announcer = document.createElement("span");
  announcer.className = "visually-hidden";
  announcer.dataset.charAnnouncer = id;
  announcer.setAttribute("role", "status");
  let band = counterBand(maxLength, value ?? "");
  const paint = (text        ) => {
    counterElement.textContent = charsLeftLabel(maxLength, text);
    counterElement.className = band === "ok" ? "char-counter" : "char-counter char-counter-near";
  };
  paint(value ?? "");
  textarea.addEventListener("input", () => {
    const next = counterBand(maxLength, textarea.value);
    if (next !== band) announcer.textContent = next === "ok" ? "" : charsLeftLabel(maxLength, textarea.value);
    band = next;
    paint(textarea.value);
  });
  return [counterElement, announcer];
}

export function createTextarea(document          , {
  id, name = id, label, rows = 3, maxLength, required = false, description, counter = false, value,
  submitShortcut = false, formatHelp = false,
}                 )                 {
  const wrapper = document.createElement("div");
  wrapper.className = "form-field";
  const textareaLabel = document.createElement("label");
  textareaLabel.htmlFor = id;
  textareaLabel.textContent = label;
  const textarea = document.createElement("textarea");
  textarea.id = id;
  textarea.name = name;
  textarea.rows = rows;
  textarea.required = required;
  if (maxLength !== undefined) textarea.maxLength = maxLength;
  // Optional prefill (the edit composer seeds the current body). A property
  // .value assignment only — prefilled values can never parse as markup.
  if (value !== undefined) textarea.value = value;
  wrapper.append(textareaLabel, textarea);
  // Live character counter (composer textareas only, opt-in via `counter`):
  // always visible and muted via the .char-counter CSS class; the label text
  // comes from the DOM-free composer-limits.js so tests own the math. The
  // initial label reflects any prefill so the count is honest from first paint.
  if (counter && maxLength !== undefined) wrapper.append(...createCharCounter(document, id, textarea, maxLength, value));
  // Ctrl/Cmd+Enter posts (wave 19): forum composers opt in.
  if (submitShortcut) wrapper.append(attachSubmitShortcut(document, textarea));
  // Formatting help (wave 23): the forum composers opt in.
  if (formatHelp) wrapper.append(createFormatHelp(document));
  if (description) {
    const help = document.createElement("small");
    help.id = `${id}-description`;
    help.className = "form-note";
    help.textContent = description;
    textarea.setAttribute("aria-describedby", help.id);
    wrapper.append(help);
  }
  return wrapper;
}

// A labeled checkbox — the label WRAPS the input so the whole row is the
// click target (a11y for free), with an optional help line like createInput.
export const createCheckbox = (document          , { id, name = id, label, checked = false, description }                 )                 => {
  const wrapper = document.createElement("div");
  wrapper.className = "form-field form-field-checkbox";
  const labelElement = document.createElement("label");
  labelElement.htmlFor = id;
  const input = document.createElement("input");
  input.id = id;
  input.name = name;
  input.type = "checkbox";
  input.checked = checked;
  labelElement.append(input, document.createTextNode(" " + label));
  wrapper.append(labelElement);
  if (description) {
    const help = document.createElement("small");
    help.id = `${id}-description`;
    help.className = "form-note";
    help.textContent = description;
    input.setAttribute("aria-describedby", help.id);
    wrapper.append(help);
  }
  return wrapper;
}

                                                               
                                                                                              
                            
                                                                                                                                       
export function addText(document          , parent            , tagName        , text               , className = "")              {
  const element = document.createElement(tagName);
  if (className) element.className = className;
  element.textContent = text;
  parent.append(element);
  return element;
}

// Ctrl+Enter / Cmd+Enter posts (wave 2026-11-21-19). The forum composers opt
// in through createTextarea({ submitShortcut: true }); plain Enter keeps
// making a newline. The shortcut goes through form.requestSubmit(), so the
// browser's own required/maxlength checks and the app's single submit handler
// (with its in-flight guard) run exactly as they do for the button. No
// network of its own, nothing stored.

// ARIA key tokens (spec syntax, never translated).
export const SUBMIT_SHORTCUT_KEYS = "Control+Enter Meta+Enter"; // i18n-ignore

// IME users confirm a candidate with Enter, so a composing keystroke is never
// a send; Shift/Alt combos are left to the platform.
export function isSubmitShortcut(event                                           )          {
  if (!event || event.key !== "Enter" || event.isComposing) return false;
  if (event.shiftKey || event.altKey) return false;
  return Boolean(event.ctrlKey || event.metaKey);
}

// Wires the shortcut onto one textarea and returns the muted hint line for
// the caller to place under it.
export function attachSubmitShortcut(document          , textarea                     )              {
  textarea.setAttribute("aria-keyshortcuts", SUBMIT_SHORTCUT_KEYS);
  textarea.addEventListener("keydown", (event) => {
    if (!isSubmitShortcut(event)) return;
    const form = textarea.form ?? textarea.closest?.("form");
    if (!form || typeof form.requestSubmit !== "function") return;
    event.preventDefault();
    if (form.dataset.submitting === "true") return;
    form.requestSubmit();
  });
  const hint = document.createElement("small");
  hint.className = "form-note composer-shortcut";
  hint.textContent = t("composer.sendShortcut");
  return hint;
}

// Formatting help (wave 2026-11-21-23 F2): a native <details> disclosure under
// the forum composers listing exactly the markup the post renderer supports
// (markdown.js). The syntax column is language-neutral marker shapes; only
// the labels are translated. Static: no network, nothing stored, and it
// starts closed so the composer stays compact. createElement/textContent only.

// [syntax shown, label key] in the order a member is likeliest to need them.
export const FORMAT_ROWS                                                        = [
  ["**…**", "format.bold"],
  ["*…*", "format.italic"],
  ["~~…~~", "format.strike"],
  ["`…`", "format.code"],
  ["||…||", "format.spoiler"],
  ["[…](https://…)", "format.link"],
  ["@…", "format.mention"],
  ["- …", "format.list"],
  ["> …", "format.quote"],
  ["# …", "format.heading"],
  ["```", "format.codeBlock"],
];

export function createFormatHelp(document          )                     {
  const details = document.createElement("details");
  details.className = "format-help";
  const summary = document.createElement("summary");
  summary.textContent = t("format.summary");
  const list = document.createElement("dl");
  list.className = "format-help-list";
  for (const [syntax, key] of FORMAT_ROWS) {
    const term = document.createElement("dt");
    const code = document.createElement("code");
    code.textContent = syntax;
    term.append(code);
    const meaning = document.createElement("dd");
    meaning.textContent = t(key);
    list.append(term, meaning);
  }
  const note = document.createElement("p");
  note.className = "form-note format-help-note";
  note.textContent = t("format.note");
  details.append(summary, list, note);
  return details;
}
