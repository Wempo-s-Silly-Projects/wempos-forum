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

// A module's routes as a table: { path: /regex/, GET: handler, POST: ... }.
// A handler gets (request, env, ctx, ...the groups the path matched).
import { HttpError, fail } from "./errors.js";

/** The API handler for a table. A path that is there without this method is a 405 with `strict` (which may be its own text), else someone else's. */
export const routesFrom = (table) => (request, env, url, path, method, ctx) => {
  for (const route of table) {
    const match = route.path.exec(path);
    if (!match) continue;
    if (Object.hasOwn(route, method)) return route[method](request, env, ctx, ...match.slice(1));
    if (typeof route.strict === "string") throw new HttpError(405, route.strict, { code: "method_not_supported" });
    if (route.strict) fail(405, "method_not_supported");
  }
  return null;
};
