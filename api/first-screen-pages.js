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

// The painted first screen (first-screen.js) of every page that isn't a feed, a
// post or signing in: search, profiles, settings, the lists and the text pages.
// They're drawn by the app's own code; only what needs the app is left out.
//
// Not painted: the desk, setup, and the kid pages (the secret in their link is
// after a #, which never reaches a server).
import { el, heading, panel } from "../public/js/core/dom.js";
import { t } from "../public/js/core/i18n.js";
import { joinPanel } from "../public/js/core/join-panel.js";
import { NOTIFICATIONS_PATH, notificationsPanel } from "../public/js/members/notification-rows.js";
import { banner, bioLine, closedProfile, nameLines, profilePath } from "../public/js/members/profile-top.js";
import { GROUPS, filterBox, filterInput, groupTitle, hub, openGroup, signInFirst, tabButton, tabRow } from "../public/js/members/settings-frame.js";
import { FOLDERS, folderRow, introduction, savedPath } from "../public/js/read/feed-top.js";
import {
  TAGS_PATH, filterPage, filterPath, leaderboardPage, leaderboardPath, tagPage, tagPath, tagsPage, topPage, topPath, usersPage, usersPath,
} from "../public/js/read/list-views.js";
import { readyPagesOn } from "../public/js/core/site.js";
import { fullSearchChoices, fullSearchList, fullSearchPath, fullSearchTop, searchPage, searchPath } from "../public/js/read/search-views.js";
import {
  ABOUT_PATH, LEGAL_PAGES, RULES_PATH, aboutPage, legalPage, legalPath, mcpSetupPage, publishedPage, publishedPath, rulesPage,
} from "../public/js/read/text-views.js";
import { drawText } from "../public/js/text/draw.js";
import { picture, postList, signInLink, signInPrompt } from "./first-screen-posts.js";

// Enough to fill a phone's screen twice; the app brings the rest.
const MOST = Object.freeze({ rows: 20, results: 10, replies: 5, blocks: 30 });

const draw = (text) => drawText(text).elements.slice(0, MOST.blocks);
const first = (answer, list, most = MOST.rows) => ({ ...answer, [list]: answer[list]?.slice(0, most) });

function settings(user, url) {
  if (!user) return [signInFirst()];
  const open = openGroup(url.search);
  const tabs = GROUPS.map(tabButton);
  tabs.forEach((tab, index) => tab.setAttribute("aria-selected", String(index === open)));
  return [hub(filterBox(filterInput()), tabRow(tabs), el("div", { class: "settings-panes" }, el("section", { class: "settings-group" }, groupTitle(GROUPS[open]))))];
}

function profile(member, user) {
  // The line about a ban counts down, which needs the app.
  if (member.banned) return null;
  const { username } = member;
  return closedProfile(member) ?? [el("div", { class: "profile-section" }, banner(member),
    el("section", { class: "profile-heading" }, picture(member, "avatar profile-avatar", t("profile.avatarOf", { name: username })),
      nameLines(member, Boolean(user) && Number(user.id) === Number(member.id))),
    bioLine(member))];
}

const search = (route, found, user) => [introduction(),
  !user && panel(t("auth.doorTitle"), t("auth.signInBody"), signInLink("primary")),
  searchPage(route, first(first(found, "replies", MOST.replies), "users", MOST.results), postList(found, user))];

const saved = (folder, answer, user, folders) => [
  heading(folder ? answer.folder.name : t("feed.savedTitle"), 2), el("p", { class: "muted", text: t("feed.savedPrivate") }), folderRow(folders.folders ?? [], folder),
  postList({ posts: folder ? answer.posts : answer.bookmarks }, user, t(folder ? "folders.empty" : "feed.bookmarksEmpty")),
];

const legal = Object.keys(LEGAL_PAGES);

/** What each page shows first: (route, the first read's answer, user, { url, extra: the second read's answer }). */
export const PAGE_SCREENS = Object.freeze({
  search,
  "full-search": (route, found) => [fullSearchTop(route), fullSearchChoices(route), found.posts && fullSearchList(first(found, "posts", MOST.results))],
  profile: (_, member, user) => profile(member, user),
  settings: (_, __, user, { url }) => settings(user, url),
  notifications: (_, answer, user) => (user ? [notificationsPanel(answer, { most: MOST.rows, hasDays: false })]
    : signInPrompt(heading(t("notificationsPage.title")), t("notificationsPage.signInPrompt"))),
  bookmarks: ({ folder = null }, answer, user, { extra }) => (user ? saved(folder, answer, user, extra)
    : signInPrompt(heading(t("feed.savedTitle"), 2), t("feed.signInSaved"))),
  // The columns are as wide as their widest cell, so tables come whole.
  users: usersPage,
  leaderboard: (_, answer) => leaderboardPage(answer),
  filter: (route, answer) => filterPage(route, first(answer, "rows")),
  top: (route, answer) => topPage(route, first(answer, "rows")),
  tags: (_, answer) => tagsPage(answer),
  tag: (route, answer) => tagPage(route, first(answer, "threads")),
  rules: (_, answer) => rulesPage(answer, draw),
  about: (_, answer) => aboutPage(answer),
  "published-page": (_, answer) => publishedPage(answer, draw),
  "mcp-setup": (_, __, ___, { url }) => mcpSetupPage(url.origin),
  join: (_, __, user) => !user && [joinPanel()],
  ...Object.fromEntries(legal.map((id) => [id, (_, answer) => legalPage(id, answer, draw)])),
});

/** Where that comes from: an address, a list of them, or nothing. */
export const PAGE_READS = Object.freeze({
  search: searchPath,
  // With ready pages the browser searches by itself.
  "full-search": (route) => route.query && !readyPagesOn() && fullSearchPath(route),
  profile: ({ username }) => profilePath(username),
  notifications: (_, user) => user && NOTIFICATIONS_PATH,
  bookmarks: ({ folder }, user) => user && [savedPath(folder), FOLDERS],
  users: usersPath, filter: filterPath, top: topPath, leaderboard: leaderboardPath,
  tags: () => TAGS_PATH,
  tag: ({ slug }) => tagPath(slug),
  rules: () => RULES_PATH, about: () => ABOUT_PATH, "published-page": publishedPath,
  ...Object.fromEntries(legal.map((id) => [id, () => legalPath(id)])),
});
