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

// Site settings routes (docs/site-settings.md, Discourse-parity G1).
//   GET /api/admin/settings   owner only: every category, every module switch
//                             and every typed setting with its default,
//                             current value and whether the owner changed it.
//   PUT /api/admin/settings   owner only (CSRF): {key, value} saves one value;
//                             {key, reset: true} puts it back to its default.
// A module key is the module id; a typed setting key is its registry key.
import { dropGuestCopies } from "./core/edge-cache.ts";
import { forumDb, type ForumStatement } from "./core/forum-db.ts";
import { requireAdmin } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson, requireMutationApplied } from "./core/http.ts";
import { wroteRow } from "./core/write-result.ts";
import type { ModuleEntry, ModuleState } from "./core/modules.ts";
import {
  MODULES, dependentsOf, forgetModuleStates, moduleById, moduleEnvName, moduleStates,
} from "./core/modules.ts";
import {
  SETTINGS, SETTING_CATEGORIES, cleanValue, encodeValue, forgetSettingStates, settingByKey, settingStates, storedKey,
} from "./core/site-settings.ts";
import type { SettingEntry, SettingState } from "./core/site-settings.ts";
import { ROLE_OWNER_DB } from "./core/roles.ts";
import { UK_BLOCK_SETTING } from "./core/uk-block.ts";
import { ACTIVE_BAN_SQL } from "./core/visibility.ts";

// Every write lands only while the caller is still an unbanned owner (stored
// role literal; never user input), so a demotion or ban between the session
// read and the write refuses through requireMutationApplied.
const OWNER_SQL = "u.id = ? AND u.role = '" + ROLE_OWNER_DB + "' AND NOT " + ACTIVE_BAN_SQL("u.id");
const OWNER_EXISTS = "EXISTS (SELECT 1 FROM users u WHERE " + OWNER_SQL + ")";

const SAVE_MODULE_SQL =
  "INSERT INTO instance_modules (id, enabled, updated_at, updated_by) " +
  "SELECT ?, ?, ?, u.id FROM users u WHERE " + OWNER_SQL + " " +
  "ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled, " +
  "updated_at = excluded.updated_at, updated_by = excluded.updated_by";
const RESET_MODULE_SQL = "DELETE FROM instance_modules WHERE id = ? AND " + OWNER_EXISTS;
const SAVE_SETTING_SQL =
  "INSERT INTO site_settings (key, value, updated_at) " +
  "SELECT ?, ?, ? FROM users u WHERE " + OWNER_SQL + " " +
  "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at";
const RESET_SETTING_SQL = "DELETE FROM site_settings WHERE key = ? AND " + OWNER_EXISTS;

// A dated log of the UK block going on and off (docs/site-settings.md): one
// site_settings row per change, never edited or removed here. It's written in
// the same batch as the switch, and only when the value really changes.
const UK_LOG_PREFIX = "uk_block_log.";
const UK_LOG_END = "uk_block_log/"; // "/" sorts right after "."
const UK_LOG_LIMIT = 100;
const LOG_CHANGE_SQL =
  "INSERT INTO site_settings (key, value, updated_at) " +
  "SELECT ?, ?, ? FROM users u WHERE " + OWNER_SQL + " " +
  "AND COALESCE((SELECT value FROM site_settings WHERE key = ?), 'false') <> ?";
const READ_LOG_SQL =
  "SELECT key, value FROM site_settings WHERE key >= ? AND key < ? ORDER BY key DESC LIMIT " + UK_LOG_LIMIT;

function changeLog(env: Env, entry: SettingEntry, value: string, userId: unknown): ForumStatement[] {
  if (entry.key !== UK_BLOCK_SETTING) return [];
  return [forumDb(env).prepare(LOG_CHANGE_SQL).bind(
    UK_LOG_PREFIX + new Date().toISOString(), value === "true" ? "on" : "off", nowSeconds(), userId, storedKey(entry.key), value,
  )];
}

// Newest first: [{ at: "2026-12-26T12:00:00.000Z", value: "on" }, ...].
async function readUkBlockLog(env: Env) {
  const { results } = await forumDb(env).prepare(READ_LOG_SQL).bind(UK_LOG_PREFIX, UK_LOG_END).all<{ key: string; value: string }>();
  return (results ?? []).map((row) => ({ at: row.key.slice(UK_LOG_PREFIX.length), value: row.value }));
}

const LOCKED_REASONS = new Set(["env", "setup"]);

// What the settings page gets for one typed setting.
interface SettingRow {
  key: string; kind: "setting"; category: string; type: string; labelKey: string; descriptionKey: string;
  default: unknown; value: unknown; changed: boolean; locked: boolean;
  min?: number | undefined; max?: number | undefined; maxLength?: number; choices?: unknown[];
}
// One PUT body, once checked: a module switch or a typed setting.
interface ParsedChange { module?: ModuleEntry; entry?: SettingEntry; reset: boolean; value: unknown }

// Every module and setting has a state (both maps are built from the full
// registry); a missing one is a bug, so say which.
function stateOf<T>(states: ReadonlyMap<string, T>, key: string): T {
  const state = states.get(key);
  if (state === undefined) throw new Error("No state for setting " + key);
  return state;
}

function moduleRow(module: ModuleEntry, state: ModuleState) {
  return {
    key: module.id,
    kind: "module",
    category: module.category,
    type: "bool",
    labelKey: module.labelKey,
    descriptionKey: module.descriptionKey,
    default: module.default === "on",
    value: state.enabled,
    changed: state.stored !== null && !module.readOnly,
    locked: module.readOnly || LOCKED_REASONS.has(state.reason),
    reason: state.reason,
    envVar: module.envKill ?? moduleEnvName(module.id),
    deps: [...module.deps],
    dependents: dependentsOf(module.id),
  };
}

function settingRow(entry: SettingEntry, state: SettingState): SettingRow {
  const row: SettingRow = {
    key: entry.key,
    kind: "setting",
    category: entry.category,
    type: entry.type,
    labelKey: entry.labelKey,
    descriptionKey: entry.descriptionKey,
    default: entry.default,
    value: state.value,
    changed: state.changed,
    locked: false,
  };
  if (entry.min !== undefined) Object.assign(row, { min: entry.min, max: entry.max });
  if (entry.maxLength !== undefined) row.maxLength = entry.maxLength;
  if (entry.choices) row.choices = [...entry.choices];
  return row;
}

async function settingsPayload(env: Env, request: Request) {
  const [modules, settings, ukBlockLog] = await Promise.all([
    moduleStates(env, request), settingStates(env, request), readUkBlockLog(env),
  ]);
  const rows = [
    ...MODULES.map((module) => moduleRow(module, stateOf(modules, module.id))),
    ...SETTINGS.map((entry) => settingRow(entry, stateOf(settings, entry.key))),
  ];
  const used = new Set(rows.map((row) => row.category));
  return {
    categories: SETTING_CATEGORIES.filter((category) => used.has(category.id)),
    settings: rows,
    ukBlockLog,
  };
}

async function readAdminSettings(request: Request, env: Env) {
  await requireAdmin(request, env, false);
  await rateLimit(request, env, "read");
  return json(await settingsPayload(env, request), 200, { "Cache-Control": "no-store" });
}

function parseChange(body: Record<string, unknown> | null): ParsedChange {
  if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.key !== "string") {
    throw new HttpError(400, "send the setting's key and its new value.");
  }
  const reset = body.reset === true;
  if (!reset && !Object.hasOwn(body, "value")) throw new HttpError(400, "send the new value, or reset: true.");
  const module = moduleById(body.key);
  if (module) return { module, reset, value: body.value };
  const entry = settingByKey(body.key);
  if (entry) return { entry, reset, value: body.value };
  throw new HttpError(400, "that setting doesn't exist.");
}

// A second click on "reset" finds the row already gone. That's a reset that
// worked, not an owner who lost the role mid-request, so say so.
async function resetRow(
  env: Env, deleteSql: string, existsSql: string, key: string, userId: unknown, log: ForumStatement[] = [],
): Promise<void> {
  const db = forumDb(env);
  const result = (await db.batch([...log, db.prepare(deleteSql).bind(key, userId)])).at(-1);
  if (wroteRow(result) || !(await db.prepare(existsSql).bind(key).first())) return;
  requireMutationApplied(result);
}

async function moduleWrite(
  env: Env, request: Request, module: ModuleEntry, reset: boolean, value: unknown, userId: unknown,
): Promise<void> {
  const state = stateOf(await moduleStates(env, request), module.id);
  if (module.readOnly || LOCKED_REASONS.has(state.reason)) {
    throw new HttpError(400, "that one is set on the server, so change it there.");
  }
  if (reset) {
    if (state.stored === null) return;
    await resetRow(env, RESET_MODULE_SQL, "SELECT 1 AS n FROM instance_modules WHERE id = ?", module.id, userId);
    return;
  }
  if (typeof value !== "boolean") throw new HttpError(400, "send true or false for that setting.");
  requireMutationApplied(await forumDb(env).prepare(SAVE_MODULE_SQL)
    .bind(module.id, value ? 1 : 0, nowSeconds(), userId).run());
}

// The log line and the switch land together or not at all.
async function writeLogged(env: Env, log: ForumStatement[], write: ForumStatement): Promise<void> {
  const results = await forumDb(env).batch([...log, write]);
  requireMutationApplied(results.at(-1));
}

async function settingWrite(
  env: Env, request: Request, entry: SettingEntry, reset: boolean, value: unknown, userId: unknown,
): Promise<void> {
  if (reset) {
    if (!stateOf(await settingStates(env, request), entry.key).changed) return;
    await resetRow(env, RESET_SETTING_SQL, "SELECT 1 AS n FROM site_settings WHERE key = ?", storedKey(entry.key), userId,
      changeLog(env, entry, String(encodeValue(entry, entry.default)), userId));
    return;
  }
  const encoded = String(encodeValue(entry, cleanValue(entry, value)));
  await writeLogged(env, changeLog(env, entry, encoded, userId),
    forumDb(env).prepare(SAVE_SETTING_SQL).bind(storedKey(entry.key), encoded, nowSeconds(), userId));
}

async function saveAdminSetting(request: Request, env: Env) {
  const session = await requireAdmin(request, env);
  await rateLimit(request, env, "write");
  const { module, entry, reset, value } = parseChange(await readJson(request));
  if (module) await moduleWrite(env, request, module, reset, value, session.user.id);
  else if (entry) await settingWrite(env, request, entry, reset, value, session.user.id);
  forgetModuleStates(request);
  forgetSettingStates(request);
  await dropGuestCopies(forumDb(env));
  return json({ saved: true, ...(await settingsPayload(env, request)) });
}

export async function handleSiteSettingsRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path !== "/api/admin/settings") return null;
  if (method === "GET") return readAdminSettings(request, env);
  if (method === "PUT") return saveAdminSetting(request, env);
  throw new HttpError(405, "that method isn't supported.");
}
