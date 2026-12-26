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

// The feed chips (Discourse's top_menu and default_homepage, "top-menu"
// module). Shared by the browser and the server's settings check.
//   latest -> Active, new -> Newest (?view=new),
//   bookmarks -> /bookmarks, posted -> /mine (both members only).
// Discourse items with no page here are kept in the stored text, so a
// migrated value round-trips, and skipped when the chips are drawn.

export const TOP_MENU_MODULE = "top-menu";
export const TOP_MENU_ITEMS = Object.freeze(["latest", "new", "bookmarks", "posted"]);
export const MEMBER_ONLY_ITEMS = Object.freeze(["bookmarks", "posted"]);
export const HOMEPAGE_VIEWS = Object.freeze(["latest", "new"]);
const DEFAULT_ITEMS = Object.freeze(["latest", "new"]);
const ITEM_SHAPE = /^[a-z_]{1,20}$/;
const MAX_ITEMS = 20;

/** The text to store: lowercase names joined by "|", no junk or repeats, at most 20. */
export function cleanTopMenu(raw) {
  if (typeof raw !== "string") return "";
  const seen = [];
  for (const part of raw.toLowerCase().split("|")) {
    const item = part.trim();
    if (ITEM_SHAPE.test(item) && !seen.includes(item)) seen.push(item);
    if (seen.length === MAX_ITEMS) break;
  }
  return seen.join("|");
}

/** The chips to show, in order. Never without a feed view. */
export function topMenuItems(raw, signedIn) {
  const known = cleanTopMenu(raw).split("|").filter((item) => TOP_MENU_ITEMS.includes(item));
  const shown = known.filter((item) => signedIn || !MEMBER_ONLY_ITEMS.includes(item));
  return shown.some((item) => HOMEPAGE_VIEWS.includes(item)) ? shown : [...DEFAULT_ITEMS, ...shown];
}

/** "latest" or "new": default_homepage if it's a feed view, else the first one in the menu. */
export function homepageView(raw, homepage) {
  if (typeof homepage === "string" && HOMEPAGE_VIEWS.includes(homepage)) return homepage;
  return cleanTopMenu(raw).split("|").find((item) => HOMEPAGE_VIEWS.includes(item)) || "latest";
}
