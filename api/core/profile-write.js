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

// The gate every "edit my profile bit" route shares: signed in with CSRF,
// allowed to publish (not banned, warned or silenced, facts done), not a kid
// account, and inside the write rate limit.
import { assertCanPublish, requireUser } from "./auth.js";
import { assertNotKidAccount } from "./kid-limits.js";
import { rateLimit } from "./http.js";

/** The caller's numeric user id, once every profile-write check has passed. */
export async function requireProfileWriter(request, env) {
  const session = await requireUser(request, env);
  const userId = Number(session.user.id);
  await assertCanPublish(env, userId);
  await assertNotKidAccount(env, userId);
  await rateLimit(request, env, "write", String(userId));
  return userId;
}
