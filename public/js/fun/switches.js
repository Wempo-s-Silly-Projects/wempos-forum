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

// The switches of the fun extras. They're on until somebody turns them off,
// and they belong to this browser, not to the member.
import { reducedMotion } from "../core/dom.js";
import { moduleOn } from "../core/site.js";
import { device } from "../core/storage.js";

const KEY = "forum-fun-extras";
/** The badge a member was last seen with here, one key each. */
export const BADGE_SEEN = "forum-fun-badge-seen:";
/** In the order of the settings; each one's text is "fun.<key>". */
export const SWITCHES = Object.freeze(["confetti", "motion", "heroType", "sounds", "easterEggs", "sketch"]);

const fromAll = (value) => Object.freeze(Object.fromEntries(SWITCHES.map((key) => [key, value(key)])));

// For a browser that doesn't let us store anything: good until the page goes.
let unsaved = null;

export function readSwitches() {
  if (unsaved) return unsaved;
  try {
    const stored = JSON.parse(device.get(KEY));
    if (stored && typeof stored === "object" && !Array.isArray(stored)) return fromAll((key) => stored[key] === true);
  } catch {
    // Not ours; as if nothing was stored.
  }
  return fromAll(() => true);
}

export function flip(key, on) {
  const next = Object.freeze({ ...readSwitches(), [key]: on });
  unsaved = device.set(KEY, JSON.stringify(next)) ? null : next;
}

/** The owner can switch all of it off for the whole forum. */
export const isOn = (key) => moduleOn("fun") && readSwitches()[key];
/** The same, for what moves: never for somebody who asked for less motion. */
export const mayMove = (key) => isOn(key) && !reducedMotion();
