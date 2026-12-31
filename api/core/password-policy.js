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

// Password policy (Discourse's min_password_length and
// password_unique_characters), applied wherever a member picks a new
// password. The hard 12-128 rule in passwords.js runs first; these settings
// can only make it stricter, and both start at "no change".
import { HttpError } from "./errors.js";
import { getNumberSetting } from "./settings.js";

export async function assertPasswordPolicy(env, request, password) {
  const [minimum, unique] = await Promise.all([
    getNumberSetting(env, "min_password_length", request),
    getNumberSetting(env, "password_unique_characters", request),
  ]);
  // Characters, not UTF-16 units: an emoji counts once.
  const chars = [...String(password ?? "")];
  if (chars.length < minimum) throw new HttpError(400, `your password needs at least ${minimum} characters here.`, { code: "password_short" });
  if (unique > 0 && new Set(chars).size < unique) {
    throw new HttpError(400, `your password needs at least ${unique} different characters here.`, { code: "password_variety" });
  }
}
