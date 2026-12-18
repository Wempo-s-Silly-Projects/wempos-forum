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

// Top menu (Discourse-parity G5, opt-in module "top-menu"): Discourse's
// top_menu ("latest|new|unread|hot|categories") and default_homepage, mapped
// onto this forum's feed chips. Pure helpers, no imports, so the server's
// settings check (api/core/site-settings.ts) shares cleanTopMenu.
//   latest    -> Active (the default bump order)
//   new       -> Newest (?view=new)
//   bookmarks -> /bookmarks (members only)
//   posted    -> /mine (members only)
// Discourse items with no page here (unread, unseen, hot, top, categories,
// read, ...) are kept in the stored text, so a migrated value round-trips,
// and skipped when the chips are built.
export const TOP_MENU_MODULE = "top-menu";
export const TOP_MENU_ITEMS = Object.freeze(["latest", "new", "bookmarks", "posted"]);
export const MEMBER_ONLY_ITEMS = Object.freeze(["bookmarks", "posted"]);
export const HOMEPAGE_VIEWS = Object.freeze(["latest", "new"]);
const DEFAULT_ITEMS = Object.freeze(["latest", "new"]);
const ITEM_SHAPE = /^[a-z_]{1,20}$/;
const MAX_ITEMS = 20;

// cleanTopMenu(raw) -> the text to store: lowercase item names joined by
// "|", duplicates and junk dropped, at most 20.
export function cleanTopMenu(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const seen: string[] = [];
  for (const part of raw.toLowerCase().split("|")) {
    const item = part.trim();
    if (ITEM_SHAPE.test(item) && !seen.includes(item)) seen.push(item);
    if (seen.length === MAX_ITEMS) break;
  }
  return seen.join("|");
}

// topMenuItems(raw, signedIn) -> the chips to show, in order. Never empty:
// a menu with nothing this forum has falls back to Active + Newest.
export function topMenuItems(raw: unknown, signedIn: boolean): string[] {
  const known = cleanTopMenu(raw).split("|").filter((item) => TOP_MENU_ITEMS.includes(item));
  const shown = known.filter((item) => signedIn || !MEMBER_ONLY_ITEMS.includes(item));
  return shown.some((item) => HOMEPAGE_VIEWS.includes(item)) ? shown : [...DEFAULT_ITEMS, ...shown];
}

// homepageView(raw, homepage) -> "latest" or "new": default_homepage when it
// names a feed view, else the first feed view in top_menu, else Active.
// Like Discourse, a members-only choice never becomes the home page here.
export function homepageView(raw: unknown, homepage: unknown): string {
  if (typeof homepage === "string" && HOMEPAGE_VIEWS.includes(homepage)) return homepage;
  const first = cleanTopMenu(raw).split("|").find((item) => HOMEPAGE_VIEWS.includes(item));
  return first || "latest";
}
