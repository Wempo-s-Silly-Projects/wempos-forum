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

// The replies under a post: their cards, their own addresses (#reply-12), and
// what every new batch of them needs.
import { emit } from "../core/bus.js";
import { el, jumpTo, reducedMotion } from "../core/dom.js";
import { t, tn } from "../core/i18n.js";
import { chip } from "../core/people.js";
import { state } from "../core/state.js";
import { attachToCards } from "./card-extras.js";
import { postCard } from "./post-card.js";
import { showSolved } from "./thread-extras.js";
import { filterAgain } from "./thread-tools.js";

const LIT_MS = 2400;

export const cardId = (node) => (node.matches("article.post-card") ? Number(node.dataset.postId) : 0);
export const cardOf = (root, id) => root.querySelector(`article[data-post-id="${Number(id)}"]`);
export const listOf = (root, postId) => root.querySelector(`.replies-list[data-replies-for="${Number(postId)}"]`);

/** Cards for replies to this post. */
export const replyCards = (replies, postId) => replies.map((reply) => postCard(reply, { viewer: state.user, threadId: postId }));

/** A locked post takes no replies, so its reply buttons go too. */
export function dropReplyButtons(root) {
  for (const button of root.querySelectorAll("[data-action='reply-to'], [data-action='quote']")) button.remove();
}

/** "author" next to the name of whoever wrote the post. */
export function markStarter(root, replies, starterId) {
  for (const { id, author } of replies) {
    if (!starterId || Number(author?.id) !== Number(starterId)) continue;
    const row = cardOf(root, id)?.querySelector(".post-author");
    if (row && !row.querySelector(".role-badge-op")) row.append(chip("op", t("render.threadAuthor"), t("render.threadAuthorTitle")));
  }
}

/** The box around the replies. */
export const replyList = ({ postId, locked, starterId }) => el("div", {
  class: "post-list replies-list", data: { repliesFor: postId, locked: locked ? "true" : null, starterId },
});

/** Everything a list needs once new cards are in it. */
export function finishReplies(list, cards, replies, rootCard) {
  if (list.dataset.locked === "true") dropReplyButtons(list);
  markStarter(list, replies, list.dataset.starterId);
  attachToCards(cards);
  showSolved(rootCard, list);
  filterAgain(list);
}

// ---- Replies to a reply

export const repliesText = (count, open) => tn(open ? "post.hideReplies" : "post.showReplies", count);

export const subReplies = (parentId, replies) => el("div", { class: "sub-replies cascade-replies", data: { subRepliesFor: parentId } },
  replies.length ? replies.map((reply) => postCard(reply, { viewer: state.user })) : el("p", { class: "empty-state", text: t("render.noReplies") }));

export const subRepliesOf = (root, id) => root.querySelector(`[data-sub-replies-for="${Number(id)}"]`);

/** Fresh cards on the page, for whoever adds something to every card. */
export const announce = (root) => emit("cards-drawn", root);

// ---- #reply-12

export const repliesTo = (hash) => /^#reply-(\d{1,15})$/.exec(hash)?.[1] ?? null;

/** Goes to the reply in the address and lights it up for a moment. */
export function showLinkedReply(root) {
  const id = repliesTo(location.hash);
  const card = id && root.querySelector(`#reply-${id}`);
  if (!card || card.closest("[hidden], [data-filtered-out]")) return;
  jumpTo(card, "center");
  const lit = ["reply-target", ...(reducedMotion() ? [] : ["reply-target-fade"])];
  card.classList.add(...lit);
  setTimeout(() => card.classList.remove(...lit), LIT_MS);
}
