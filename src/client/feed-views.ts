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

import { t } from "./i18n.ts";
import { siteModuleOptedIn } from "./site-modules.ts";
import { siteSetting } from "./site-settings.ts";
import { TOP_MENU_MODULE, homepageView, topMenuItems } from "./top-menu.ts";

// Feed views (wave 2026-11-21-33): the home and category feeds offer two
// views as anchor chips — Active (the default bump order) and Newest (threads
// by when they were started). The view rides the URL (`?view=new`), so the
// chips are shareable and the back button works. The Unanswered chip was
// removed on the owner's call (Nov 21); the server's `unanswered=1` filter
// remains but nothing in the UI links to it.
const VIEW_QUERY: Readonly<Record<string, string>> = Object.freeze({ new: "sort=new" });

// The /api/posts query fragment for a view; "" for the default view.
export function feedViewQuery(view: string | null | undefined): string {
  return typeof view === "string" && Object.hasOwn(VIEW_QUERY, view) ? VIEW_QUERY[view] ?? "" : "";
}

// Top menu (Discourse-parity G5): null while the module is off (the chips
// stay Active + Newest); else { items, home } from top_menu and
// default_homepage. Category feeds only take the two feed views and always
// open on Active, like Discourse's category pages.
export interface FeedMenu { items: string[]; home: string }

export function topMenuFor(doc: Document | undefined, signedIn: boolean, isHome: boolean): FeedMenu | null {
  if (!siteModuleOptedIn(TOP_MENU_MODULE, doc)) return null;
  const raw = siteSetting("top_menu", doc);
  const items = topMenuItems(raw, signedIn).filter((item) => isHome || item === "latest" || item === "new");
  return { items, home: isHome ? homepageView(raw, siteSetting("default_homepage", doc)) : "latest" };
}

// The view a feed opens on: the one in the URL, else the menu's home page.
// "latest" means the default order, so it maps to undefined.
export function effectiveFeedView(view: string | null | undefined, menu: FeedMenu | null | undefined): string | undefined {
  const chosen = view || (menu?.home === "new" ? "new" : undefined);
  return chosen === "latest" ? undefined : chosen;
}

function chipLabel(item: string): string {
  if (item === "new") return t("feed.viewNewest");
  if (item === "bookmarks") return t("nav.savedPosts");
  if (item === "posted") return t("feed.myPosts");
  return t("feed.viewActive");
}

function chipHref(item: string, basePath: string, home: string | undefined): string {
  if (item === "bookmarks") return "/bookmarks";
  if (item === "posted") return "/mine";
  if (item === "new") return basePath + "?view=new";
  return home === "new" ? basePath + "?view=latest" : basePath;
}

// basePath is "/" or "/c/<slug>"; activeView is undefined, "latest" or "new";
// menu is topMenuFor's answer (null keeps the classic Active + Newest pair).
export function createFeedViews(
  document: Document, basePath: string, activeView: string | null | undefined, menu: FeedMenu | null = null,
): HTMLElement {
  const nav = document.createElement("nav");
  nav.className = "feed-views";
  nav.setAttribute("aria-label", t("feed.viewLabel"));
  const items = menu?.items ?? ["latest", "new"];
  const current = effectiveFeedView(activeView, menu) ?? "latest";
  for (const item of items) {
    const chip = document.createElement("a");
    chip.className = "feed-view";
    chip.textContent = chipLabel(item);
    chip.href = chipHref(item, basePath, menu?.home);
    chip.setAttribute("data-app-link", "");
    if (item === current) chip.setAttribute("aria-current", "page");
    nav.append(chip);
  }
  return nav;
}

// The empty-state line for a view; undefined keeps the caller's default.
export function feedViewEmptyText(view?: unknown): undefined {
  void view; // every view keeps the caller's copy for now
  return undefined;
}
