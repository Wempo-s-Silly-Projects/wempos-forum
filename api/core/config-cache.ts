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

// One isolate-wide copy of the owner's switchboard: the typed site settings
// (site_settings rows under "setting.") and the instance modules. Before this
// every request read both tables from D1 (free-plan cost work, 2026-12-26).
//
// The rules the copy keeps:
//   - one statement reads both tables; if it fails (say a database without
//     instance_modules yet) each table is read on its own, so a missing
//     modules table never takes the settings down with it;
//   - an owner's change takes effect at once in the isolate that made it:
//     forgetConfigCache() (called by every desk write) moves the generation
//     on, and a copy from an older generation is never served, even one still
//     being read when the write landed;
//   - every other isolate picks the change up within CONFIG_CACHE_TTL_MS;
//   - a failed read is never kept: the callers fall back (settings: the
//     access switches login_required and invite_only read as ON, closed;
//     modules: the registry defaults) for that request only, and the next
//     request reads again. So a cached copy can only ever be a real read of
//     the owner's rows no older than the TTL.
// The key is the D1 binding object, so separate databases (tests, a Turso
// handle) never share a copy; a binding that is not reused just misses.
import { boundForumDb } from "./forum-db.ts";

export const CONFIG_CACHE_TTL_MS = 3000;

export interface SettingRow { readonly key: unknown; readonly value: unknown }
export interface ModuleRow { readonly id: unknown; readonly enabled: unknown }
// null = that table could not be read.
export interface RawConfig {
  readonly settings: readonly SettingRow[] | null;
  readonly modules: readonly ModuleRow[] | null;
}

type ConfigEnv = Parameters<typeof boundForumDb>[0];

export const SETTING_ROWS_SQL = "SELECT key, value FROM site_settings WHERE key LIKE 'setting.%'";
export const MODULE_ROWS_SQL = "SELECT id, enabled FROM instance_modules";
const BOTH_SQL = "SELECT 's' AS kind, key AS k, value AS v FROM site_settings WHERE key LIKE 'setting.%' " +
  "UNION ALL SELECT 'm' AS kind, id AS k, enabled AS v FROM instance_modules";

async function readOne<T>(env: ConfigEnv, sql: string, what: string): Promise<T[] | null> {
  const db = boundForumDb(env);
  if (!db) return [];
  try {
    const { results } = await db.prepare(sql).all<T>();
    return results || [];
  } catch (error) {
    console.error("Could not read " + what + ":", error);
    return null;
  }
}

export async function readRawConfig(env: ConfigEnv): Promise<RawConfig> {
  const db = boundForumDb(env);
  if (!db) return { settings: [], modules: [] };
  try {
    const { results } = await db.prepare(BOTH_SQL).all<{ kind: unknown; k: unknown; v: unknown }>();
    const settings: SettingRow[] = [];
    const modules: ModuleRow[] = [];
    for (const row of results || []) {
      if (row.kind === "s") settings.push({ key: row.k, value: row.v });
      else modules.push({ id: row.k, enabled: row.v });
    }
    return { settings, modules };
  } catch {
    const [settings, modules] = await Promise.all([
      readOne<SettingRow>(env, SETTING_ROWS_SQL, "the site settings"),
      readOne<ModuleRow>(env, MODULE_ROWS_SQL, "instance modules"),
    ]);
    return { settings, modules };
  }
}

interface Copy { readonly at: number; readonly generation: number; readonly raw: RawConfig }
interface Pending { readonly generation: number; readonly read: Promise<RawConfig> }
const copies = new WeakMap<object, Copy>();
// Reads still running, per request. Only a finished copy is ever shared
// between requests: Workers ties a running D1 read to the request that
// started it, so a second request waiting on it could hang when the first
// one is cancelled.
const pendingByRequest = new WeakMap<Request, Pending>();
let generation = 0;

// Every desk write calls this (through forgetSettingStates/forgetModuleStates).
export function forgetConfigCache(): void {
  generation += 1;
}

function freshCopy(key: object, now: number): RawConfig | null {
  const copy = copies.get(key);
  // `now >= copy.at` also drops a copy if the clock ever steps backwards.
  const usable = copy && copy.generation === generation && now >= copy.at && now - copy.at < CONFIG_CACHE_TTL_MS;
  return usable ? copy.raw : null;
}

async function readAndKeep(env: ConfigEnv, key: object, startedAt: number): Promise<RawConfig> {
  const startedIn = generation;
  const raw = await readRawConfig(env);
  const complete = raw.settings !== null && raw.modules !== null;
  // Aged from the moment the read STARTED, so a slow read can't outlive the TTL.
  if (complete && startedIn === generation) copies.set(key, { at: startedAt, generation: startedIn, raw });
  return raw;
}

export async function cachedRawConfig(env: ConfigEnv, request: Request | null = null): Promise<RawConfig> {
  const key = env?.FORUM_DB;
  if (!key || typeof key !== "object") return readRawConfig(env);
  const now = Date.now();
  const copy = freshCopy(key, now);
  if (copy) return copy;
  const running = request ? pendingByRequest.get(request) : undefined;
  if (running && running.generation === generation) return running.read;
  const read = readAndKeep(env, key, now);
  if (request) pendingByRequest.set(request, { generation, read });
  return read;
}
