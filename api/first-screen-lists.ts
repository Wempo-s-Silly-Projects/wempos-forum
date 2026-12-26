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

// First screens for every other page people land on: rules and legal pages,
// tags, about, leaderboard, members, top lists, filter, full search, published
// pages, notifications, saved posts and your own posts (page speed,
// 2026-12-26). Same law as first-screen.ts: only shapes the JSON the page's
// own API read answered for this viewer.
//
// These run the app's own page builders over a string DOM
// (core/markup-dom.ts), in the visitor's language, so both paint the same.
// Not painted: the admin desk, setup and the kid-account pages (their link's
// secret is in the #fragment, which a server never sees).
import { MARKUP_DOCUMENT, newMarkupRoot, readyMarkup, type MarkupElement } from "./core/markup-dom.ts";
import { highlightTerms } from "../src/client/search-highlight.ts";
import { createAboutPage } from "../src/client/about.ts";
import { withTranslator, type Translator } from "../src/client/i18n.ts";
import { createJoinPage } from "../src/client/invite.ts";
import {
  GAMIFICATION_MODULE, createLeaderboardTable, createPointsLine, leaderboardApiPath, readLeaderboardReply,
} from "../src/client/leaderboard-table.ts";
import { cleanFilterQuery, createFilterPage, filterApiPath } from "../src/client/list-filter.ts";
import { createMcpSetupPage } from "../src/client/mcp-setup.ts";
import { renderNotificationsPage } from "../src/client/notification-list.ts";
import { createPublishedPage, publishedPageApiPath, readPublishedPage } from "../src/client/published-pages.ts";
import { MCP_SETUP_PATH } from "../src/client/router.ts";
import type { AppRoute } from "../src/client/state.ts";
import { createTagIndex, createTagPage, tagListingPath } from "../src/client/tags.ts";
import { cleanTopPeriod, createTopPage, topApiPath } from "../src/client/top-lists.ts";
import { createUserDirectory, directoryApiPath } from "../src/client/user-directory.ts";

type Json = Record<string, unknown>;
type Doc = Parameters<typeof createTagIndex>[0];
type T = Translator["t"];
interface ListChrome { readonly guest: boolean; readonly translator?: Translator; readonly origin?: string }
// The server's own renderers for a markdown body and for post cards.
export interface Painters { readonly body: (text: unknown) => string; readonly cards: (posts: unknown) => string }

const doc = MARKUP_DOCUMENT as Doc;
export const MINE_PATH = "/api/posts?mine=1";
const SAVED_PATH = "/api/me/bookmarks";
const NOTIFICATIONS_PATH = "/api/me/notifications";
const FULL_SEARCH_PATH = "/api/search/full?";
const FULL_SEARCH_SCREEN = "/search";
const JOIN_SCREEN = "/join";
const REPORT_ILLEGAL_PATH = "/api/illegal-reports/page";
const LEGAL_PATH = "/api/legal/";
const LEGAL_PAGES = new Set(["terms", "privacy", "copyright", "take-it-down"]);
// A signed-out visitor gets a "sign in" line on these, not an error.
export const MEMBER_PATHS: ReadonlySet<string> = new Set([MINE_PATH, SAVED_PATH, NOTIFICATIONS_PATH]);
const RESULTS_MAX = 10;

// The locale keys the builders above use.
export const LIST_KEY_PREFIXES = Object.freeze([
  "about.", "assign.", "bell.", "boards.", "boardWatch.", "bookmarkReminder.", "counts.", "dsaReports.", "filter.", "flagHide.", "gamification.",
  "join.", "mcpSetup.", "moveBoard.", "notificationsPage.", "notifDays.", "notifFilter.", "pages.", "postApprovals.", "publishedPage.", "solved.",
  "tags.", "topLists.", "userDirectory.", "userSummary.", "ux.lb", "welcome.",
]);
export const LIST_KEYS = Object.freeze([
  "app.pageFilter", "app.pageTop", "app.pageUsers", "common.search", "dm.reactionsLabel", "feed.bookmarksEmpty", "feed.loadOlderPosts", "feed.myPosts",
  "feed.repliesTitle", "feed.savedPrivate", "feed.savedTitle", "feed.signInMine", "feed.signInSaved", "illegalReport.deskNotification",
  "longPost.showMore", "modules.label.search", "nav.tags", "profile.roleAdmin", "profile.roleOwner", "profile.threadUntitled", "render.copyCode",
  "render.noPosts", "search.fullClassic", "search.fullEmpty", "search.fullHint", "search.fullLabel", "search.sortLabel", "search.sortNew",
  "search.sortRelevant", "shell.reportIllegal", "shell.search", "takeItDown.ownerNotification", "takeItDown.title",
]);

export const readsNothingHere = (path: string): boolean => path === MCP_SETUP_PATH || path === FULL_SEARCH_SCREEN || path === JOIN_SCREEN;

const text = (value: unknown): string => typeof value === "string" ? value : "";

// The API path the page's own render asks for first (routes/pages.ts,
// routes/feed.ts, routes/notifications.ts, routes/full-search.ts), or null.
export function listPagePath(route: AppRoute, optInModules: readonly string[]): string | null {
  const page = Number(route.page) || 0;
  switch (route.name) {
    case "rules": return "/api/rules";
    case "terms": case "privacy": case "copyright": case "take-it-down": return LEGAL_PATH + route.name;
    case "report-illegal": return REPORT_ILLEGAL_PATH;
    case "about": return "/api/about";
    case "tags": return "/api/tags";
    case "tag": return tagListingPath(route.slug);
    case "leaderboard": return optInModules.includes(GAMIFICATION_MODULE) ? leaderboardApiPath("all") : "/api/leaderboard";
    case "users": return directoryApiPath({ order: route.order, period: route.period, page: route.page, name: route.query });
    case "top": return topApiPath({ period: cleanTopPeriod(route.period), page });
    case "filter": return filterApiPath({ q: cleanFilterQuery(route.query), page });
    case "published-page": return publishedPageApiPath(text(route.slug));
    case "notifications": return NOTIFICATIONS_PATH;
    case "mine": return MINE_PATH;
    case "bookmarks": return route.folder ? null : SAVED_PATH;
    case "mcp-setup": return MCP_SETUP_PATH;
    case "join": return JOIN_SCREEN;
    case "full-search": {
      const query = text(route.query);
      if (!query) return FULL_SEARCH_SCREEN;
      return FULL_SEARCH_PATH + new URLSearchParams({ q: query, ...(route.sort === "new" ? { sort: "new" } : {}) }).toString();
    }
    default: return null;
  }
}

// The boot island (boot-island.ts) carries the same answer to the app, so the
// page is read once. Lists of whole posts stay out: their reads are too many
// for one request to make on top of the rest.
export function listPageIslandPath(route: AppRoute, optInModules: readonly string[]): string | null {
  const path = listPagePath(route, optInModules);
  return path === null || path === MINE_PATH || path === SAVED_PATH || readsNothingHere(path) ? null : path;
}

function add(parent: MarkupElement, tag: string, content: string, className = ""): MarkupElement {
  const node = doc.createElement(tag) as unknown as MarkupElement;
  if (className) node.setAttribute("class", className);
  node.textContent = content;
  parent.append(node);
  return node;
}

function link(parent: MarkupElement, href: string, content: string, className = ""): MarkupElement {
  const node = add(parent, "a", content, className);
  node.setAttribute("href", href);
  return node;
}

// The date line under a rules or legal page's title.
function updatedLine(main: MarkupElement, t: T, value: unknown, locale: string, options?: Intl.DateTimeFormatOptions): void {
  const date = typeof value === "string" || typeof value === "number" ? new Date(value) : null;
  if (!date || Number.isNaN(date.getTime())) return;
  add(main, "p", t("pages.rulesUpdated", { date: options ? date.toLocaleDateString(locale, options) : date.toLocaleString(locale) }), "muted");
}

function rulesPage(main: MarkupElement, json: Json, t: T, locale: string, painters: Painters): void {
  add(main, "h2", t("pages.rulesTitle"));
  if (!json.rules) {
    add(main, "p", t("pages.rulesEmpty"), "empty-state");
    return;
  }
  main.append(readyMarkup(painters.body(json.rules)));
  updatedLine(main, t, json.updatedAt, locale);
}

// The page's text only: its forms need the app, and sit under the text.
function legalPage(main: MarkupElement, titleKey: string, json: Json, t: T, locale: string, painters: Painters): void {
  add(main, "h2", t(titleKey));
  add(main, "p", t("pages.legalDraft"), "notice legal-draft");
  if (json.updated) updatedLine(main, t, text(json.updated) + "T00:00:00Z", locale, { timeZone: "UTC", dateStyle: "long" });
  main.append(readyMarkup(painters.body(json.body)));
}
const LEGAL_TITLES: Readonly<Record<string, string>> = Object.freeze({
  terms: "pages.termsTitle", privacy: "pages.privacyTitle", copyright: "pages.copyrightTitle", "take-it-down": "takeItDown.title",
});

function leaderboardPage(main: MarkupElement, json: Json, t: T): void {
  add(main, "h2", t("pages.leaderboardTitle"));
  const { rows, weights } = readLeaderboardReply(json);
  if (weights) main.append(createPointsLine(doc, weights));
  if (rows.length) main.append(createLeaderboardTable(doc, rows));
  else add(main, "p", t("pages.leaderboardEmpty"), "empty-state");
}

// routes/full-search.ts, without the boxes that need the app.
function fullSearchPage(main: MarkupElement, path: string, json: Json, t: T, locale: string): void {
  const query = new URLSearchParams(path.split("?")[1] ?? "").get("q") ?? "";
  add(main, "h2", t("modules.label.search"));
  const form = add(main, "form", "", "full-search-form");
  form.setAttribute("role", "search");
  const field = add(form, "input", "");
  for (const [name, value] of Object.entries({ type: "search", id: "full-search-query", name: "q", "aria-label": t("search.fullLabel"), value: query })) {
    field.setAttribute(name, value);
  }
  add(form, "button", t("shell.search"), "button");
  if (!query) {
    add(main, "p", t("search.fullHint"), "muted");
    return;
  }
  const posts = (Array.isArray(json.posts) ? json.posts : []).filter((post): post is Json => Boolean(post) && typeof post === "object").slice(0, RESULTS_MAX);
  if (!posts.length) {
    add(main, "p", t("search.fullEmpty"), "empty-state");
    return;
  }
  const terms = (Array.isArray(json.terms) ? json.terms : []).filter((term): term is string => typeof term === "string");
  const list = add(main, "ol", "", "full-search-results");
  for (const post of posts) {
    const item = add(list, "li", "", "full-search-result");
    const excerpt = link(item, "/posts/" + String(Number(post.threadId) || 0), "", "full-search-excerpt");
    for (const part of highlightTerms(text(post.excerpt), terms)) {
      if (part.hit) add(excerpt, "mark", part.text, "search-hit");
      else excerpt.append(part.text);
    }
    const when = new Date(post.createdAt as string);
    add(item, "p", text(post.author) + (Number.isNaN(when.getTime()) ? "" : " · " + when.toLocaleString(locale)), "muted");
  }
}

function memberPage(main: MarkupElement, path: string, json: Json, guest: boolean, t: T, painters: Painters): void {
  const signedOut = guest || json.signedOut === true;
  if (path === NOTIFICATIONS_PATH) {
    if (!signedOut) {
      renderNotificationsPage(main, Array.isArray(json.notifications) ? json.notifications : []);
      return;
    }
    add(main, "h1", t("notificationsPage.title"), "page-heading");
    add(main, "p", t("notificationsPage.signInPrompt"), "muted");
  } else {
    const mine = path === MINE_PATH;
    add(main, "h2", t(mine ? "feed.myPosts" : "feed.savedTitle"));
    if (!signedOut) {
      if (!mine) add(main, "p", t("feed.savedPrivate"), "muted");
      const cards = painters.cards(mine ? json.posts : json.bookmarks);
      if (cards) main.append(readyMarkup(`<div class="post-list">${cards}</div>`));
      else add(main, "p", t(mine ? "render.noPosts" : "feed.bookmarksEmpty"), "empty-state");
      return;
    }
    add(main, "p", t(mine ? "feed.signInMine" : "feed.signInSaved"), "muted");
  }
  link(main, "/signin", t("common.signIn"), "button button-secondary");
}

function publishedPage(main: MarkupElement, json: Json, painters: Painters): void {
  const page = readPublishedPage(json);
  if (!page) return;
  main.append(createPublishedPage(doc, page, (content, _doc, parent) => {
    (parent as unknown as MarkupElement).append(readyMarkup(painters.body((content as { body?: unknown }).body)));
  }));
}

function paint(main: MarkupElement, path: string, json: Json, chrome: ListChrome, translator: Translator, painters: Painters): void {
  const { t, locale } = translator;
  const params = new URLSearchParams(path.split("?")[1] ?? "");
  const query = { page: Number(params.get("page")) || 0 };
  const legal = path.startsWith(LEGAL_PATH) ? path.slice(LEGAL_PATH.length) : "";
  if (MEMBER_PATHS.has(path)) memberPage(main, path, json, chrome.guest, t, painters);
  else if (path === "/api/rules") rulesPage(main, json, t, locale, painters);
  else if (LEGAL_PAGES.has(legal)) legalPage(main, LEGAL_TITLES[legal] ?? "", json, t, locale, painters);
  else if (path === REPORT_ILLEGAL_PATH) legalPage(main, "shell.reportIllegal", json, t, locale, painters);
  else if (path === "/api/about") main.append(createAboutPage(doc, json));
  else if (path === "/api/tags") {
    add(main, "h2", t("nav.tags"));
    main.append(createTagIndex(doc, json.tags));
  } else if (path.startsWith("/api/tags/")) {
    add(main, "h2", t("tags.pageTitle", { label: String((json.tag as { label?: unknown } | null)?.label ?? "") }));
    main.append(createTagPage(doc, json));
  } else if (path.startsWith("/api/leaderboard")) leaderboardPage(main, json, t);
  else if (path.startsWith("/api/user-directory")) {
    add(main, "h2", t("app.pageUsers"));
    main.append(createUserDirectory(doc, json, locale));
  } else if (path.startsWith("/api/top-lists?")) {
    add(main, "h2", t("app.pageTop"));
    main.append(createTopPage(doc, { ...query, period: cleanTopPeriod(params.get("period")) }, json, locale));
  } else if (path.startsWith("/api/list-filter")) {
    add(main, "h2", t("app.pageFilter"));
    main.append(createFilterPage(doc, { ...query, q: params.get("q") ?? "" }, json, locale));
  } else if (path === FULL_SEARCH_SCREEN || path.startsWith(FULL_SEARCH_PATH)) fullSearchPage(main, path, json, t, locale);
  else if (path === MCP_SETUP_PATH && chrome.origin) main.append(createMcpSetupPage(doc, chrome.origin));
  else if (path === JOIN_SCREEN && chrome.guest) main.append(createJoinPage(doc, "/signin"));
  else publishedPage(main, json, painters);
}

// The page as markup, or "" when there is nothing to paint.
export function listPageMarkup(path: string, json: Json, chrome: ListChrome, painters: Painters): string {
  const { translator } = chrome;
  if (!translator) return "";
  const main = newMarkupRoot();
  return withTranslator(translator, () => {
    paint(main, path, json, chrome, translator, painters);
    return main.innerMarkup();
  });
}
