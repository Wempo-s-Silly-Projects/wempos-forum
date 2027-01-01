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

// Old names -> forum usernames and tags. No database here: the writer finds
// out whether a name is still free.
import { plainUsername, withSuffix } from "../../public/js/import-readers/names.js";
import { isAiAgentLookalike } from "../core/username-rules.js";

export { tagLabel, tagSlug, usernameCandidate, withSuffix } from "../../public/js/import-readers/names.js";

/**
 * The name an old member gets when it is free. A lookalike of the forum's AI
 * agents gets "_old", so nobody imported wears their badge.
 */
export function baseUsername(displayName, sourceUsername) {
  const name = plainUsername(displayName, sourceUsername);
  return isAiAgentLookalike(name) ? withSuffix(name, "_old") : name;
}
