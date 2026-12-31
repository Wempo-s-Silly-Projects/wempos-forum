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

// The about page's numbers and names (module "about"): GET /api/about.
//
// The counts are what a guest could read, for everyone who asks, staff too:
// nothing hidden, unlisted or by a banned member. A staff row is only an id, a
// name and a role, and banned staff aren't on the list.
import { db, rows } from "./core/db.js";
import { json } from "./core/http.js";
import { publicRole } from "./core/roles.js";
import { routesFrom } from "./core/routes.js";
import { getSetting } from "./core/settings.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { siteName } from "./branding.js";
import { readForumTotals } from "./member-counts.js";

const STAFF_LIMIT = 50;

const STAFF_SQL = `SELECT u.id, u.username, u.role FROM users u WHERE u.role IN ('admin', 'moderator') AND NOT ${ACTIVE_BAN_SQL("u.id")} ` +
  `ORDER BY u.role = 'admin' DESC, u.username_key LIMIT ${STAFF_LIMIT}`;

async function readAbout(request, env) {
  const [name, description, staff, stats] = await Promise.all([
    siteName(env),
    getSetting(env, "site_description", request),
    rows(db(env).prepare(STAFF_SQL)),
    readForumTotals(request, env),
  ]);
  return json({
    name,
    description,
    staff: staff.map((row) => ({ id: Number(row.id), username: row.username, role: publicRole(row.role) })),
    stats,
  });
}

export const handleAboutRoutes = routesFrom([{ path: /^\/api\/about$/, GET: readAbout }]);
