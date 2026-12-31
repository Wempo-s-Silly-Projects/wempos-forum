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

// What a member sees without a line. The forum itself draws with its own post
// cards; the offline page (reader.js) has plain ones.
import { el, heading } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { timeAgo } from "../core/time.js";
import { maskSpoilers } from "../shared/markdown-core.js";

const MOST_TITLE = 120;
const note = (text) => el("p", { class: "offline-note", text });
const empty = (text) => el("p", { class: "empty-state", text });

/** Who, when, and the text. Spoilers stay covered: nothing here can open them. */
export const plainCard = ({ author, body, createdAt }) => el("article", { class: "post-card" },
  el("p", { class: "post-meta", text: [author?.username, timeAgo(createdAt)].filter(Boolean).join(" · ") }),
  el("div", { class: "post-body" }, maskSpoilers(body).split(/\n{2,}/).filter((part) => part.trim()).map((text) => el("p", { text }))));

/** A saved post with its replies; card(post) draws one. */
export const savedPost = ({ post, savedAt }, card) => [
  heading({ icon: "messages-square", text: t("post.conversationTitle") }), note(t("offline.savedCopyNote", { time: timeAgo(savedAt) })), card(post), heading({ icon: "messages-square", text: t("post.repliesTitle") }, 2),
  post.replies.length ? el("div", { class: "post-list replies-list" }, post.replies.map(card)) : empty(t("post.noReplies")),
];

/** The first line with something in it, without its markup. */
export function titleOf({ body }) {
  const lines = maskSpoilers(body).split("\n").map((line) => line.replace(/^[#>\s*-]+/, "").trim());
  return lines.find(Boolean)?.slice(0, MOST_TITLE) ?? t("offline.untitled");
}

/** Everything saved here. isMissing: the post they asked for isn't among it. */
export const savedList = (threads, { isMissing }) => [
  heading({ icon: "newspaper", text: t("offline.savedListTitle") }), ...(isMissing ? [note(t("offline.notSaved"))] : []),
  ...(threads.length ? [
    note(t("offline.savedListIntro")),
    el("ul", { class: "saved-threads" }, threads.map(({ id, post, savedAt }) =>
      el("li", {}, el("a", { href: `/posts/${id}`, text: titleOf(post) }), el("span", { class: "post-meta", text: ` · ${timeAgo(savedAt)}` })))),
  ] : [empty(t("offline.savedListEmpty"))]),
];

/** Replies that wait. A refused one says why, and can go. */
export function waitingCards(items, onDiscard) {
  if (!items.length) return [];
  return [el("div", { class: "post-list pending-replies" }, items.map((item) => {
    const isRefused = item.state === "failed";
    return el("article", { class: "post-card pending-reply", data: { outboxKey: item.key } },
      el("p", { class: "post-meta", text: t("offline.yourReply") }),
      el("p", { class: "post-body pending-reply-body", text: item.body }),
      el("p", {
        class: `pending-reply-status${isRefused ? " is-failed" : ""}`, role: "status",
        text: isRefused ? t("offline.sendFailed", { reason: item.error }) : t("offline.waitingToSend"),
      }),
      isRefused && el("button", { type: "button", class: "button button-secondary", icon: "trash", text: t("offline.discard"), on: { click: () => onDiscard(item) } }));
  }))];
}
