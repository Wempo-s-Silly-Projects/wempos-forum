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

// Which page an address is. The browser picks its view with this and the
// server its page head, its honest 404s and what an old link may take over.
import { BOARDS } from "./boards.js";

export const MCP_SETUP_PATH = "/.well-known/mcp-setup";
const NOT_FOUND = Object.freeze({ name: "not-found" });

// Pages with nothing to read from the address. The old password pages open
// home, which shows a guest the sign-in door.
const PLAIN_PAGES = Object.freeze({
  "/setup": "setup", "/login": "home", "/register": "home", "/signin": "signin", "/notifications": "notifications",
  "/mine": "mine", "/leaderboard": "leaderboard", "/rules": "rules", "/about": "about", "/tags": "tags",
  "/terms": "terms", "/privacy": "privacy", "/copyright": "copyright", "/take-it-down": "take-it-down",
  "/kids/consent": "kids-consent", "/kids/setup": "kids-setup", "/kids/parent": "kids-parent", "/kids/review": "kids-review",
  "/recover-owner": "recover-owner", "/app-signin": "app-signin",
  [MCP_SETUP_PATH]: "mcp-setup",
});

/** Pages that belong to a module: with it off they're a 404. */
export const MODULE_PAGES = Object.freeze({
  "full-search": "search", about: "about", users: "user-directory", filter: "list-filter", top: "top-lists", "published-page": "page-publishing",
  "app-signin": "app-sign-in",
});
// These are off until the owner opts in, and the page is told only which of
// them are ON, so "is it listed as off?" would always say it's fine.
export const OPT_IN_PAGE_MODULES = Object.freeze(["user-directory", "list-filter", "top-lists", "page-publishing", "app-sign-in"]);
export const pageModule = (name) => (Object.hasOwn(MODULE_PAGES, name) ? MODULE_PAGES[name] : null);

export const DIRECTORY_ORDERS = Object.freeze(["likes_received", "likes_given", "posts", "replies", "joined"]);
export const DIRECTORY_PERIODS = Object.freeze(["all", "year", "month", "week"]);
export const TOP_PERIODS = Object.freeze(["day", "month", "year", "all"]);
export const SEARCH_SINCE = Object.freeze(["any", "week", "month", "year"]);
export const SEARCH_SORTS = Object.freeze(["relevant", "new"]);
export const FEED_VIEWS = Object.freeze(["new", "latest"]);

const QUERY_CHARS = 200;
const words = (params) => (params.get("q") ?? "").trim();
const oneOf = (list, value, fallback = list[0]) => (list.includes(value) ? value : fallback);
const pageNumber = (params, digits) => {
  const text = params.get("page") ?? "";
  return new RegExp(`^[1-9][0-9]{0,${digits - 1}}$`).test(text) ? Number(text) : 0;
};
const textLike = (shape, value) => (shape.test(value ?? "") ? value : "");

/** { key: value } when the address asks for something other than the default, else nothing. */
const whenChosen = (key, list, value) => (list.includes(value) && value !== list[0] ? { [key]: value } : {});

// Ideas & suggestions has its own order, so a view means nothing there.
const feed = (route, params) => {
  const view = params.get("view");
  return FEED_VIEWS.includes(view) && route.board !== "suggestions" ? { ...route, view } : route;
};

const home = (params) => {
  const query = words(params);
  if (query) {
    return { name: "search", query, ...whenChosen("since", SEARCH_SINCE, params.get("since")), ...whenChosen("sort", SEARCH_SORTS, params.get("sort")) };
  }
  return params.has("settings") ? { name: "settings" } : feed({ name: "home" }, params);
};

const PAGES = Object.freeze({
  "/": home,
  "/suggestions": () => ({ name: "category", board: "suggestions" }),
  "/bookmarks": (params) => {
    const folder = textLike(/^[1-9][0-9]{0,14}$/, params.get("folder"));
    return folder ? { name: "bookmarks", folder: Number(folder) } : { name: "bookmarks" };
  },
  "/users": (params) => ({
    name: "users",
    order: oneOf(DIRECTORY_ORDERS, params.get("order")),
    period: oneOf(DIRECTORY_PERIODS, params.get("period")),
    page: pageNumber(params, 3),
    query: textLike(/^[\p{L}\p{N}_.-]{1,32}$/u, (params.get("name") ?? "").trim().toLowerCase()),
  }),
  "/filter": (params) => ({ name: "filter", query: words(params).slice(0, QUERY_CHARS), page: pageNumber(params, 3) }),
  "/top": (params) => ({ name: "top", period: oneOf(TOP_PERIODS, params.get("period"), "month"), page: pageNumber(params, 2) }),
  "/search": (params) => ({ name: "full-search", query: words(params), ...whenChosen("sort", SEARCH_SORTS, params.get("sort")) }),
  "/join": (params) => ({ name: "join", ref: textLike(/^[A-Za-z0-9_]{3,24}$/, params.get("ref")) }),
});

function profile(encoded) {
  try {
    return { name: "profile", username: decodeURIComponent(encoded) };
  } catch {
    return NOT_FOUND;
  }
}

const SLUG_CHARS = Object.freeze({ least: 3, most: 100 });
const publishedPage = (slug) => (slug.length >= SLUG_CHARS.least && slug.length <= SLUG_CHARS.most ? { name: "published-page", slug } : NOT_FOUND);

// Addresses with a name or a number in them.
const PATTERNS = Object.freeze([
  // An admin page that doesn't exist opens the overview, so old links still work.
  [/^\/admin(?:\/([\w-]+))?$/, (section, params) => {
    const view = textLike(/^[a-z-]{1,20}$/, params.get("view"));
    return { name: "admin", section: section || "dashboard", ...(view ? { view } : {}) };
  }],
  [/^\/c\/([a-z0-9-]+)$/, (board, params) => (Object.hasOwn(BOARDS, board) ? feed({ name: "category", board }, params) : NOT_FOUND)],
  [/^\/tag\/([a-z0-9-]{2,24})$/, (slug) => ({ name: "tag", slug })],
  [/^\/pub\/([a-z0-9]+(?:-[a-z0-9]+)*)$/, publishedPage],
  [/^\/posts\/(\d+)$/, (id) => ({ name: "post", id: Number(id) })],
  [/^\/users\/([^/]+)$/, profile],
]);

/** The page at an address: { name, ...what the address says }. */
export function pageAt(pathname, search = "") {
  if (Object.hasOwn(PLAIN_PAGES, pathname)) return { name: PLAIN_PAGES[pathname] };
  const params = new URLSearchParams(search);
  if (Object.hasOwn(PAGES, pathname)) return PAGES[pathname](params);
  for (const [shape, read] of PATTERNS) {
    const match = shape.exec(pathname);
    if (match) return read(match[1], params);
  }
  return NOT_FOUND;
}
