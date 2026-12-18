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

// Module routes (docs/modules.md).
//   GET /api/site            public: the ids of the modules that are ON and
//                            the public site settings the owner changed (no
//                            env names, secrets or owner rows).
//   GET /api/admin/modules   owner only: every module with its state and why.
//   PUT /api/admin/modules   owner only (CSRF): {id, enabled} stores the
//                            owner's choice in instance_modules.
import { forumDb } from "./core/forum-db.ts";
import { requireAdmin } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson, requireMutationApplied } from "./core/http.ts";
import {
  MODULES, dependentsOf, forgetModuleStates, moduleById, moduleEnvName, moduleStates, onModuleIds,
} from "./core/modules.ts";
import { ROLE_OWNER_DB } from "./core/roles.ts";
import { settingsForVisitor } from "./core/login-required.ts";
import { publicSettings } from "./core/site-settings.ts";
import { ACTIVE_BAN_SQL } from "./core/visibility.ts";

// The write lands only while the caller is still an unbanned owner (stored
// role literal; never user input), so a demotion or ban between the session
// read and the write refuses through requireMutationApplied.
const SAVE_SQL =
  "INSERT INTO instance_modules (id, enabled, updated_at, updated_by) " +
  "SELECT ?, ?, ?, u.id FROM users u WHERE u.id = ? AND u.role = '" + ROLE_OWNER_DB + "' " +
  "AND NOT " + ACTIVE_BAN_SQL("u.id") + " " +
  "ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled, " +
  "updated_at = excluded.updated_at, updated_by = excluded.updated_by";

async function moduleList(env: Env, request: Request) {
  const states = await moduleStates(env, request);
  return MODULES.map((module) => {
    const state = states.get(module.id);
    // moduleStates covers every registered module.
    if (!state) throw new Error("no state for module " + module.id);
    return {
      id: module.id,
      labelKey: module.labelKey,
      descriptionKey: module.descriptionKey,
      default: module.default,
      deps: [...module.deps],
      dependents: dependentsOf(module.id),
      readOnly: module.readOnly,
      envVar: module.envKill ?? moduleEnvName(module.id),
      enabled: state.enabled,
      reason: state.reason,
      stored: state.stored,
    };
  });
}

async function readSite(request: Request, env: Env) {
  await rateLimit(request, env, "read");
  const [modules, all] = await Promise.all([onModuleIds(env, request), publicSettings(env, request)]);
  const settings = await settingsForVisitor(request, env, all);
  return json({ modules, settings }, 200, { "Cache-Control": "no-store" });
}

async function readAdminModules(request: Request, env: Env) {
  await requireAdmin(request, env, false);
  await rateLimit(request, env, "read");
  return json({ modules: await moduleList(env, request) }, 200, { "Cache-Control": "no-store" });
}

function parseSave(body: Record<string, unknown> | null): { id: string; enabled: boolean } {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "send the module id and whether it is on.");
  }
  const module = typeof body.id === "string" ? moduleById(body.id) : null;
  if (!module) throw new HttpError(400, "that module doesn't exist.");
  if (module.readOnly) throw new HttpError(400, "that module is set on the server, so change it there.");
  if (typeof body.enabled !== "boolean") throw new HttpError(400, "send whether the module is on as true or false.");
  return { id: module.id, enabled: body.enabled };
}

async function saveAdminModule(request: Request, env: Env) {
  const session = await requireAdmin(request, env);
  await rateLimit(request, env, "write");
  const { id, enabled } = parseSave(await readJson(request));
  const result = await forumDb(env).prepare(SAVE_SQL)
    .bind(id, enabled ? 1 : 0, nowSeconds(), session.user.id).run();
  requireMutationApplied(result);
  forgetModuleStates(request);
  return json({ saved: true, modules: await moduleList(env, request) });
}

export async function handleModuleRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path === "/api/site") {
    if (method !== "GET") throw new HttpError(405, "that method isn't supported.");
    return readSite(request, env);
  }
  if (path !== "/api/admin/modules") return null;
  if (method === "GET") return readAdminModules(request, env);
  if (method === "PUT") return saveAdminModule(request, env);
  throw new HttpError(405, "that method isn't supported.");
}
