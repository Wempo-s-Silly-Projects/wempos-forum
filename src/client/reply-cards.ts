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

// Reply cards added to a thread that's already on screen: older replies the
// reader asked for (routes/post.ts) and new ones that arrive over the live
// connection (live-replies.ts).
import { attachBookmarkReminders } from "./bookmark-reminders.ts";
import { attachEmojiReactions } from "./emoji-reactions.ts";
import { organizePostActions } from "./post-more.ts";
import { createPostCard } from "./render.ts";
import type { RenderPost } from "./render.ts";
import { anchorReplyCard } from "./reply-anchor.ts";
import { refreshReplyFilter } from "./reply-filter.ts";
import { attachSolvedControls } from "./solved.ts";
import { state } from "./state.ts";
import { stripReplyControls } from "./thread-lock.ts";
import { markThreadStarterReplies } from "./thread-starter.ts";
import { attachWikiControls } from "./wiki-posts.ts";

export interface RepliesPage {
  replies: RenderPost[];
  nextBefore?: unknown;
}

export function createReplyCards(document: Document, replies: readonly RenderPost[], postId: unknown): HTMLElement[] {
  return replies.map((reply) => {
    const card = createPostCard(reply, document, state.currentUser);
    anchorReplyCard(document, card, postId);
    organizePostActions(document, card);
    return card;
  });
}

// The extras every card gets, once the new ones are in the list.
export function finishReplyCards(document: Document, list: HTMLElement, cards: readonly HTMLElement[],
  replies: readonly RenderPost[], rootCard: HTMLElement | null): void {
  attachEmojiReactions(cards, document, state.currentUser).catch(() => {});
  attachWikiControls(cards, document).catch(() => {});
  attachBookmarkReminders(cards, document).catch(() => {});
  if (rootCard) attachSolvedControls(rootCard, list.children, document).catch(() => {});
  if (list.dataset.locked === "true") stripReplyControls(list);
  markThreadStarterReplies(document, list, replies, Number(list.dataset.starterId));
  refreshReplyFilter(list);
}
