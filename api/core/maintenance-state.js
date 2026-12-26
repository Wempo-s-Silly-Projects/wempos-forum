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

// Maintenance state, kept below auth and the routes so sign-in can enforce
// owner-only access without an import cycle.
import { db } from "./db.js";
import { HttpError } from "./errors.js";

export const MAINTENANCE_SETTING = "maintenance_mode";
const CACHE_MS = 2000;
let cachedState = null;
let cachedAt = 0;
let cacheGeneration = 0;

export async function maintenanceEnabled(env) {
  const now = Date.now();
  if (cachedState !== null && now - cachedAt < CACHE_MS) return cachedState;
  const generation = cacheGeneration;
  try {
    const row = await db(env).prepare("SELECT value FROM site_settings WHERE key = ? LIMIT 1").bind(MAINTENANCE_SETTING).first();
    if (generation === cacheGeneration) {
      cachedState = String(row?.value ?? "") === "1";
      cachedAt = now;
    }
    return cachedState;
  } catch (error) {
    console.error("couldn't read maintenance state; keeping the last known one:", error?.name ?? "error");
    // Unknown must not quietly reopen a forum that may be in maintenance: a
    // cold isolate starts closed until the database confirms otherwise.
    if (generation === cacheGeneration) {
      if (cachedState === null) cachedState = true;
      cachedAt = now;
    }
    return cachedState;
  }
}

export function setMaintenanceCache(enabled) {
  cacheGeneration += 1;
  cachedState = enabled === true;
  cachedAt = Date.now();
}

/** Only the owner (stored role 'admin') signs in during maintenance. */
export async function assertMaintenanceLoginAllowed(env, userId) {
  if (userId === null || !(await maintenanceEnabled(env))) return;
  const row = await db(env).prepare("SELECT role FROM users WHERE id = ? LIMIT 1").bind(Number(userId)).first();
  if (row?.role !== "admin") {
    throw new HttpError(503, "the forum is in maintenance mode. only the owner can sign in right now.", { headers: { "Retry-After": "60" } });
  }
}
