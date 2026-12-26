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
import { api } from "../core/api.js";
import { el, heading, panel, setMessage } from "../core/dom.js";
import { inputField } from "../core/forms.js";
import { currentLocale, t } from "../core/i18n.js";
import { profileHref } from "../core/people.js";
import { navigate } from "../core/router.js";
import { moduleOn } from "../core/site.js";
import { maskSpoilers } from "../shared/markdown-core.js";
import { SEARCH_SINCE, SEARCH_SORTS } from "../shared/routes.js";
import { homeEnd, homeTop } from "./feed.js";
import { postList } from "./post-list.js";
import { rememberSearch } from "./recent-searches.js";
import { apiQuery, fullSearchAddress, highlightParts, highlightTerms, searchAddress, searchFilters } from "./search-address.js";

const marked = (parts) => parts.map(({ text, hit }) => (hit ? el("mark", { class: "search-hit", text }) : text));
const empty = (text) => el("p", { class: "empty-state", text });

const SINCE = { any: "search.sinceAny", week: "search.sinceWeek", month: "search.sinceMonth", year: "search.sinceYear" };
const SORT = { relevant: "search.sortRelevant", new: "search.sortNew" };
/** A row of links to choose from; address(value) is where each one goes. */
const choices = (label, texts, current, address) => el("div", { class: "feed-views search-filter-group", role: "group", "aria-label": label },
  Object.entries(texts).map(([value, key]) =>
    el("a", { class: "feed-view search-filter", href: address(value), "aria-current": value === current ? "page" : null, text: t(key) })));

function filters({ query, since = SEARCH_SINCE[0], sort = SEARCH_SORTS[0] }) {
  return el("nav", { class: "search-filters", "aria-label": t("shell.search") },
    choices(t("search.sinceLabel"), SINCE, since, (value) => searchAddress(query, { since: value, sort })),
    choices(t("search.sortLabel"), SORT, sort, (value) => searchAddress(query, { since, sort: value })));
}

const foundReply = (reply, query) => el("article", { class: "reply-search-card" },
  el("p", { class: "reply-search-thread", text: t(reply.parent ? "feed.replyThreadByParent" : "feed.replyThreadBySomeone") }),
  el("p", { class: "reply-search-body" }, marked(highlightParts(maskSpoilers(reply.body), query))),
  el("a", { class: "button button-quiet", href: `/posts/${reply.threadId}`, text: t("feed.openThread") }));

const foundPerson = ({ username, bio }, query) => el("li", {},
  el("a", { href: profileHref(username) }, marked(highlightParts(username, query))), bio && el("p", { class: "muted", text: bio }));

function results({ replies, users, posts }, query) {
  return [
    replies && [
      heading(t("feed.repliesTitle"), 2),
      replies.length ? el("div", { class: "reply-search-results" }, replies.map((reply) => foundReply(reply, query))) : empty(t("feed.noReplyMatches")),
    ],
    panel(t("feed.peopleTitle"), "", users.length ? el("ul", { class: "result-list" }, users.map((user) => foundPerson(user, query))) : empty(t("feed.noUserMatches"))),
    heading(t("feed.postsTitle"), 2),
    postList(posts),
  ].flat(2).filter(Boolean);
}

async function search(page) {
  const { main, route, user, signal } = page;
  const { query } = route;
  const found = await api(`/api/search?${apiQuery({ q: query, in: "replies", ...searchFilters(route) })}`, { signal });
  main.append(...homeTop(page).filter(Boolean), heading(t("feed.searchResults"), 2),
    el("p", { class: "muted", text: t("feed.searchResultsFor", { query }) }), filters(route), ...results(found, query));
  if (user) main.append(homeEnd(user));
}

// ---- Every word of every post (module "search")

const fullSearchPath = ({ query, sort }, cursor = null) => `/api/search/full?${apiQuery({ q: query, ...searchFilters({ sort }), cursor })}`;

const foundPost = ({ threadId, excerpt, author, createdAt }, terms) => el("li", { class: "full-search-result" },
  el("a", { class: "full-search-excerpt", href: `/posts/${threadId}` }, marked(highlightTerms(excerpt, terms))),
  el("p", { class: "muted", text: `${author} \u00b7 ${new Date(createdAt).toLocaleString(currentLocale())}` }));

function moreResults(route, list, cursor, signal) {
  const more = el("button", { type: "button", class: "button button-secondary", text: t("longPost.showMore") });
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
  const start = el("button", { type: "button", class: "button button-secondary", text: t("search.fullBuild") });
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

function fullSearchForm({ query, sort }) {
  const field = inputField({ id: "full-search-query", name: "q", type: "search", label: t("search.fullLabel"), maxlength: 100, value: query });
  const go = (event) => {
    event.preventDefault();
    navigate(fullSearchAddress(field.querySelector("input").value.trim(), sort));
  };
  return el("form", { class: "full-search-form", role: "search", on: { submit: go } }, field, el("button", { type: "submit", class: "button", text: t("shell.search") }));
}

async function fullSearch({ main, route, user, signal }) {
  const { query, sort = SEARCH_SORTS[0] } = route;
  main.append(heading(t("modules.label.search"), 2), fullSearchForm(route));
  if (user?.role === "owner") main.append(buildIndex(signal));
  if (!query) {
    main.append(el("p", { class: "muted", text: t("search.fullHint") }));
    return;
  }
  main.append(choices(t("search.sortLabel"), SORT, sort, (value) => fullSearchAddress(query, value)),
    el("p", {}, el("a", { href: searchAddress(query), text: t("search.fullClassic") })));
  const { posts, terms, nextCursor } = await api(fullSearchPath(route), { signal });
  if (!posts.length) {
    main.append(empty(t("search.fullEmpty")));
    return;
  }
  const list = el("ol", { class: "full-search-results" }, posts.map((post) => foundPost(post, terms)));
  main.append(list);
  if (nextCursor) main.append(moreResults(route, list, nextCursor, signal));
}

/** The search box in the header. */
async function siteSearch(_, text) {
  const query = text("q").trim();
  rememberSearch(query);
  await navigate(moduleOn("search") ? fullSearchAddress(query) : searchAddress(query));
}

export const PAGES = { search, "full-search": fullSearch };
export const FORMS = { "site-search": siteSearch };
