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

// The owner's switchboard: every module switch and every typed setting.
//
//   GET /api/site             public: modules that are on, public settings
//                             the owner changed
//   GET, PUT /api/admin/settings   everything; PUT {key, value} or {key, reset: true}
//   GET, PUT /api/admin/modules    modules only; PUT {id, enabled}
//
// A module's key is its id, a setting's is its registry key.
import { requireAdmin } from "./core/auth.js";
import { db, nowSeconds, wroteRow } from "./core/db.js";
import { dropGuestCopies } from "./core/edge-cache.js";
import { HttpError, fail, json, rateLimit, readJson, requireRowChanged } from "./core/http.js";
import { settingsForVisitor } from "./core/login-required.js";
import {
  MODULES, MODULE_REASONS, dependentsOf, forgetModuleStates, moduleById, moduleEnvName, moduleStates, onModuleIds,
} from "./core/modules.js";
import { ROLE_OWNER_DB } from "./core/roles.js";
import {
  SETTINGS, SETTING_CATEGORIES, cleanValue, encodeValue, forgetSettingStates, publicSettings, settingByKey, settingStates, storedKey,
} from "./core/settings.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { recheckAfterSetting } from "./fediverse/objects.js";
import { siteLockUrl } from "./site-lock.js";

// Every write checks again that the caller is an unbanned owner, so losing
// the role between the session read and the write stops it.
const OWNER = `FROM users u WHERE u.id = ? AND u.role = '${ROLE_OWNER_DB}' AND NOT ${ACTIVE_BAN_SQL("u.id")}`;

async function writeAsOwner(env, sql, ...binds) {
  requireRowChanged(await db(env).prepare(sql).bind(...binds).run());
}

// Taking a saved row away. No row removed is fine when somebody (or a double
// click) got there first, as long as the caller may still do this.
async function removeAsOwner(env, sql, key, ownerId) {
  if (wroteRow(await db(env).prepare(`${sql} AND EXISTS (SELECT 1 ${OWNER})`).bind(key, ownerId).run())) return;
  if (!(await db(env).prepare(`SELECT 1 AS yes ${OWNER}`).bind(ownerId).first())) fail(403, "account_banned");
}

const saveModule = (env, id, enabled, ownerId) => writeAsOwner(env,
  `INSERT INTO instance_modules (id, enabled, updated_at, updated_by) SELECT ?, ?, ?, u.id ${OWNER} ` +
    "ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at, updated_by = excluded.updated_by",
  id, enabled ? 1 : 0, nowSeconds(), ownerId);

const saveSetting = (env, entry, value, ownerId) => writeAsOwner(env,
  `INSERT INTO site_settings (key, value, updated_at) SELECT ?, ?, ? ${OWNER} ` +
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  storedKey(entry.key), encodeValue(entry, value), nowSeconds(), ownerId);

// ---- what the pages get -----------------------------------------------------

const envVarOf = (module) => module.envKill ?? moduleEnvName(module.id);
const setOnServer = (module, state) =>
  module.readOnly || state.reason === MODULE_REASONS.ENV || state.reason === MODULE_REASONS.SETUP;

function moduleRow(module, state) {
  return {
    key: module.id, kind: "module", category: module.category, type: "bool",
    labelKey: module.labelKey, descriptionKey: module.descriptionKey,
    default: module.default === "on", value: state.enabled,
    changed: state.stored !== null && !module.readOnly,
    locked: setOnServer(module, state), reason: state.reason, envVar: envVarOf(module),
    deps: module.deps, dependents: dependentsOf(module.id),
  };
}

// Limits a setting doesn't have are undefined, and JSON leaves those out.
function settingRow(entry, state) {
  return {
    key: entry.key, kind: "setting", category: entry.category, type: entry.type,
    labelKey: entry.labelKey, descriptionKey: entry.descriptionKey,
    default: entry.default, value: state.value, changed: state.changed, locked: false,
    min: entry.min, max: entry.max, maxLength: entry.maxLength, choices: entry.choices,
  };
}

async function settingsPage(env, request) {
  const [modules, settings] = await Promise.all([moduleStates(env, request), settingStates(env, request)]);
  const list = [
    ...MODULES.map((module) => moduleRow(module, modules.get(module.id))),
    ...SETTINGS.map((entry) => settingRow(entry, settings.get(entry.key))),
  ];
  const used = new Set(list.map(({ category }) => category));
  return { categories: SETTING_CATEGORIES.filter(({ id }) => used.has(id)), settings: list, ...siteLockUrl(env, new URL(request.url)) };
}

async function modulesPage(env, request) {
  const states = await moduleStates(env, request);
  return {
    modules: MODULES.map((module) => ({
      id: module.id, labelKey: module.labelKey, descriptionKey: module.descriptionKey, default: module.default,
      deps: module.deps, dependents: dependentsOf(module.id), readOnly: module.readOnly, envVar: envVarOf(module),
      ...states.get(module.id),
    })),
  };
}

// ---- saving -----------------------------------------------------------------

async function changeModule(env, request, module, { reset, value }, ownerId) {
  const state = (await moduleStates(env, request)).get(module.id);
  if (setOnServer(module, state)) throw new HttpError(400, "that one is set on the server, so change it there.");
  if (!reset) {
    if (typeof value !== "boolean") throw new HttpError(400, "send true or false for that setting.");
    return saveModule(env, module.id, value, ownerId);
  }
  // Already on its default: nothing to undo.
  if (state.stored === null) return undefined;
  return removeAsOwner(env, "DELETE FROM instance_modules WHERE id = ?", module.id, ownerId);
}

async function changeSetting(env, request, entry, { reset, value }, ownerId) {
  if (!reset) await saveSetting(env, entry, cleanValue(entry, value), ownerId);
  else if ((await settingStates(env, request)).get(entry.key).changed) {
    await removeAsOwner(env, "DELETE FROM site_settings WHERE key = ?", storedKey(entry.key), ownerId);
  }
  await recheckAfterSetting(env, entry.key);
}

async function saveFromSettingsPage(env, request, ownerId) {
  const body = await readJson(request);
  if (typeof body.key !== "string") throw new HttpError(400, "send the setting's key and its new value.");
  const change = { reset: body.reset === true, value: body.value };
  if (!change.reset && !Object.hasOwn(body, "value")) throw new HttpError(400, "send the new value, or reset: true.");
  const [module, entry] = [moduleById(body.key), settingByKey(body.key)];
  if (module) await changeModule(env, request, module, change, ownerId);
  else if (entry) await changeSetting(env, request, entry, change, ownerId);
  else throw new HttpError(400, "that setting doesn't exist.");
}

async function saveFromModulesPage(env, request, ownerId) {
  const body = await readJson(request);
  const module = typeof body.id === "string" ? moduleById(body.id) : null;
  if (!module) throw new HttpError(400, "that module doesn't exist.");
  if (module.readOnly) throw new HttpError(400, "that module is set on the server, so change it there.");
  if (typeof body.enabled !== "boolean") throw new HttpError(400, "send whether the module is on as true or false.");
  await saveModule(env, module.id, body.enabled, ownerId);
}

// ---- routes -----------------------------------------------------------------

const ADMIN_PAGES = Object.freeze({
  "/api/admin/settings": { read: settingsPage, save: saveFromSettingsPage },
  "/api/admin/modules": { read: modulesPage, save: saveFromModulesPage },
});

async function publicSite(request, env) {
  await rateLimit(request, env, "read");
  const [modules, settings] = await Promise.all([onModuleIds(env, request), publicSettings(env, request)]);
  return json({ modules, settings: await settingsForVisitor(request, env, settings) });
}

export async function handleSiteSettingsRoutes(request, env, url, path, method) {
  if (path === "/api/site") return method === "GET" ? publicSite(request, env) : fail(405, "method_not_supported");
  const page = Object.hasOwn(ADMIN_PAGES, path) ? ADMIN_PAGES[path] : null;
  if (!page) return null;
  if (method === "GET") {
    await requireAdmin(request, env, false);
    await rateLimit(request, env, "read");
    return json(await page.read(env, request));
  }
  if (method !== "PUT") fail(405, "method_not_supported");
  const { user } = await requireAdmin(request, env);
  await rateLimit(request, env, "write");
  await page.save(env, request, user.id);
  forgetModuleStates(request);
  forgetSettingStates(request);
  await dropGuestCopies(db(env));
  return json({ saved: true, ...(await page.read(env, request)) });
}
