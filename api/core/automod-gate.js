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

// AutoMod's switch and the one thing other modules feed it: profile edits to
// look at. Nothing is collected while AutoMod is off.
import { db, nowSeconds } from "./db.js";

export function automodEnabled(env) {
  return env.AUTOMOD_ENABLED === "true" && typeof env.AUTOMOD_KEY === "string" && env.AUTOMOD_KEY.trim() !== "";
}

export async function recordProfileEdit(env, userId) {
  if (!automodEnabled(env)) return;
  await db(env).prepare("INSERT INTO automod_profile_edits (user_id, created_at) VALUES (?, ?)").bind(Number(userId), nowSeconds()).run();
}
