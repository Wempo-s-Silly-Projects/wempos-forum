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

// First screens for search, sign-in, profiles, settings and boards (page speed, 2026-12-26). Same law as
// first-screen.ts: only shapes the JSON the page's own API read answered for
// this viewer, and every text goes through attributeEscape.
import { attributeEscape } from "./seo.ts";
import { maskSpoilers } from "./core/spoilers.ts";
import { highlightParts } from "../src/client/search-highlight.ts";
import { SEARCH_SINCE, SEARCH_SORTS } from "../src/client/router.ts";
import { SETTINGS_GROUPS } from "../src/client/settings-groups.ts";
import { isSafeLinkUrl } from "../src/client/markdown.ts";

type Json = Record<string, unknown>;
type Translate = (key: string, vars?: Record<string, string>) => string;

const REPLIES_MAX = 5;
const PEOPLE_MAX = 10;
const REPLY_TEXT_MAX = 600;

const SINCE_KEYS = ["search.sinceAny", "search.sinceWeek", "search.sinceMonth", "search.sinceYear"];
const SORT_KEYS = ["search.sortRelevant", "search.sortNew"];
// boards.ts BOARDS, by the locale key its labels are built from.
const BOARD_KEYS: Readonly<Record<string, string>> = Object.freeze({
  general: "general", "game-dev": "gameDev", showcase: "showcase", help: "help", suggestions: "suggestions", updates: "updates", polls: "polls",
});
export const PAGE_KEYS = Object.freeze([
  "feed.searchResults", "feed.searchResultsFor", "search.sinceLabel", "search.sortLabel", ...SINCE_KEYS, ...SORT_KEYS,
  "feed.repliesTitle", "feed.noReplyMatches", "feed.replyThreadByParent", "feed.replyThreadBySomeone", "feed.openThread",
  "feed.peopleTitle", "feed.noUserMatches", "feed.postsTitle", "render.noPosts", "auth.username", "auth.password",
  "profile.avatarOf", "profile.noBio", "profile.unavailableTitle", "profile.unavailableBody", "profile.hiddenBody",
  "settings.title", "settings.signIn", "settings.filterLabel", "settings.jumpLabel", ...SETTINGS_GROUPS.map((group) => group.titleKey),
  ...Object.values(BOARD_KEYS).flatMap((key) => [`boards.${key}Label`, `boards.${key}Blurb`]),
]);

const records = (value: unknown): Json[] =>
  Array.isArray(value) ? value.filter((item): item is Json => Boolean(item) && typeof item === "object") : [];

const highlighted = (text: unknown, query: string): string => highlightParts(text, query)
  .map(({ text: part, hit }) => hit ? `<mark class="search-hit">${attributeEscape(part)}</mark>` : attributeEscape(part)).join("");

// search-filters.ts createSearchFilters: two chip groups, defaults left out of the URL.
function filterChips(query: string, since: string, sort: string, t: Translate): string {
  const href = (nextSince: string, nextSort: string): string => {
    const params = new URLSearchParams({ q: query });
    if (nextSince !== SEARCH_SINCE[0]) params.set("since", nextSince);
    if (nextSort !== SEARCH_SORTS[0]) params.set("sort", nextSort);
    return "/?" + params.toString();
  };
  const chip = (key: string, link: string, current: boolean): string =>
    `<a class="feed-view search-filter" href="${attributeEscape(link)}" data-app-link${current ? ' aria-current="page"' : ""}>${attributeEscape(t(key))}</a>`;
  const group = (label: string, chips: string[]): string =>
    `<div class="feed-views search-filter-group" role="group" aria-label="${attributeEscape(t(label))}">${chips.join("")}</div>`;
  return `<nav class="search-filters">` +
    group("search.sinceLabel", SEARCH_SINCE.map((value, index) => chip(SINCE_KEYS[index] ?? "", href(value, sort), value === since))) +
    group("search.sortLabel", SEARCH_SORTS.map((value, index) => chip(SORT_KEYS[index] ?? "", href(since, value), value === sort))) +
    `</nav>`;
}

function replyCard(reply: Json, query: string, t: Translate): string {
  const threadId = Number(reply.threadId);
  if (!Number.isSafeInteger(threadId) || threadId < 1) return "";
  // Mask first, then cut and highlight: a hit never reveals a spoiler.
  const text = maskSpoilers(String(reply.body ?? "")).slice(0, REPLY_TEXT_MAX);
  return `<article class="reply-search-card"><a class="reply-search-thread">` +
    `${attributeEscape(t(reply.parent ? "feed.replyThreadByParent" : "feed.replyThreadBySomeone"))}</a>` +
    `<p class="reply-search-body">${highlighted(text, query)}</p>` +
    `<a class="button button-quiet" href="/posts/${threadId}" data-app-link>${attributeEscape(t("feed.openThread"))}</a></article>`;
}

function personItem(user: Json, query: string): string {
  if (typeof user.username !== "string" || !user.username) return "";
  const bio = typeof user.bio === "string" && user.bio ? `<p class="muted">${attributeEscape(user.bio)}</p>` : "";
  return `<li><a href="/users/${attributeEscape(encodeURIComponent(user.username))}">${highlighted(user.username, query)}</a>${bio}</li>`;
}

// routes/feed.ts renderHomeContent + renderSearchResults, in the same order.
// `cards` is the found posts, already shaped by first-screen.ts postCard.
export function searchMarkup(path: string, json: Json, t: Translate, cards: string): string {
  const params = new URLSearchParams(path.slice(path.indexOf("?")));
  const query = params.get("q") ?? "";
  const title = (key: string): string => `<h2>${attributeEscape(t(key))}</h2>`;
  const empty = (key: string): string => `<p class="empty-state">${attributeEscape(t(key))}</p>`;
  const replies = records(json.replies).slice(0, REPLIES_MAX).map((reply) => replyCard(reply, query, t)).join("");
  const people = records(json.users).slice(0, PEOPLE_MAX).map((user) => personItem(user, query)).join("");
  return title("feed.searchResults") +
    `<p class="muted">${attributeEscape(t("feed.searchResultsFor", { query }))}</p>` +
    filterChips(query, params.get("since") ?? SEARCH_SINCE[0] ?? "", params.get("sort") ?? SEARCH_SORTS[0] ?? "", t) +
    title("feed.repliesTitle") + (replies ? `<div class="reply-search-results">${replies}</div>` : empty("feed.noReplyMatches")) +
    `<section class="panel">${title("feed.peopleTitle")}` +
    `${people ? `<ul class="result-list">${people}</ul>` : empty("feed.noUserMatches")}</section>` +
    title("feed.postsTitle") + (cards ? `<div class="post-list">${cards}</div>` : empty("render.noPosts"));
}

// routes/auth.ts signInPanel, so people can start typing before the app is
// up (first-screen.ts in the browser carries the typed text over). Until then
// the form must not send anything: the disabled button also stops Enter, and
// POST keeps a password out of the address bar and logs whatever happens.
export function signInMarkup(t: Translate): string {
  const field = (id: string, name: string, key: string, rest: string): string =>
    `<div class="form-field"><label for="${id}">${attributeEscape(t(key))}</label><input id="${id}" name="${name}" ${rest}></div>`;
  return `<section class="panel"><h2>${attributeEscape(t("common.signIn"))}</h2><p class="muted">${attributeEscape(t("auth.signInBody"))}</p>` +
    `<form data-form="signin" method="post" action="/signin">` +
    field("signin-username", "username", "auth.username", 'type="text" autocomplete="username" required minlength="3" maxlength="24"') +
    field("signin-password", "password", "auth.password", 'type="password" autocomplete="current-password" required maxlength="128"') +
    `<button type="submit" class="button button-primary" disabled>${attributeEscape(t("common.signIn"))}</button></form>` +
    `<button class="button button-quiet passkey-sign-in" type="button">${attributeEscape(t("security.passkeySignIn"))}</button></section>`;
}

const pageHeading = (text: unknown, extra = ""): string => `<h1 class="page-heading${extra}">${attributeEscape(String(text ?? ""))}</h1>`;
const line = (className: string, text: string): string => `<p class="${className}">${attributeEscape(text)}</p>`;

// routes/profile.ts renderProfileRoute: the name, picture and bio. A banned
// member's page keeps the plain shell (its notice needs the app's countdown).
export function profileMarkup(json: Json, t: Translate): string {
  if (json.unavailable) return pageHeading(t("profile.unavailableTitle")) + line("empty-state", t("profile.unavailableBody"));
  const name = typeof json.username === "string" ? json.username : "";
  if (!name || json.banned) return "";
  if (json.hidden) return pageHeading(name) + line("empty-state", t("profile.hiddenBody"));
  const url = json.avatarUrl;
  const avatar = typeof url === "string" && url.startsWith("/") && isSafeLinkUrl(url)
    ? `<img class="avatar profile-avatar" src="${attributeEscape(url)}" alt="${attributeEscape(t("profile.avatarOf", { name }))}">`
    : `<span class="avatar profile-avatar" aria-hidden="true"></span>`;
  const bio = typeof json.bio === "string" && json.bio ? json.bio : t("profile.noBio");
  return `<section class="profile-heading">${avatar}${pageHeading(name, " profile-name")}</section>` + line("profile-bio", bio);
}

// routes/feed.ts renderAccountSettings: title, filter and tabs. No setting is
// painted (each needs the app), and nothing here can be used before it is up.
export function settingsMarkup(open: string, guest: boolean, t: Translate): string {
  if (guest) {
    return `<div class="settings-sign-in">${pageHeading(t("settings.title"))}${line("muted", t("settings.signIn"))}` +
      `<a class="button button-secondary" href="/signin">${attributeEscape(t("common.signIn"))}</a></div>`;
  }
  const active = SETTINGS_GROUPS.find((group) => group.key === open) ?? SETTINGS_GROUPS[0];
  const tabs = SETTINGS_GROUPS.map((group) =>
    `<button type="button" class="settings-tab" role="tab" aria-selected="${String(group === active)}" disabled>${attributeEscape(t(group.titleKey))}</button>`).join("");
  return `<div class="settings-hub">${pageHeading(t("settings.title"))}` +
    `<div class="settings-filter"><label for="settings-filter-early">${attributeEscape(t("settings.filterLabel"))}</label>` +
    `<input type="search" id="settings-filter-early" disabled></div>` +
    `<div class="settings-layout"><div class="settings-tabs" role="tablist" aria-label="${attributeEscape(t("settings.jumpLabel"))}">${tabs}</div>` +
    `<div class="settings-panes"><section class="settings-group"><h2 class="settings-group-title">${attributeEscape(t(active?.titleKey ?? ""))}</h2></section></div></div></div>`;
}

// routes/feed.ts renderCategoryRoute: the board tabs, its name, its posts.
export function boardMarkup(path: string, t: Translate, cards: string): string {
  const slug = new URLSearchParams(path.slice(path.indexOf("?"))).get("board") ?? "";
  const key = Object.hasOwn(BOARD_KEYS, slug) ? BOARD_KEYS[slug] ?? "" : "";
  if (!key) return "";
  const tab = (href: string, label: string, current: boolean): string =>
    `<a class="feed-tab" href="${href}" data-app-link aria-selected="${String(current)}">${attributeEscape(t(label))}</a>`;
  return `<div class="feed-tabs">${tab("/", "feed.recentActivity", false)}` +
    Object.entries(BOARD_KEYS).map(([board, name]) => tab(`/c/${board}`, `boards.${name}Label`, board === slug)).join("") + `</div>` +
    `<h2>${attributeEscape(t(`boards.${key}Label`))}</h2>${line("muted", t(`boards.${key}Blurb`))}` +
    (cards ? `<div class="post-list">${cards}</div>` : "");
}
