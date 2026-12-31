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
import { moduleOn, readyPagesOn } from "../core/site.js";
import { homeEnd, homeTop } from "./feed.js";
import { PAGE_SIZE, postList } from "./post-list.js";
import { rememberSearch } from "./recent-searches.js";
import { fullSearchAddress, searchPageAddress } from "./search-address.js";
import {
  foundHits, foundPost, fullSearchChoices, fullSearchList, fullSearchPath, fullSearchTop, hitList, searchFailed, searchPage, searchPath,
} from "./search-views.js";

async function search(page) {
  const { main, route, user, signal } = page;
  const found = await api(searchPath(route), { signal });
  main.append(...homeTop(page).filter(Boolean), ...searchPage(route, found, postList(found.posts)));
  if (user) main.append(homeEnd(user));
}

// ---- Every word of every post: from the ready-made files, or the module "search"

/** The button under a list. load() answers { items, next: the load() after it, or nothing }. */
function moreButton(list, load, signal) {
  const more = el("button", { type: "button", class: "button button-secondary", icon: "chevron-down", text: t("longPost.showMore") });
  more.addEventListener("click", async () => {
    more.disabled = true;
    try {
      const { items, next } = await load();
      if (signal.aborted) return;
      list.append(...items);
      more.replaceWith(...(next ? [moreButton(list, next, signal)] : []));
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

const nextPage = (route, cursor, signal) => cursor && (async () => {
  const { posts, terms, nextCursor } = await api(fullSearchPath(route, cursor), { signal });
  return { items: posts.map((post) => foundPost(post, terms)), next: nextPage(route, nextCursor, signal) };
});

/** The forum looks for the words itself. */
async function askForum({ main, route, signal }, choices) {
  if (readyPagesOn() && !moduleOn("search")) {
    const found = await api(searchPath(route), { signal });
    for (const choice of choices) choice.remove(); // this one has its own
    main.append(...searchPage(route, found, postList(found.posts)));
    return;
  }
  const found = await api(fullSearchPath(route), { signal });
  const list = fullSearchList(found);
  main.append(list);
  if (found.nextCursor) main.append(moreButton(list, nextPage(route, found.nextCursor, signal), signal));
}

/** Everybody's ready-made search doesn't know who has blocked whom, so whoever has a block searches the forum. */
const hasBlocks = async (signal) => (await api("/api/me/blocks", { signal })).blocks.length > 0;

// One for the whole visit, so the next search has the last one's files.
let ready = null;
function readySearch() {
  ready ??= import("./static-search.js").then(({ markWords, openSearch }) => ({ markWords, search: openSearch() }));
  ready.catch(() => { ready = null; });
  return ready;
}

/** Somebody is about to type: get what every search needs. */
export async function warmSearch() {
  if (!readyPagesOn()) return;
  // A failure shows once there's something to look for.
  await readySearch().then(({ search }) => search.warm()).catch(() => {});
}

/** Searches the ready-made files. False: they can't answer. */
async function searchFiles({ main, route, user, signal }) {
  try {
    if (user && await hasBlocks(signal)) return false;
    const { markWords, search } = await readySearch();
    const load = async (offset) => {
      const hits = await search(route.query, { sort: route.sort, limit: PAGE_SIZE, offset, typing: false });
      const after = offset + PAGE_SIZE;
      return { items: foundHits(hits, (text) => markWords(text, hits.terms)), next: after < hits.total && (() => load(after)) };
    };
    const { items, next } = await load(0);
    if (signal.aborted) return true;
    const list = hitList(items);
    main.append(list, ...(next ? [moreButton(list, next, signal)] : []));
    return true;
  } catch (error) {
    if (signal.aborted) throw error;
    console.error("the ready-made search can't answer:", error);
    return false;
  }
}

async function fullSearch(page) {
  const { main, route, user, signal } = page;
  main.append(...fullSearchTop(route, (query) => navigate(fullSearchAddress(query, route.sort))));
  if (user?.role === "owner" && moduleOn("search")) main.append(buildIndex(signal));
  const choices = fullSearchChoices(route);
  main.append(...choices);
  if (!route.query) void warmSearch();
  if (!route.query || (readyPagesOn() && await searchFiles(page))) return;
  try {
    await askForum(page, choices);
  } catch (error) {
    // Without files the page says it like any other; with them the rest of it stands.
    if (!readyPagesOn() || signal.aborted || error.code === "not_ready") throw error;
    main.append(searchFailed(error));
  }
}

/** The search box in the header. */
async function siteSearch(_, text) {
  const query = text("q").trim();
  rememberSearch(query);
  await navigate(searchPageAddress(query));
}

export const PAGES = { search, "full-search": fullSearch };
export const FORMS = { "site-search": siteSearch };
