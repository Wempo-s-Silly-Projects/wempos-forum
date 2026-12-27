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

// Where unsent text is kept in this browser: a small database of its own
// (IndexedDB), or localStorage when that's blocked. Every draft says whose it
// is, so a shared computer never shows one member's words to another.
import { openStore } from "../core/database.js";
import { device } from "../core/storage.js";

const kept = openStore("wempos-forum-drafts", "drafts");
const PREFIX = "forum-draft:";
const DAY_MS = 24 * 60 * 60 * 1000;
const KEPT_MS = 7 * DAY_MS;

/** "forum-draft:u5:reply:42", "forum-draft:u5:post-create:new:help" */
export const draftKey = (name, userId) => PREFIX + (userId ? `u${userId}:` : "") + name;

/** { body, savedAt } out of what was kept, or null: too old, from the future (the clock jumped), or not a draft at all. */
export function readable(text, now = Date.now()) {
  try {
    const { body, savedAt } = JSON.parse(text);
    const age = now - savedAt;
    return typeof body === "string" && typeof savedAt === "number" && age <= KEPT_MS && age >= -DAY_MS ? { body, savedAt } : null;
  } catch {
    return null;
  }
}

/** The newest one of what the database and localStorage have, or null. */
export async function readDraft(key) {
  const inDatabase = await kept.get(key).catch(() => null);
  const found = [readable(inDatabase), readable(device.get(key))].filter(Boolean).sort((a, b) => b.savedAt - a.savedAt);
  return found[0] ?? null;
}

export async function saveDraft(key, body) {
  const text = JSON.stringify({ body, savedAt: Date.now() });
  try {
    await kept.set(key, text);
    device.remove(key);
  } catch {
    device.set(key, text);
  }
}

export async function forgetDraft(key) {
  device.remove(key);
  await kept.remove(key).catch(() => {});
}

let wipes = 0;
/** Changes when everything was forgotten, so a save that was still waiting can tell it's too late. */
export const wipeCount = () => wipes;

/** Signing out: nothing anybody wrote stays behind. */
export async function forgetAllDrafts() {
  wipes += 1;
  device.removeAll(PREFIX);
  await kept.clear().catch(() => {});
}
