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

// One post as a card: in a feed, on its own page, on a profile, at the desk.
import { el } from "../core/dom.js";
import { byline } from "../core/people.js";
import { timeTag } from "../core/time.js";
import { renderText } from "../text/index.js";

/** For now the author, the time and the text. */
export function postCard(post, { viewer = null } = {}) {
  return el("article", { class: "post-card", data: { postId: post.id } },
    el("header", { class: "post-header" }, byline(post.author, viewer), timeTag(post.createdAt, { class: "post-time" })),
    renderText(post.body));
}
