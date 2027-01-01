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

// How both search pages look, made from the API's answer. Shared with the
// server, which paints them before the app is up (api/first-screen.js): nothing
// here may ask for something or wait.
import { boardLabel } from "../core/boards.js";
import { el, heading, panel } from "../core/dom.js";
import { inputField } from "../core/forms.js";
import { currentLocale, currentZone, t } from "../core/i18n.js";
import { profileHref } from "../core/people.js";
import { readyPagesOn } from "../core/site.js";
import { maskSpoilers } from "../shared/markdown-core.js";
import { SEARCH_SINCE, SEARCH_SORTS } from "../shared/routes.js";
import { apiQuery, fullSearchAddress, highlightParts, highlightTerms, searchAddress, searchFilters } from "./search-address.js";

const marked = (parts) => parts.map(({ text, hit }) => (hit ? el("mark", { class: "search-hit", text }) : text));
const when = (time) => new Date(time).toLocaleString(currentLocale(), { timeZone: currentZone() });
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
  el("p", { class: "reply-search-thread", text: t("feed.replyThreadBySomeone") }),
  el("p", { class: "reply-search-body" }, marked(highlightParts(maskSpoilers(reply.body), query))),
  el("a", { class: "button button-quiet", icon: "open", href: `/posts/${reply.threadId}`, text: t("feed.openThread") }));

const foundPerson = ({ username, bio }, query) => el("li", {},
  el("a", { href: profileHref(username) }, marked(highlightParts(username, query))), bio && el("p", { class: "muted", text: bio }));

export const searchPath = (route) => `/api/search?${apiQuery({ q: route.query, in: "replies", ...searchFilters(route) })}`;
/** posts: the found posts as cards, or the line that there are none. */
export const searchPage = (route, { replies, users }, posts) => [
  heading({ icon: "magnifier", text: t("feed.searchResults") }, 2), el("p", { class: "muted", text: t("feed.searchResultsFor", { query: route.query }) }), filters(route),
  ...(replies ? [heading({ icon: "messages-square", text: t("feed.repliesTitle") }, 2), replies.length
    ? el("div", { class: "reply-search-results" }, replies.map((reply) => foundReply(reply, route.query))) : empty(t("feed.noReplyMatches"))] : []),
  panel({ icon: "users", text: t("feed.peopleTitle") }, "", users.length ? el("ul", { class: "result-list" }, users.map((user) => foundPerson(user, route.query))) : empty(t("feed.noUserMatches"))),
  heading({ icon: "newspaper", text: t("feed.postsTitle") }, 2),
  posts,
];

// ---- Every word of every post (module "search")

export const fullSearchPath = ({ query, sort }, cursor = null) => `/api/search/full?${apiQuery({ q: query, ...searchFilters({ sort }), cursor })}`;

export const foundPost = ({ threadId, excerpt, author, createdAt }, terms) => el("li", { class: "full-search-result" },
  el("a", { class: "full-search-excerpt", href: `/posts/${threadId}` }, marked(highlightTerms(excerpt, terms))),
  el("p", { class: "muted", text: `${author} \u00b7 ${when(createdAt)}` }));

/** onSearch gets the typed words. */
function fullSearchForm({ query }, onSearch) {
  const field = inputField({ id: "full-search-query", name: "q", type: "search", label: t("search.fullLabel"), maxlength: 100, value: query });
  const go = (event) => {
    event.preventDefault();
    onSearch(field.querySelector("input").value.trim());
  };
  return el("form", { class: "full-search-form", role: "search", on: { submit: go } }, field, el("button", { type: "submit", class: "button button-secondary", icon: "magnifier", text: t("shell.search") }));
}
export const fullSearchTop = (route, onSearch) => [heading({ icon: "magnifier", text: t("modules.label.search") }, 2), fullSearchForm(route, onSearch)];
/** What's between the box and the results, or the hint when nothing was asked yet. */
export const fullSearchChoices = ({ query, sort = SEARCH_SORTS[0] }) => (query
  ? [choices(t("search.sortLabel"), SORT, sort, (value) => fullSearchAddress(query, value)), el("p", {}, el("a", { href: searchAddress(query), text: t("search.fullClassic") }))]
  // The ready-made search is happy with some of the words.
  : [!readyPagesOn() && el("p", { class: "muted", text: t("search.fullHint") })].filter(Boolean));
export const fullSearchList = ({ posts, terms }) => (posts.length
  ? el("ol", { class: "full-search-results" }, posts.map((post) => foundPost(post, terms))) : empty(t("search.fullEmpty")));

// ---- The ready-made search (static-search.js)

/** mark(text): the text cut up by the found words. */
const foundHit = ({ thread, post, title, excerpt, board, author, at }, mark) => el("li", { class: "full-search-result" },
  el("a", { class: "full-search-title", href: `/posts/${thread}${post === thread ? "" : `#reply-${post}`}` }, marked(mark(title))),
  el("p", { class: "full-search-excerpt" }, marked(mark(excerpt))),
  el("p", { class: "muted" }, el("a", { href: `/c/${board}`, text: boardLabel(board) }), " \u00b7 ", el("a", { href: profileHref(author), text: author }), ` \u00b7 ${when(at * 1000)}`));
export const foundHits = (hits, mark) => hits.map((hit) => foundHit(hit, mark));
export const hitList = (items) => (items.length ? el("ol", { class: "full-search-results" }, items) : empty(t("siteSettings.empty")));
/** Nothing could be searched. */
export const searchFailed = (error) => el("p", { class: "empty-state", role: "alert", text: error.code ? error.message : t("search.busy") });
