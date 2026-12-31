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

// Searching: the quick search on home's address and the full one on /search.
// How they look is in search-views.js.
import { api } from "../core/api.js";
import { el, setMessage } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { navigate } from "../core/router.js";
import { moduleOn } from "../core/site.js";
import { homeEnd, homeTop } from "./feed.js";
import { postList } from "./post-list.js";
import { rememberSearch } from "./recent-searches.js";
import { fullSearchAddress, searchAddress } from "./search-address.js";
import { foundPost, fullSearchChoices, fullSearchList, fullSearchPath, fullSearchTop, searchPage, searchPath } from "./search-views.js";

async function search(page) {
  const { main, route, user, signal } = page;
  const found = await api(searchPath(route), { signal });
  main.append(...homeTop(page).filter(Boolean), ...searchPage(route, found, postList(found.posts)));
  if (user) main.append(homeEnd(user));
}

// ---- Every word of every post (module "search")

function moreResults(route, list, cursor, signal) {
  const more = el("button", { type: "button", class: "button button-secondary", icon: "chevron-down", text: t("longPost.showMore") });
  more.addEventListener("click", async () => {
    more.disabled = true;
    try {
      const { posts, terms, nextCursor } = await api(fullSearchPath(route, cursor), { signal });
      list.append(...posts.map((post) => foundPost(post, terms)));
      more.replaceWith(...(nextCursor ? [moreResults(route, list, nextCursor, signal)] : []));
    } catch (error) {
      more.disabled = false;
      if (!signal.aborted) setMessage(error.message, true);
    }
  });
  return more;
}

/** The owner fills the search's list with the posts from before it was switched on. */
function buildIndex(signal) {
  const status = el("p", { class: "muted", "aria-live": "polite" });
  const start = el("button", { type: "button", class: "button button-secondary", icon: "refresh-cw", text: t("search.fullBuild") });
  start.addEventListener("click", async () => {
    start.disabled = true;
    status.textContent = t("search.fullBuilding");
    try {
      let step = { after: 0, done: false };
      while (!step.done) step = await api("/api/search/backfill", { method: "POST", body: { after: step.after }, signal });
      status.textContent = t("search.fullBuilt");
    } catch (error) {
      status.textContent = "";
      if (!signal.aborted) setMessage(error.message, true);
    }
    start.disabled = false;
  });
  return el("div", { class: "full-search-backfill" }, start, status);
}

async function fullSearch({ main, route, user, signal }) {
  main.append(...fullSearchTop(route, (query) => navigate(fullSearchAddress(query, route.sort))));
  if (user?.role === "owner") main.append(buildIndex(signal));
  main.append(...fullSearchChoices(route));
  if (!route.query) return;
  const found = await api(fullSearchPath(route), { signal });
  const list = fullSearchList(found);
  main.append(list);
  if (found.nextCursor) main.append(moreResults(route, list, found.nextCursor, signal));
}

/** The search box in the header. */
async function siteSearch(_, text) {
  const query = text("q").trim();
  rememberSearch(query);
  await navigate(moduleOn("search") ? fullSearchAddress(query) : searchAddress(query));
}

export const PAGES = { search, "full-search": fullSearch };
export const FORMS = { "site-search": siteSearch };
