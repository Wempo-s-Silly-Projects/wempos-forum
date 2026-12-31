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

// What stands above the posts of a feed, and where its posts come from. Shared
// with the server, which paints it before the app is up (api/first-screen.js).
import { BOARD_CATEGORIES, MAIN_BOARDS, boardBlurb, boardIcon, boardLabel, boardName } from "../core/boards.js";
import { el, heading } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { moduleOptedIn, setting } from "../core/site.js";
import { HOMEPAGE_VIEWS, TOP_MENU_MODULE, homepageView, topMenuItems } from "../shared/top-menu.js";

const INTERESTS = ["Online", "Themes", "Flairs", "Banners", "More"];
export const introduction = () => el("section", { class: "personal-intro" },
  heading(t("feed.introTitle")),
  el("p", { class: "personal-intro-copy", text: t("intro.welcome") }),
  el("ul", { class: "personal-tags" }, INTERESTS.map((name) => el("li", { text: t(`intro.interest${name}`) }))),
  el("span", { class: "intro-doodle", "aria-hidden": "true", text: ":3" }));

const tab = (href, picture, label, active, title) => el("a", { class: "feed-tab", icon: picture, href, title, "aria-selected": String(active), text: label });
const boardTab = (slug, label, active) => tab(`/c/${slug}`, boardIcon(slug), label, active === slug, boardBlurb(slug));
/** The boards, and one tab a category. Inside a category its boards get a row of their own. */
export function boardTabs(active) {
  const open = BOARD_CATEGORIES.find(([, slugs]) => slugs.includes(active));
  const all = el("div", { class: "feed-tabs" },
    tab("/", "activity", t("feed.recentActivity"), active === "all"),
    MAIN_BOARDS.map((slug) => boardTab(slug, boardLabel(slug), active)),
    BOARD_CATEGORIES.map(([name, slugs]) => tab(`/c/${slugs[0]}`, boardIcon(slugs[0]), name, slugs.includes(active))));
  return open ? el("div", {}, all, el("div", { class: "feed-tabs feed-subtabs", role: "group", "aria-label": open[0] },
    open[1].map((slug) => boardTab(slug, boardName(slug), active)))) : all;
}

// ---- Active or newest

/** The chips of the owner's own menu (module "top-menu"), or null for the usual two. */
export function ownMenu(user, isHome) {
  if (!moduleOptedIn(TOP_MENU_MODULE)) return null;
  const items = topMenuItems(setting("top_menu"), Boolean(user));
  return isHome
    ? { items, home: homepageView(setting("top_menu"), setting("default_homepage")) }
    : { items: items.filter((item) => HOMEPAGE_VIEWS.includes(item)), home: "latest" };
}
/** "new" or "latest" */
export const viewOf = (route, menu) => route.view ?? menu?.home ?? "latest";

const CHIPS = {
  latest: ["activity", "feed.viewActive", (base, home) => (home === "new" ? `${base}?view=latest` : base)],
  new: ["clock", "feed.viewNewest", (base) => `${base}?view=new`],
  bookmarks: ["bookmarks", "nav.savedPosts", () => "/bookmarks"],
  posted: ["list", "feed.myPosts", () => "/mine"],
};
export const viewChips = (base, view, menu) => el("nav", { class: "feed-views", "aria-label": t("feed.viewLabel") },
  (menu?.items ?? HOMEPAGE_VIEWS).map((item) => {
    const [picture, label, address] = CHIPS[item];
    return el("a", { class: "feed-view", icon: picture, href: address(base, menu?.home), "aria-current": item === view ? "page" : null, text: t(label) });
  }));

/** Where the first posts come from. */
export function feedPath({ board, mine, view, before }) {
  const asked = new URLSearchParams(Object.entries({ board, mine, sort: view === "new" ? "new" : null, before }).filter(([, value]) => value)).toString();
  return asked ? `/api/posts?${asked}` : "/api/posts";
}

// ---- Saved posts

export const FOLDERS = "/api/me/bookmark-folders";
export const savedPath = (folder) => (folder ? `${FOLDERS}/${Number(folder)}/items` : "/api/me/bookmarks");
export const folderAddress = (id) => (id ? `/bookmarks?folder=${Number(id)}` : "/bookmarks");
const folderChip = (label, id, active) => el("a", { class: "feed-view", icon: id ? "folder" : "bookmarks", href: folderAddress(id), "aria-current": active ? "page" : null, text: label });

/** The folders to pick from, and the button for a new one. active: the open folder's id, or null. */
export const folderRow = (folders, active) => el("div", { class: "saved-filters" },
  el("nav", { class: "feed-views saved-folders", "aria-label": t("folders.filterLabel") },
    folderChip(t("folders.allSaved"), null, !active),
    folders.map(({ id, name }) => folderChip(name, id, Number(id) === active)),
    el("button", { type: "button", class: "button button-quiet folder-create", icon: "plus", data: { action: "folder-create" }, text: t("folders.new") })));
