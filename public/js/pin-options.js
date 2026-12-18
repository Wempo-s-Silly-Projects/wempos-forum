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

// Pin options (Discourse-parity A4, opt-in module "pin-options"): staff
// pin with an end date and a scope; members can unpin a post for
// themselves. The server side and its advisories: api/core/pin-options.ts.
import { t } from "./i18n.js";
import { siteModuleOptedIn } from "./site-modules.js";

export const PIN_OPTIONS_MODULE = "pin-options";
export const pinOptionsOn = (doc = globalThis.document) => siteModuleOptedIn(PIN_OPTIONS_MODULE, doc);

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// "YYYY-MM-DD" → the epoch second the next local day starts (the pin lasts
// through the whole chosen day); "" → null (no end); anything else →
// undefined.
export function pinUntilSeconds(text         )                            {
  const value = String(text ?? "").trim();
  if (!value) return null;
  const match = DATE.exec(value);
  if (!match) return undefined;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return undefined;
  return Math.floor(new Date(year, month - 1, day + 1).getTime() / 1000);
}

// The staff questions: an end date, then home feed or board only. null
// when the end-date prompt is cancelled; { error } for a date that won't
// parse.
export function askPinOptions(win = globalThis.window) {
  const text = win.prompt(t("pinOptions.untilPrompt"), "");
  if (text === null) return null;
  const until = pinUntilSeconds(text);
  if (until === undefined) return { error: t("pinOptions.badDate") };
  return { until, global: win.confirm(t("pinOptions.homeConfirm")) };
}

// "Unpin for me" on a pinned root card, for signed-in members.
/** The bits of a post the pin-clear button reads. */
                               
                       
                            
                              
 

export function createPinClearButton(doc          , post              , currentUser         )                           {
  if (!currentUser || post.parent || !post.pinnedAt || !pinOptionsOn(doc)) return null;
  const button = doc.createElement("button");
  button.className = "button button-quiet";
  button.type = "button";
  button.textContent = t("pinOptions.clear");
  button.dataset.action = "pin-clear";
  button.dataset.postId = String(post.id);
  return button;
}
