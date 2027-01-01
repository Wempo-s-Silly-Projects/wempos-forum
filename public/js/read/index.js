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

// Reading: home, the boards, a post with its replies, search, and the lists
// and text pages. Everything here is fetched when a page needs it.
import { on } from "../core/bus.js";
import { state } from "../core/state.js";
import { moduleOptedIn, readyPagesOn } from "../core/site.js";

const cards = (name) => document.querySelectorAll(`article[data-post-id="${Number(name)}"]`);

/** Fills a spot on somebody else's page. */
const PLACES = {
  "quote-card": async (box, message) => {
    const { quoteCardButton } = await import("./quote-button.js");
    box.append(...[quoteCardButton(message, state.user)].filter(Boolean));
  },
  "auto-translate-setting": async (box) => {
    const { translateSetting } = await import("./translate.js");
    box.append(...[translateSetting()].filter(Boolean));
  },
  rewind: async (box) => {
    if (!moduleOptedIn("discourse-rewind")) return;
    const { showYear } = await import("./rewind.js");
    await showYear(box);
  },
};
const failed = (error) => console.error("Reading:", error);

function onStart() {
  // A spot that stays empty is no reason to break the page around it.
  on("place", (name, box, extra) => { if (Object.hasOwn(PLACES, name)) PLACES[name](box, extra).catch(failed); });
  // Ticking a box in a list changes the post, and the editor starts from this.
  on("post-text", (postId, body) => { for (const card of cards(postId)) card.postBody = body; });
  const input = document.querySelector("#search-query");
  if (input) import("./recent-searches.js").then(({ offerRecentSearches }) => offerRecentSearches(input)).catch(failed);
  if (input && readyPagesOn()) input.addEventListener("focus", () => { import("./search.js").then(({ warmSearch }) => warmSearch()).catch(failed); }, { once: true });
  if (navigator.modelContext) import("./webmcp.js").then(({ offerTools }) => offerTools(navigator.modelContext)).catch(failed);
}

const onSession = (user) => { import("./translate.js").then(({ followAccount }) => followAccount(user)).catch(failed); };

/** What this browser kept with a member's name on it. */
async function onSignOut() {
  const [{ forgetSearches }, { forgetOutline, forgetSeen }, { forgetShare }] = await Promise.all([
    import("./recent-searches.js"), import("./thread-tools.js"), import("./share.js"),
  ]);
  for (const forget of [forgetSearches, forgetOutline, forgetSeen, forgetShare]) forget();
}

/** "more" on a post stays open when a button in it draws the page again. */
const beforeAction = (button) => button.closest(".thread-more-panel") && (() => { import("./root-card.js").then(({ backToMore }) => backToMore(button)).catch(failed); });

export default {
  modules: [
    [() => import("./feed.js"), { pages: ["home", "category", "mine"], actions: ["load-more"] }],
    [() => import("./post.js"), {
      pages: ["post"], forms: ["thread-slowmode", "thread-tags"],
      actions: ["load-older-replies", "reply-to", "expand-sub-replies", "poll-vote", "poll-unvote", "poll-close", "poll-deadline"],
    }],
    [() => import("./card-actions.js"), {
      actions: ["reaction", "toggle-bookmark", "toggle-subscribe", "toggle-thread-mute", "pin-clear", "featured-link-edit", "suggestion-status", "delete-post", "edit-history"],
    }],
    [() => import("./saved.js"), { pages: ["bookmarks"], actions: ["load-more-bookmarks", "folder-create", "folder-rename", "folder-delete", "folder-remove-item"] }],
    // Side by side: one after the other costs a slow phone a whole trip more.
    [() => Promise.all([import("./search.js"), import("./search-views.js")]).then(([page]) => page), { pages: ["search", "full-search"], forms: ["site-search"] }],
    [() => import("./lists.js"), {
      pages: ["users", "filter", "top", "leaderboard", "tags", "tag"], actions: ["load-more-tag"], forms: ["user-directory-search", "list-filter"],
    }],
    [() => import("./pages.js"), { pages: ["rules", "about", "published-page", "mcp-setup", "terms", "privacy", "copyright"] }],
    [() => import("./take-it-down.js"), { pages: ["take-it-down"], forms: ["take-it-down"] }],
  ],
  onStart, onSession, onSignOut, beforeAction,
};
