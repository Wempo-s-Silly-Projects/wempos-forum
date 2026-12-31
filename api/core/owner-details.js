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

// Who runs this copy of the forum, and how to reach them. A new copy asks its
// owner on the first-run form and takes no new members until it knows both.
// Copies that were set up before the form asked stay open.
import { HttpError } from "./errors.js";
import { ownerConfig } from "./owner-config.js";
import { storedKey } from "./settings.js";
import { isOurSite } from "./site.js";

/** Saved by first-time setup: this copy's owner has been asked. Not a setting anybody sees. */
export const OWNER_ASKED_KEY = storedKey("owner_details_asked");
const DETAILS = ["forum_operator", "forum_contact"].map(storedKey);

/** Is this a new copy whose owner hasn't filled in both yet? */
export async function ownerDetailsMissing(env, request = null) {
  if (isOurSite(env)) return false;
  // Settings that can't be read close sign-ups through invite_only.
  const { settings } = await ownerConfig(env, request);
  const saved = new Map((settings ?? []).map(({ key, value }) => [key, String(value ?? "").trim()]));
  return saved.has(OWNER_ASKED_KEY) && !DETAILS.every((key) => saved.get(key));
}

export async function assertOpenToNewMembers(env, request) {
  if (!(await ownerDetailsMissing(env, request))) return;
  throw new HttpError(403, "new people can't join yet. whoever runs this forum still has to fill in their name and contact email.");
}
