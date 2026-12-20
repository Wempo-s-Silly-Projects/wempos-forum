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

// Auto-translate off switch (2026-12-20, owner OK): one choice, "should the
// forum send foreign posts to the AI translator for me?". It works without
// signing in: the choice lives in this browser's localStorage (a blocked
// store falls back to this page view). A signed-in member's choice is also
// saved on the account (GET/PUT /api/me/auto-translate) and rides
// /api/session as user.autoTranslate, so a new device picks it up. Only the
// AI translation is affected; nothing else reads this. Default: on.
import { api,                 } from "./api.js";
import { t } from "./i18n.js";

export const AUTO_TRANSLATE_STORAGE_KEY = "wempo-auto-translate";
export const AUTO_TRANSLATE_PATH = "/api/me/auto-translate";
export const AUTO_TRANSLATE_EVENT = "wempo:auto-translate";

                                                        
                                                                            

let pageChoice                 = null;
let signedIn = false;

const browserStorage = ()                     => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

/** Is auto-translate on for this reader? (Default on.) */
export function autoTranslateOn(storage                     = browserStorage())          {
  try {
    const stored = storage?.getItem(AUTO_TRANSLATE_STORAGE_KEY);
    if (stored === "off") return false;
    if (stored === "on") return true;
  } catch {
    // Blocked storage: fall back to this page view's choice.
  }
  return pageChoice ?? true;
}

function remember(on         , storage                    )       {
  pageChoice = on;
  try {
    storage?.setItem(AUTO_TRANSLATE_STORAGE_KEY, on ? "on" : "off");
  } catch {
    // Blocked storage: the choice still holds for this page view.
  }
}

function announce(on         )       {
  try {
    globalThis.dispatchEvent?.(new CustomEvent(AUTO_TRANSLATE_EVENT, { detail: { on } }));
  } catch {
    // No event support (tests, very old browsers): nothing listens anyway.
  }
}

/**
 * The session answer (app.ts): a signed-in member's account choice wins over
 * whatever this browser had. Guests keep their browser choice.
 */
export function syncAutoTranslateFromSession(
  user                                                         ,
  storage                     = browserStorage(),
)       {
  signedIn = Boolean(user);
  if (user && typeof user.autoTranslate === "boolean") remember(user.autoTranslate, storage);
}

/**
 * Flip the switch. Always saved in this browser; for a signed-in member also
 * on the account. Resolves true once the account copy is saved (or there is
 * none to save), false if the server refused, in which case the browser copy
 * still holds.
 */
export async function setAutoTranslate(
  on         ,
  { storage = browserStorage(), request = api }                                                          = {},
)                   {
  remember(on, storage);
  announce(on);
  if (!signedIn) return true;
  try {
    await request(AUTO_TRANSLATE_PATH, { method: "PUT", body: { on } });
    return true;
  } catch {
    return false;
  }
}

/**
 * The Settings switch (Appearance tab). The checkbox shows this device's
 * choice, which the session already synced from the account.
 */
export function createAutoTranslatePanel(
  doc          ,
  { storage = browserStorage(), request = api }                                                          = {},
)              {
  const panel = doc.createElement("section");
  panel.className = "panel auto-translate-panel";
  const heading = doc.createElement("h2");
  heading.textContent = t("autoTranslate.title");
  const note = doc.createElement("p");
  note.className = "muted";
  note.textContent = t("autoTranslate.note");
  const label = doc.createElement("label");
  const box = doc.createElement("input");
  box.type = "checkbox";
  box.checked = autoTranslateOn(storage);
  const text = doc.createElement("span");
  text.textContent = t("autoTranslate.toggle");
  label.append(box, text);
  const status = doc.createElement("p");
  status.className = "muted";
  status.setAttribute("role", "status");
  box.addEventListener("change", async () => {
    status.textContent = "";
    const saved = await setAutoTranslate(box.checked, { storage, request });
    if (!saved) status.textContent = t("autoTranslate.saveError");
  });
  panel.append(heading, note, label, status);
  return panel;
}

/** Test hook: forget the page-view state. */
export function resetAutoTranslateState()       {
  pageChoice = null;
  signedIn = false;
}
