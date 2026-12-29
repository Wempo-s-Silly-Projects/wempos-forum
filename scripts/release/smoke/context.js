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

// What the checks share: the site, what earlier checks learned (a real thread
// to open, the home page's HTML), and the shape of a check.
import { NotChecked, SmokeFailure } from "./http.js";

export const stampOf = ({ target, build }) => ({ commit: target.commit, build });

// The thread the later checks open: the last one with replies. The feed is
// newest first, so the last is the least likely to sit in a cache.
export function thread(context) {
  if (context.empty) throw new NotChecked("not checked: this forum is empty");
  const found = context.threads.findLast((post) => post.replyCount > 0) ?? context.threads.at(-1);
  if (!found) throw new SmokeFailure("not checked: no thread was found on the feed");
  return found;
}
