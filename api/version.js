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

// What's running here.
//
//   GET /api/version          { version, commit }   for the client's stale-build banner and status checks
//   GET /api/version/schema   { migrations }        the names of the migrations this database has had
//
// The names are the public file names in migrations/, so a release check can
// spot a missing one from outside.
import { db, rows } from "./core/db.js";
import { json, rateLimit } from "./core/http.js";

async function readSchema(request, env) {
  await rateLimit(request, env, "read");
  const applied = await rows(db(env).prepare("SELECT name FROM d1_migrations ORDER BY name"));
  return json({ migrations: applied.map(({ name }) => String(name)) });
}

export function handleVersionRoutes(request, env, url, path, method) {
  if (method !== "GET") return null;
  if (path === "/api/version/schema") return readSchema(request, env);
  if (path !== "/api/version") return null;
  return json({
    version: typeof env.VERSION === "string" ? env.VERSION : "",
    commit: typeof env.COMMIT_SHA === "string" ? env.COMMIT_SHA : "",
  });
}
