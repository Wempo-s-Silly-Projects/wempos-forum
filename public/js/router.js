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

import { BOARD_BY_SLUG } from "./boards.js";
                                           

export const isPlainLeftClick = (event            )          =>
  event.button === 0 && !event.metaKey && !event.ctrlKey &&
  !event.shiftKey && !event.altKey;

// Feed views (wave 33): `?view=new` on the home and category feeds (the
// Unanswered view was removed Nov 21). Anything else (or Suggestions, which has
// its own order) is the default view, and the route object stays exactly
// { name, board? } — so an old `?view=unanswered` link just opens the default.
// "latest" (Discourse-parity G5) forces Active when the top-menu module makes
// Newest the home page; it fetches exactly like the default view.
export const FEED_VIEWS = ["new", "latest"];

const withFeedView = (route          , search        )           => {
  const view = new URLSearchParams(search).get("view");
  return view !== null && FEED_VIEWS.includes(view) && route.board !== "suggestions" ? { ...route, view } : route;
};

// Search filters (wave 5.36): `?since=` and `?sort=` on a search. Only a
// known non-default value rides the route, so a plain `/?q=` route stays
// exactly { name, query } and an unknown value just opens the default.
export const SEARCH_SINCE = Object.freeze(["any", "week", "month", "year"]);
export const SEARCH_SORTS = Object.freeze(["relevant", "new"]);

export const searchFilters = (params                 )                                    => {
  const since = params.get("since");
  const sort = params.get("sort");
  return {
    ...(since !== null && SEARCH_SINCE.includes(since) && since !== SEARCH_SINCE[0] ? { since } : {}),
    ...(sort !== null && SEARCH_SORTS.includes(sort) && sort !== SEARCH_SORTS[0] ? { sort } : {}),
  };
};

// Every route NAME routeForPath can return (tests pin the coverage). The
// anonymous web-vitals beacon (public/js/vitals.js, api/vitals.ts) uses this
// as its allow-list: a page TYPE, never a path, id or slug.
export const ROUTE_NAMES = Object.freeze([
  "setup", "home", "admin", "notifications", "bookmarks", "category", "mine", "leaderboard",
  "rules", "join", "tags", "tag", "signin", "post", "profile", "search", "settings", "full-search",
  "about", "mcp-setup", "users", "filter", "top", "published-page", "terms", "privacy", "copyright", "take-it-down", "not-found",
]);

// Page routes a module owns: route name → module id (docs/modules.md). While
// the module is off the worker answers the page with 404 and app.js paints
// the not-found view, so the module's code never loads. "search" (the
// classic /?q= page) is core; "full-search" (/search) is the search module,
// and /about is the about module (Discourse-parity D12).
// /users is the member directory module (D4).
// /pub/<slug> is a published page (A27, module page-publishing).
export const MODULE_ROUTES = Object.freeze({ "full-search": "search", about: "about", users: "user-directory", filter: "list-filter", top: "top-lists", "published-page": "page-publishing" });
export const routeModuleId = (name        )                => (Object.hasOwn(MODULE_ROUTES, name) ? MODULE_ROUTES[name                              ] : null);

// The ones that are off until the owner opts in. The worker names an opt-in
// module only when it's ON (site-modules-on), so asking whether it is listed
// as off always says "it's fine" and the page then broke on its own 404.
export const OPT_IN_PAGE_MODULES                    = Object.freeze(["user-directory", "list-filter", "top-lists", "page-publishing"]);

export const MCP_SETUP_PATH = "/.well-known/mcp-setup";

// The member directory's sort columns and time ranges (D4), first = default.
// api/user-directory.ts keeps the same lists for the server.
export const USER_DIRECTORY_ORDERS = Object.freeze(["likes_received", "likes_given", "posts", "replies", "joined"]);
export const USER_DIRECTORY_PERIODS = Object.freeze(["all", "year", "month", "week"]);
const directoryRoute = (search        )           => {
  const params = new URLSearchParams(search);
  const order = params.get("order") ?? "";
  const period = params.get("period") ?? "";
  const page = params.get("page") ?? "";
  const name = (params.get("name") ?? "").trim().toLowerCase();
  return {
    name: "users",
    order: USER_DIRECTORY_ORDERS.includes(order) ? order : USER_DIRECTORY_ORDERS[0],
    period: USER_DIRECTORY_PERIODS.includes(period) ? period : USER_DIRECTORY_PERIODS[0],
    page: /^[1-9][0-9]{0,2}$/.test(page) ? Number(page) : 0,
    query: /^[\p{L}\p{N}_.-]{1,32}$/u.test(name) ? name : "",
  };
};

export const routeForPath = (pathname        , search = "")           => {
  if (pathname === "/setup") return { name: "setup" };
  // The §4b door-swap: the password login/register pages are gone — any stale
  // /login or /register path degrades to the home route (a bare "#/login"
  // hash matches "/" with the fragment ignored, so it already lands here):
  // a signed-out open shows the home door panel, a signed-in one the app
  // shell.
  if (pathname === "/login" || pathname === "/register") return { name: "home" };
  // The moderation desk (v4.2): a section-routed panel — /admin is the
  // overview, /admin/<slug> a dedicated page. Unknown slugs still route (the
  // desk falls back to the overview) so old links like /admin/reports keep
  // working as the reports section. v5.92: merged desk tabs read ?view= (a
  // short slug; anything else is dropped and the tab opens its default view).
  const adminSection = pathname.match(/^\/admin(?:\/([\w-]+))?$/);
  if (adminSection) {
    const view = new URLSearchParams(search).get("view");
    return {
      name: "admin",
      section: adminSection[1] || "dashboard",
      ...(view && /^[a-z-]{1,20}$/.test(view) ? { view } : {}),
    };
  }
  if (pathname === "/notifications") return { name: "notifications" };
  if (pathname === "/bookmarks") {
    // v5.39.0: /bookmarks?folder=<id> opens one bookmark folder; a malformed
    // id degrades to the whole list.
    const folder = new URLSearchParams(search).get("folder");
    if (folder && /^[1-9][0-9]{0,14}$/.test(folder)) return { name: "bookmarks", folder: Number(folder) };
    return { name: "bookmarks" };
  }
  // Categories (v3.1, Discourse-style): /c/<slug> is the canonical category
  // route; /suggestions stays as a live alias (the header lightbulb and the
  // mobile bar's Suggest item both point at it). Unknown slugs 404 like any
  // other unknown path.
  if (pathname === "/suggestions") return { name: "category", board: "suggestions" };
  if (pathname === "/mine") return { name: "mine" };
  if (pathname === "/leaderboard") return { name: "leaderboard" };
  if (pathname === "/rules") return { name: "rules" };
  if (pathname === "/about") return { name: "about" };
  // Built-in terms of service, privacy policy and copyright page (api/legal.ts).
  if (pathname === "/terms") return { name: "terms" };
  if (pathname === "/privacy") return { name: "privacy" };
  if (pathname === "/copyright") return { name: "copyright" };
  // TAKE IT DOWN notice + request form (api/take-it-down.ts).
  if (pathname === "/take-it-down") return { name: "take-it-down" };
  // Kid accounts with a parent's ok (docs/kid-accounts.md): the parent's consent
  // page, the kid's setup page, the parent dashboard and the owner's queue.
  if (pathname === "/kids/consent") return { name: "kids-consent" };
  if (pathname === "/kids/setup") return { name: "kids-setup" };
  if (pathname === "/kids/parent") return { name: "kids-parent" };
  if (pathname === "/kids/review") return { name: "kids-review" };
  // The member directory (D4): /users?order=&period=&page=&name=.
  if (pathname === "/users") return directoryRoute(search);
  // The filter query language (A28, module list-filter): /filter?q=&page=.
  if (pathname === "/filter") {
    const params = new URLSearchParams(search);
    const page = params.get("page") ?? "";
    return { name: "filter", query: (params.get("q") ?? "").trim().slice(0, 200), page: /^[1-9][0-9]{0,2}$/.test(page) ? Number(page) : 0 };
  }
  // Top lists (A16, module top-lists): /top?period=day|month|year|all&page=.
  if (pathname === "/top") {
    const params = new URLSearchParams(search);
    const page = params.get("page") ?? "";
    const period = params.get("period");
    return {
      name: "top", period: period === "day" || period === "year" || period === "all" ? period : "month",
      page: /^[1-9][0-9]?$/.test(page) ? Number(page) : 0,
    };
  }
  // How to connect an AI app to /mcp (worker.ts lets this one /.well-known/
  // path through to the page shell; every other one stays a plain 404).
  if (pathname === MCP_SETUP_PATH) return { name: "mcp-setup" };
  // The search module (docs/modules.md): /search?q=<words>&sort=new is the
  // full-text page; an empty q shows the box. Only the non-default sort
  // rides the route.
  if (pathname === "/search") {
    const params = new URLSearchParams(search);
    const query = params.get("q")?.trim() ?? "";
    return { name: "full-search", query, ...(params.get("sort") === "new" ? { sort: "new" } : {}) };
  }
  // Accounts v2: the forum's own sign-in / sign-up page.
  if (pathname === "/signin") return { name: "signin" };
  // Invite links (v5.34): /join?ref=<username>; a malformed ref is "" (the
  // page still shows, it just credits no one). Same shape as invite.js.
  if (pathname === "/join") {
    const ref = new URLSearchParams(search).get("ref") ?? "";
    return { name: "join", ref: /^[A-Za-z0-9_]{3,24}$/.test(ref) ? ref : "" };
  }
  const category = pathname.match(/^\/c\/([a-z0-9-]+)$/);
  if (category) {
    // Own keys only (v5.4): /c/constructor must not match Object.prototype.
    return Object.hasOwn(BOARD_BY_SLUG, category[1] ?? "")
      ? withFeedView({ name: "category", board: category[1] }, search)
      : { name: "not-found" };
  }
  // The tag index: every tag on the forum, linking to its /tag/<slug> page.
  if (pathname === "/tags") return { name: "tags" };
  // Thread tags (v5.44): /tag/<slug>; the slug shape is the server's
  // ([a-z0-9-]{2,24}), anything else is a 404 like any unknown path.
  const tag = pathname.match(/^\/tag\/([a-z0-9-]{2,24})$/);
  if (tag) return { name: "tag", slug: tag[1] };
  // Published pages (A27): /pub/<slug>, the server's slug shape (3-100
  // lowercase letters, digits and single dashes).
  const published = pathname.match(/^\/pub\/([a-z0-9]+(?:-[a-z0-9]+)*)$/);
  if (published?.[1] && published[1].length >= 3 && published[1].length <= 100) return { name: "published-page", slug: published[1] };
  const post = pathname.match(/^\/posts\/(\d+)$/);
  if (post) return { name: "post", id: Number(post[1]) };
  const user = pathname.match(/^\/users\/([^/]+)$/);
  if (user) {
    try {
      return { name: "profile", username: decodeURIComponent(user[1] ?? "") };
    } catch (error) {
      if (error instanceof URIError) return { name: "not-found" };
      throw error;
    }
  }
  if (pathname === "/") {
    const params = new URLSearchParams(search);
    const query = params.get("q")?.trim() ?? "";
    if (query) return { name: "search", query, ...searchFilters(params) };
    // Account settings hub (v5.56): /?settings is the home page's settings
    // view (the page that always hosted them), so no new top-level path.
    return params.has("settings") ? { name: "settings" } : withFeedView({ name: "home" }, search);
  }
  return { name: "not-found" };
}

export const startRouter = (onRoute                           ) => {
  const dispatch = () => onRoute(routeForPath(location.pathname, location.search));
  window.addEventListener("popstate", dispatch);
  dispatch();
  return {
    // replace (wave 5.6 F1): swap the current entry instead of adding one, so
    // a page that no longer exists (a just-deleted thread) leaves history and
    // Back never asks the server for it again.
    navigate(path        , { replace = false }                        = {}) {
      if (replace) history.replaceState({}, "", path);
      else history.pushState({}, "", path);
      dispatch();
    },
  };
}
