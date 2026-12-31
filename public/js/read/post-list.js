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

// Lists of post cards, and the buttons under them for older ones.
import { api } from "../core/api.js";
import { emit } from "../core/bus.js";
import { el, heading, jumpTo } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { SIGN_IN_PATH } from "../core/nav.js";
import { moduleOptedIn } from "../core/site.js";
import { state } from "../core/state.js";
import { postCard } from "./post-card.js";

/** How many posts the server puts on a page. */
export const PAGE_SIZE = 20;
const SOLVED_AT_ONCE = 50;

export const solvedBadge = () => el("span", { class: "solved-badge", text: t("solved.badge") });

/** Marks the posts that have an answer (module "discourse-solved"). */
async function markSolved(cards) {
  if (!moduleOptedIn("discourse-solved")) return;
  for (let start = 0; start < cards.length; start += SOLVED_AT_ONCE) {
    const some = cards.slice(start, start + SOLVED_AT_ONCE);
    const { solved } = await api(`/api/solved?posts=${some.map((card) => card.dataset.postId).join(",")}`);
    const ids = new Set((solved ?? []).map(String));
    for (const card of some) if (ids.has(card.dataset.postId)) card.querySelector(".post-header").append(solvedBadge());
  }
}

/** The posts as cards, or a line that there are none. */
export function postList(posts, empty = t("render.noPosts")) {
  if (!posts.length) return el("p", { class: "empty-state", text: empty });
  const cards = posts.map((post) => postCard(post, { viewer: state.user }));
  // The list is fine without the badges.
  markSolved(cards).catch(() => {});
  return el("div", { class: "post-list" }, cards);
}

/** Puts older posts above the button that asked for them. */
export function addOlder(button, posts) {
  if (!posts.length) return;
  const list = postList(posts);
  button.before(list);
  emit("cards-drawn", list);
}

/** "load older posts". data says what comes next. */
export const olderButton = (label, data, action = "load-more") =>
  el("button", { type: "button", class: "button button-secondary", icon: "history", data: { action, ...data }, text: label });

/** The line under the last post. */
export const feedEnd = (root) => el("div", { class: "feed-end" },
  el("p", { class: "feed-end-text", role: "status", text: t("feed.endOfFeed") }),
  el("button", { type: "button", class: "button button-quiet feed-end-top", icon: "arrow-up", on: { click: () => jumpTo(root.querySelector("h1, h2")) }, text: t("feed.backToTop") }));

/** For a guest on a page that's about them: a heading, why, and the way in. */
export const signInPrompt = (title, text) => [heading(title, 2), el("p", { class: "muted", text }),
  el("a", { class: "button button-secondary", icon: "log-in", href: SIGN_IN_PATH, text: t("common.signIn") })];
