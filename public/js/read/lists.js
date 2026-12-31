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

// Lists anybody can look at: members, the leaderboard, top posts, posts by
// filter, and tags. How they look is in list-views.js.
import { api } from "../core/api.js";
import { polish } from "../core/polish.js";
import { navigate } from "../core/router.js";
import { moduleOptedIn } from "../core/site.js";
import {
  FILTER_CHARS, TAGS_PATH, address, filterPage, filterPath, leaderboardPage, leaderboardParts, leaderboardPath, moreTagged, tagPage, tagPath, taggedPosts, tagsPage,
  topPage, topPath, usersAddress, usersPage, usersPath,
} from "./list-views.js";

/** A page that is one answer, drawn. */
const listed = (pathOf, draw) => async ({ main, route, signal }) => {
  main.append(...draw(route, await api(pathOf(route), { signal })));
};

let wanted = null;
async function showPeriod(button, body, signal) {
  wanted = button;
  for (const other of button.parentElement.children) other.setAttribute("aria-pressed", String(other === button));
  // It failed: the board you had stays.
  const reply = await api(`/api/leaderboard?period=${button.dataset.period}`, { signal }).catch(() => null);
  if (!reply || wanted !== button) return;
  body.replaceChildren(...leaderboardParts(reply));
  polish(body);
}

async function leaderboard({ main, signal }) {
  const reply = await api(leaderboardPath(), { signal });
  main.append(...leaderboardPage(reply, (button) => showPeriod(button, main.querySelector(".leaderboard-body"), signal)));
}

async function tag({ main, route, signal }) {
  const { slug } = route;
  const reply = await api(tagPath(slug), { signal }).catch((error) => {
    // With hashtags on, a word nobody made a tag of is only an empty page.
    if (error.status !== 404 || !moduleOptedIn("hashtags")) throw error;
    return { tag: { label: `#${slug}` }, threads: [] };
  });
  main.append(...tagPage(route, reply));
}

async function loadMoreTag(button) {
  const { slug, before } = button.dataset;
  const { threads, nextBefore } = await api(tagPath(slug, before));
  if (threads.length) button.before(taggedPosts(threads));
  button.replaceWith(...(nextBefore ? [moreTagged(slug, nextBefore)] : []));
}

export const PAGES = {
  users: listed(usersPath, usersPage), filter: listed(filterPath, filterPage), top: listed(topPath, topPage), leaderboard,
  tags: listed(() => TAGS_PATH, (_, reply) => tagsPage(reply)), tag,
};
export const ACTIONS = { "load-more-tag": loadMoreTag };
export const FORMS = {
  "user-directory-search": (_, text) => navigate(usersAddress({ order: text("order"), period: text("period"), page: 0, name: text("name").trim().toLowerCase() })),
  "list-filter": (_, text) => navigate(address("/filter", { q: text("q").trim().slice(0, FILTER_CHARS) })),
};
