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

// Posts from other fediverse servers (module "fediverse"), under a post and at
// the end of a board. Always plain text, and always marked as from outside.
import { api } from "../core/api.js";
import { el, heading } from "../core/dom.js";
import { currentLocale, t, tn } from "../core/i18n.js";
import { isStaff } from "../core/state.js";

const REL = "noopener noreferrer nofollow ugc";
const time = (when) => el("time", { datetime: when, text: new Date(when).toLocaleString(currentLocale()) });

/** One outside post. Admins can take it away right here. */
export function outsideCard(post, user) {
  const said = el("span", { class: "muted", role: "status" });
  const card = el("article", { class: "outside-post" });
  const hide = isStaff(user) && el("button", { type: "button", class: "button button-quiet outside-hide", icon: "eye-off", text: t("outside.hide"), on: { click: async ({ currentTarget }) => {
    currentTarget.disabled = true;
    try {
      await api(`/api/admin/fediverse/remote-posts/${post.id}/hide`, { method: "POST" });
      card.replaceChildren(el("p", { class: "muted", role: "status", text: t("outside.hidden") }));
    } catch {
      currentTarget.disabled = false;
      said.textContent = t("outside.failed");
    }
  } } });
  card.append(...[
    el("p", { class: "outside-by" }, el("strong", { text: post.actor.name }), ` @${post.actor.handle} \u00b7 `, time(post.createdAt)),
    post.title && el("p", { class: "outside-title", text: post.title }),
    el("p", { class: "outside-text", text: post.text }),
    el("p", { class: "outside-links" }, el("a", { href: post.apId, target: "_blank", rel: REL, icon: "open", text: t("outside.original") }), hide, said),
  ].filter(Boolean));
  return card;
}

const section = (...parts) => el("section", { class: "outside-posts" }, heading({ icon: "globe", text: t("outside.title") }, 2), ...parts);

/** The outside replies under a post, or nothing when there are none. */
export async function outsideReplies(postId, user, signal) {
  const { items, likes } = await api(`/api/posts/${postId}/fediverse-replies`, { signal });
  if (!items.length && !likes) return [];
  return [section(likes > 0 && el("p", { class: "muted", text: tn("outside.likes", likes) }), items.map((post) => outsideCard(post, user)))];
}

// The answers come when somebody opens them.
function answers(post, user) {
  const box = el("details", { class: "outside-answers" }, el("summary", { icon: "message-circle", text: tn("outside.replies", post.replies) }));
  let asked = false;
  box.addEventListener("toggle", async () => {
    if (!box.open || asked) return;
    asked = true;
    try {
      const { replies } = await api(`/api/fediverse/remote-posts/${post.id}`);
      box.append(...replies.map((reply) => outsideCard(reply, user)));
    } catch {
      asked = false;
      box.open = false;
    }
  });
  return box;
}

/** What people on other servers posted in a board. */
export async function outsideThreads(board, user, signal) {
  const { items } = await api(`/api/fediverse/boards/${board}`, { signal });
  if (!items.length) return [];
  return [section(items.map((post) => {
    const card = outsideCard(post, user);
    if (post.replies > 0) card.append(answers(post, user));
    return card;
  }))];
}
