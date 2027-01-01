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

// Where somebody goes once they're signed in: back to the post or board they
// were reading, or the question an app asked, else home. A new member there
// finds the writing box first.
import { setCsrfToken } from "./api.js";
import { jumpTo } from "./dom.js";
import { navigate } from "./router.js";
import { tab } from "./storage.js";

const LAST_READ = "forum-last-read";
const JUST_CAME = "forum-just-came";
// Only a post, a board or an app's question here, never an address from somewhere else.
const READABLE = /^\/(?:posts\/\d{1,15}|c\/[a-z0-9-]{1,40}|app-signin\?[!-~]{1,2000})$/;

/** Remembers the post, board or app question a guest is on, for this tab. */
export function rememberPlace(path) {
  if (READABLE.test(path)) tab.set(LAST_READ, path);
  else if (path === "/") tab.remove(LAST_READ);
}

/** A full page load, so everything on the page belongs to the member. */
export function arrive(answer, isNew = false) {
  setCsrfToken(answer?.csrfToken);
  const path = tab.get(LAST_READ) ?? "";
  tab.remove(LAST_READ);
  const place = READABLE.test(path) ? path : "/";
  if (isNew) tab.set(JUST_CAME, place);
  location.assign(place);
}

/**
 * For a new member on the first page they get: puts them in front of the box to
 * write in. Where there's none (a locked post, the news board), they go on to
 * `instead`: the post a reply belongs to, or home, which has one.
 */
export function startWriting(box, instead = "/") {
  const isHere = tab.get(JUST_CAME) === location.pathname;
  tab.remove(JUST_CAME);
  if (!isHere) return;
  if (box) {
    jumpTo(box, "center");
    return;
  }
  tab.set(JUST_CAME, instead);
  navigate(instead, { replace: true });
}
