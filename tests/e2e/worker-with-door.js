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

// What the browser check runs in place of worker.js: the same forum, plus a
// door for rows a spec can't make by clicking (rows.js). Opening the database
// file from outside locks it, and the forum then answers 500 to whoever comes
// by. Only tests/e2e/server.js points at this file; no deploy does.
import forum from "../../worker.js";

export * from "../../worker.js";

async function changeRows(request, env) {
  if (request.headers.get("X-E2E-Secret") !== env.SETUP_SECRET) return new Response(null, { status: 404 });
  const statements = await request.json();
  const done = await env.FORUM_DB.batch(statements.map(([sql, ...values]) => env.FORUM_DB.prepare(sql).bind(...values)));
  return Response.json(done.map(({ results, meta }) => ({ rows: results, changes: meta.changes })));
}

export default {
  ...forum,
  fetch: (request, env, ctx) =>
    new URL(request.url).pathname === "/e2e-rows" ? changeRows(request, env) : forum.fetch(request, env, ctx),
};
