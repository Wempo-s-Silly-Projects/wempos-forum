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

// Pronouns on the profile: letters, spaces, / and -, up to 24 characters,
// through the word filter. Empty clears them.
import { db, nowSeconds } from "./core/db.js";
import { HttpError } from "./core/errors.js";
import { json, readJson } from "./core/http.js";
import { requireProfileWriter } from "./core/profile-write.js";
import { applyWordFilter, containsFilteredWord, normalizeUsernameForFilter } from "./filter.js";
import { filterWords } from "./filterstore.js";

export const PRONOUNS_PATTERN = /^[A-Za-z][A-Za-z /-]{0,23}$/;

/** "" to clear, the trimmed pronouns, or null when they don't fit the pattern. */
export function normalizePronouns(value) {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (trimmed === "") return "";
  return PRONOUNS_PATTERN.test(trimmed) ? trimmed : null;
}

export async function readPronouns(database, userId) {
  const row = await database.prepare("SELECT pronouns FROM profile_pronouns WHERE user_id = ? LIMIT 1").bind(Number(userId)).first();
  return row ? String(row.pronouns) : "";
}

async function savePronouns(request, env) {
  const userId = await requireProfileWriter(request, env);
  const pronouns = normalizePronouns((await readJson(request))?.pronouns);
  if (pronouns === null) throw new HttpError(400, "pronouns can use letters, spaces, / and - only, up to 24 characters.");
  if (pronouns === "") {
    await db(env).prepare("DELETE FROM profile_pronouns WHERE user_id = ?").bind(userId).run();
    return json({ pronouns: "" });
  }
  const words = filterWords(env);
  if (applyWordFilter(pronouns, words) !== pronouns || containsFilteredWord(normalizeUsernameForFilter(pronouns), words)) {
    throw new HttpError(400, "those pronouns can't be used here.");
  }
  await db(env).prepare(
    "INSERT INTO profile_pronouns (user_id, pronouns, updated_at) VALUES (?, ?, ?) " +
      "ON CONFLICT(user_id) DO UPDATE SET pronouns = excluded.pronouns, updated_at = excluded.updated_at",
  ).bind(userId, pronouns, nowSeconds()).run();
  return json({ pronouns });
}

/** PUT /api/me/pronouns. */
export function handlePronounsRoutes(request, env, url, path, method) {
  return path === "/api/me/pronouns" && method === "PUT" ? savePronouns(request, env) : null;
}
