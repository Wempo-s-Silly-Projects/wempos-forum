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

// The checks every write starts with: signed in (with the CSRF token), not
// banned, not too fast. Each kind of write counts on its own, so voting a lot
// doesn't stop someone from posting.
import { assertNotBanned, requireStaff, requireUser } from "./auth.js";
import { rateLimit } from "./http.js";

/** Makes a start check out of one of auth.js's sign-in checks. */
export const startWith = (signIn) => async (request, env, actorPrefix, scope = "write") => {
  const { user } = await signIn(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, scope, actorPrefix + user.id);
  return user;
};

/** Any member who may write. */
export const startMemberWrite = startWith(requireUser);
/** Admins and the owner. */
export const startStaffWrite = startWith(requireStaff);
