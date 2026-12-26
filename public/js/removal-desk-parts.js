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

// Shared pieces of the removal request desk (removal-desk.ts): the JSON it
// reads (api/removal-desk.ts, api/removal-people.ts), the countdown, and the
// buttons. Everything is textContent, never HTML.
import { fieldOf } from "./api.js";
import { currentLocale, t } from "./i18n.js";
import { svgkitIcon } from "./icons.js";
import { node } from "./safety-notices.js";

                                                                                                     
                                                                                                   
                                                                                                           
                              
                                                                                                       
                                                                                                     
                                                                                                  
                                                                                                     
                                                                    
 
                                                                                                                  
                            
                      
                             
                                                            
                                          
                                                                         
                                                                
 
                       
                         
                            
                          
                                       
                                       
 

const HOUR_MS = 3_600_000;
const MINUTE_MS = 60_000;
const SOON_HOURS = 24;
const URGENT_HOURS = 6;
export const FOCUS_KEY = "data-focus-key";

export const when = (iso                           )         => (iso ? new Date(iso).toLocaleString(currentLocale()) : "");
export const errorText = (error         )         => String(fieldOf(error, "message") || t("permalinks.failed"));

// ---- the countdown ---------------------------------------------------------

                                                             
                                                                                                           

// Whole minutes, rounded against us: 59 seconds left is 0 minutes left.
export function clockView(dueAt               , now        )            {
  const left = dueAt ? Date.parse(dueAt) - now : 0;
  const total = Math.floor(Math.abs(left) / MINUTE_MS);
  const stage = left <= 0 ? "late" : left < URGENT_HOURS * HOUR_MS ? "urgent" : left < SOON_HOURS * HOUR_MS ? "soon" : "calm";
  return { stage, hours: Math.floor(total / 60), minutes: total % 60 };
}

const clockText = ({ stage, hours, minutes }           )         => {
  if (stage === "late") return t("takeItDown.clockLate", { hours, minutes });
  if (stage === "urgent") return t("takeItDown.clockUrgent", { hours, minutes });
  if (stage === "soon") return t("takeItDown.clockSoon", { hours, minutes });
  return t("takeItDown.clockCalm", { hours, minutes });
};
const CLOCK_ICONS                                       = Object.freeze({
  calm: "clock", soon: "hourglass", urgent: "triangle-alert", late: "octagon-alert",
});

export function paintClock(doc          , clock             , now        )       {
  const view = clockView(clock.dataset.due ?? null, now);
  const words = clockText(view);
  if (clock.dataset.stage === view.stage && clock.dataset.words === words) return;
  clock.dataset.stage = view.stage;
  clock.dataset.words = words;
  clock.replaceChildren(svgkitIcon(doc, CLOCK_ICONS[view.stage]), node(doc, "span", words));
}

export function createClock(desk      , dueAt               )              {
  const clock = node(desk.doc, "p", undefined, "removal-clock");
  clock.dataset.due = dueAt ?? "";
  paintClock(desk.doc, clock, desk.tools.now());
  return clock;
}

// ---- buttons ---------------------------------------------------------------

                                                                       

// Runs `work` once at a time; a refusal is said in the status line.
export function actionButton(desk      , label        , focusKey        , style             , work                     )                    {
  const button = node(desk.doc, "button", label, "button button-" + style);
  button.type = "button";
  button.setAttribute(FOCUS_KEY, focusKey);
  button.addEventListener("click", () => runOnce(desk, button, work));
  return button;
}

// aria-disabled instead of disabled: a disabled button drops the focus.
async function runOnce(desk      , button                   , work                     )                {
  if (button.getAttribute("aria-disabled") === "true") return;
  button.setAttribute("aria-disabled", "true");
  desk.say("");
  try {
    await work();
  } catch (error) {
    desk.say(errorText(error));
  } finally {
    button.removeAttribute("aria-disabled");
  }
}

// A button that asks once more before it acts (removal deletes uploads).
export function confirmButton(desk      , label        , focusKey        , style             , onConfirm                     )                    {
  const button = actionButton(desk, label, focusKey, style, async () => {
    if (button.dataset.armed !== "1") {
      button.dataset.armed = "1";
      button.textContent = t("takeItDown.confirm");
      return;
    }
    try {
      await onConfirm();
    } finally {
      button.dataset.armed = "";
      button.textContent = label;
    }
  });
  return button;
}

export function textField(desk      , label        , focusKey        , attributes                                   = {})                                                       {
  const field = node(desk.doc, "label", undefined, "removal-field");
  const input = desk.doc.createElement("input");
  input.type = "text";
  input.setAttribute(FOCUS_KEY, focusKey);
  for (const [name, value] of Object.entries(attributes)) input.setAttribute(name, value);
  field.append(node(desk.doc, "span", label), input);
  return { field, input };
}

                                                                                          

// A checkbox or radio with its words, big enough for a thumb.
export function tick(desk      , type                      , label        , focusKey        , checked         )       {
  const row = node(desk.doc, "label", undefined, "removal-tick");
  const input = desk.doc.createElement("input");
  input.type = type;
  input.checked = checked;
  input.setAttribute(FOCUS_KEY, focusKey);
  row.append(input, node(desk.doc, "span", label));
  return { row, input };
}
