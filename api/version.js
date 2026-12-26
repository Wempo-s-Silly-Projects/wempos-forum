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

// GET /api/version: the build's version name and commit, for the client's
// stale-build banner and for status checks.

import { json } from "./core/http.js";

export function handleVersionRoutes(request, env, url, path, method) {
  if (path !== "/api/version" || method !== "GET") return null;
  return json({
    version: typeof env.VERSION === "string" ? env.VERSION : "",
    commit: typeof env.COMMIT_SHA === "string" ? env.COMMIT_SHA : "",
  });
}
