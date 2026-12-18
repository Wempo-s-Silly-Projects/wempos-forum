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

// Hide my profile (Discourse-parity D8): the account settings switch. It only
// shows while staff allow hiding (allow_users_to_hide_profile). The checkbox
// stays disabled until the server says what's stored, and the server's
// answer, never the click, sets it after a change.
import { api,                 } from "./api.js";
import { t } from "./i18n.js";
import { siteSetting } from "./site-settings.js";

export const HIDE_PROFILE_PATH = "/api/me/hide-profile";

/** What GET/PUT /api/me/hide-profile answer. */
                            
                   
                    
 

/** The panel's live controls. */
                                   
                     
                        
                      
 

                                                                                                   

export function createHideProfilePanel(doc          )                   {
  const panel = doc.createElement("section");
  panel.className = "panel hide-profile-panel";
  const heading = doc.createElement("h2");
  heading.textContent = t("hideProfile.title");
  const note = doc.createElement("p");
  note.className = "muted";
  note.textContent = t("hideProfile.note");
  const label = doc.createElement("label");
  const box = doc.createElement("input");
  box.type = "checkbox";
  box.disabled = true;
  const text = doc.createElement("span");
  text.textContent = t("hideProfile.toggle");
  label.append(box, text);
  const status = doc.createElement("p");
  status.className = "muted";
  status.setAttribute("role", "status");
  panel.append(heading, note, label, status);
  return { panel, box, status };
}

// Wires the panel to the server. `request` is the api() wrapper (swappable
// in tests). Resolves once the stored choice is painted.
export async function wireHideProfile(
  { box, status }                                          ,
  request                     = api,
)                {
  const paint = (data                                     )       => {
    box.checked = data?.hidden === true;
    box.disabled = data?.allowed !== true && data?.hidden !== true;
  };
  box.addEventListener("change", async () => {
    const wanted = box.checked;
    box.disabled = true;
    status.textContent = "";
    try {
      paint(await request(HIDE_PROFILE_PATH, { method: "PUT", body: { hidden: wanted } }));
    } catch {
      box.checked = !wanted;
      box.disabled = false;
      status.textContent = t("hideProfile.saveError");
    }
  });
  try {
    paint(await request(HIDE_PROFILE_PATH));
  } catch {
    status.textContent = t("hideProfile.saveError");
  }
}

export function renderHideProfileSettings(account            , doc           = document)                          {
  if (!siteSetting("allow_users_to_hide_profile", doc)) return null;
  const parts = createHideProfilePanel(doc);
  account.append(parts.panel);
  void wireHideProfile(parts);
  return parts;
}
