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

// Saturday Fools: a deployment has it with SATURDAY_FOOLS = "on", and the owner
// can switch it off for everyone at /api/admin/saturday-fools. The page only
// loads the jokes when it finds the "saturday-fools" meta.
import { requireAdmin } from "./core/auth.js";
import { boundDb, db, saveSettingRow } from "./core/db.js";
import { HttpError, json, rateLimit, readJson } from "./core/http.js";
import { routesFrom } from "./core/routes.js";

const OFF_KEY = "saturday_fools_off";

const mode = (env) => (env.SATURDAY_FOOLS === "on" ? "on" : "off");

// A read that fails counts as off: trouble never turns a joke on.
async function isForcedOff(env) {
  if (!boundDb(env)) return false;
  try {
    const row = await db(env).prepare("SELECT value FROM site_settings WHERE key = ?").bind(OFF_KEY).first();
    return row?.value === "1";
  } catch (error) {
    console.error("couldn't read the Saturday Fools switch:", error instanceof Error ? error.name : "unknown");
    return true;
  }
}

/** Does this page get the jokes? Asks the database only where the deployment has them. */
export const hasSaturdayFools = async (env) => mode(env) === "on" && !(await isForcedOff(env));

async function state(env) {
  const forcedOff = await isForcedOff(env);
  return { mode: mode(env), forcedOff, active: mode(env) === "on" && !forcedOff };
}

async function read(request, env) {
  await requireAdmin(request, env, false);
  return json(await state(env));
}

async function save(request, env) {
  await requireAdmin(request, env);
  await rateLimit(request, env, "write");
  const { forcedOff } = await readJson(request);
  if (typeof forcedOff !== "boolean") throw new HttpError(400, "send forcedOff as true or false.");
  await saveSettingRow(db(env), OFF_KEY, forcedOff ? "1" : "0").run();
  return json({ saved: true, ...(await state(env)) });
}

export const handleSaturdayFoolsRoutes = routesFrom([{ path: /^\/api\/admin\/saturday-fools$/, GET: read, POST: save }]);
