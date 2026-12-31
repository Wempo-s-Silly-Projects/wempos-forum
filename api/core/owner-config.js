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

// What the owner switched on: the site settings and the module switches.
// Every request asks for both, so an isolate keeps one copy of the raw rows
// for a few seconds instead of reading them from D1 each time.
//
//   - A save calls forgetOwnerConfig(), so the isolate that saved sees the
//     change at once, even when a read was under way. Others see it within
//     OWNER_CONFIG_TTL_MS.
//   - Reading it all is about a hundred rows, so after that time an isolate
//     only asks for guest_cache_gen's number, which every save raises. The same
//     number means the copy is still right. It's read in full again after
//     OWNER_CONFIG_MAX_MS anyway, for a change that didn't raise it.
//   - Only a complete read is kept. A table that couldn't be read is null:
//     the caller falls back for that one request (settings close the access
//     switches) and the next request tries again.
//   - Only finished reads are shared between requests. Workers ties a running
//     read to its own request, so waiting on another request's could hang.
import { boundDb, rows } from "./db.js";
import { guestCacheGeneration } from "./edge-cache.js";

export const OWNER_CONFIG_TTL_MS = 3000;
export const OWNER_CONFIG_MAX_MS = 60_000;

const SETTINGS_SQL = "SELECT key, value FROM site_settings WHERE key LIKE 'setting.%'";
const MODULES_SQL = "SELECT id, enabled FROM instance_modules";
const BOTH_SQL = "SELECT 'setting' AS kind, key AS name, value FROM site_settings WHERE key LIKE 'setting.%' " +
  "UNION ALL SELECT 'module', id, enabled FROM instance_modules UNION ALL SELECT 'saves', '', gen FROM guest_cache_gen WHERE id = 1";

async function readTable(database, sql, what) {
  try {
    return await rows(database.prepare(sql));
  } catch (error) {
    console.error(`couldn't read ${what}:`, error?.name ?? "error");
    return null;
  }
}

/** Straight from the database: { settings, modules }, each a list of rows or null, and the number they were read at (`saves`). */
export async function readOwnerConfig(env) {
  const database = boundDb(env);
  if (!database) return { settings: [], modules: [] };
  try {
    const all = await rows(database.prepare(BOTH_SQL));
    return {
      settings: all.filter(({ kind }) => kind === "setting").map(({ name, value }) => ({ key: name, value })),
      modules: all.filter(({ kind }) => kind === "module").map(({ name, value }) => ({ id: name, enabled: value })),
      saves: all.find(({ kind }) => kind === "saves")?.value ?? null,
    };
  } catch {
    // One missing table shouldn't take the other down with it.
    const [settings, modules] = await Promise.all([
      readTable(database, SETTINGS_SQL, "the site settings"),
      readTable(database, MODULES_SQL, "the modules"),
    ]);
    return { settings, modules };
  }
}

// Kept per database binding, so two databases never share a copy.
const copies = new WeakMap();
const running = new WeakMap();
let generation = 0;

/** After any change to a setting or a module switch. */
export function forgetOwnerConfig() {
  generation += 1;
}

function freshCopy(binding, now) {
  const copy = copies.get(binding);
  const age = now - copy?.readAt;
  return copy?.generation === generation && age >= 0 && age < OWNER_CONFIG_TTL_MS ? copy.config : null;
}

/** The copy that got too old, when nothing was saved since. */
async function unchangedCopy(env, binding, now) {
  const copy = copies.get(binding);
  const age = now - copy?.fullReadAt;
  if (copy?.generation !== generation || copy.config.saves === null || !(age >= 0 && age < OWNER_CONFIG_MAX_MS)) return null;
  const saves = await guestCacheGeneration(boundDb(env));
  if (saves === null || saves !== Number(copy.config.saves) || copy.generation !== generation) return null;
  copies.set(binding, { ...copy, readAt: now });
  return copy.config;
}

async function readAndKeep(env, binding, readAt) {
  const unchanged = await unchangedCopy(env, binding, readAt);
  if (unchanged) return unchanged;
  const startedIn = generation;
  const config = await readOwnerConfig(env);
  // Its age counts from the start of the read, so a slow one can't outlive the limit.
  if (config.settings && config.modules && startedIn === generation) {
    copies.set(binding, { config, readAt, fullReadAt: readAt, generation });
  }
  return config;
}

/** The same, from this isolate's copy while it is fresh. */
export function ownerConfig(env, request = null) {
  const binding = env?.FORUM_DB;
  if (!binding) return readOwnerConfig(env);
  const now = Date.now();
  const copy = freshCopy(binding, now);
  if (copy) return Promise.resolve(copy);
  const mine = request && running.get(request);
  if (mine?.generation === generation) return mine.read;
  const read = readAndKeep(env, binding, now);
  if (request) running.set(request, { generation, read });
  return read;
}
