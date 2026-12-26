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

// What a member sees with no signal (perf wave 2026-12): a saved thread, the
// list of threads saved on this device, and replies still waiting in the
// outbox. Used by the app when a thread fails to load offline (it passes the
// real post card from render.ts) and by the offline reader page, which can't
// load render.ts (its imports expect index.html) and draws plainCard instead.
// No dom.ts / render.ts imports here for that reason.
import { currentLocale, t } from "./i18n.ts";
import { formatPostTime } from "./reltime.ts";
import { maskSpoilers } from "./markdown.ts";
import type { OutboxItem, SavedPost, SavedThread } from "./offline-store.ts";

type Discard = (item: OutboxItem) => void;
export type DrawCard = (post: SavedPost, doc: Document) => HTMLElement;

function node<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className = "", text: string | null = null): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (text !== null) element.textContent = text;
  return element;
}

const fieldOf = (value: unknown, key: string): unknown =>
  typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;

const postTime = (value: unknown): string =>
  typeof value === "number" || typeof value === "string" ? formatPostTime(value, { locale: currentLocale() }) : "";

/** The reader page's card: who, when, and the text with spoilers masked. */
export const plainCard: DrawCard = (post, doc) => {
  const card = node(doc, "article", "post-card");
  const name = fieldOf(post.author, "displayName") ?? fieldOf(post.author, "username");
  const createdAt = fieldOf(post, "createdAt") ?? fieldOf(post, "created_at");
  const when = postTime(typeof createdAt === "number" && createdAt < 1e12 ? createdAt * 1000 : createdAt);
  card.append(node(doc, "p", "post-meta", [typeof name === "string" ? name : "", when].filter(Boolean).join(" · ")));
  const body = node(doc, "div", "post-body");
  for (const paragraph of maskSpoilers(String(post.body ?? "")).split(/\n{2,}/)) {
    if (paragraph.trim()) body.append(node(doc, "p", "", paragraph));
  }
  card.append(body);
  return card;
};

export function createPendingReplies(doc: Document, items: readonly OutboxItem[], onDiscard: Discard | null = null): HTMLElement | null {
  if (items.length === 0) return null;
  const list = node(doc, "div", "post-list pending-replies");
  for (const item of items) {
    const card = node(doc, "article", "post-card pending-reply");
    card.dataset.outboxKey = item.key;
    const status = node(doc, "p", item.state === "failed" ? "pending-reply-status is-failed" : "pending-reply-status",
      item.state === "failed" ? t("offline.sendFailed", { reason: item.error || "" }) : t("offline.waitingToSend"));
    status.setAttribute("role", "status");
    card.append(node(doc, "p", "post-meta", t("offline.yourReply")), node(doc, "p", "post-body pending-reply-body", item.body), status);
    if (item.state === "failed" && onDiscard) {
      const discard = node(doc, "button", "button button-secondary", t("offline.discard"));
      discard.type = "button";
      discard.addEventListener("click", () => onDiscard(item));
      card.append(discard);
    }
    list.append(card);
  }
  return list;
}

export function renderSavedThread(
  main: HTMLElement, saved: SavedThread, drawCard: DrawCard,
  pending: readonly OutboxItem[], onDiscard: Discard | null = null,
): void {
  const doc = main.ownerDocument;
  main.replaceChildren(
    node(doc, "h1", "page-heading", t("post.conversationTitle")),
    node(doc, "p", "offline-note", t("offline.savedCopyNote", { time: postTime(saved.savedAt) })),
    drawCard(saved.post, doc),
    node(doc, "h2", "", t("post.repliesTitle")),
  );
  if (saved.post.replies.length) {
    const list = node(doc, "div", "post-list replies-list");
    for (const reply of saved.post.replies) list.append(drawCard(reply, doc));
    main.append(list);
  } else if (pending.length === 0) {
    main.append(node(doc, "p", "empty-state", t("post.noReplies")));
  }
  const waiting = createPendingReplies(doc, pending, onDiscard);
  if (waiting) main.append(waiting);
}

const threadTitle = (thread: SavedThread): string =>
  maskSpoilers(String(thread.post.body ?? "")).split("\n").map((line) => line.replace(/^[#>\s*-]+/, "").trim()).find(Boolean)?.slice(0, 120)
  || t("offline.untitled");

export function renderSavedList(main: HTMLElement, threads: readonly SavedThread[], { missingId = null }: { missingId?: unknown } = {}): void {
  const doc = main.ownerDocument;
  main.replaceChildren(node(doc, "h1", "page-heading", t("offline.savedListTitle")));
  if (missingId !== null) main.append(node(doc, "p", "offline-note", t("offline.notSaved")));
  if (threads.length === 0) {
    main.append(node(doc, "p", "empty-state", t("offline.savedListEmpty")));
    return;
  }
  main.append(node(doc, "p", "offline-note", t("offline.savedListIntro")));
  const list = node(doc, "ul", "saved-threads");
  for (const thread of threads) {
    const item = doc.createElement("li");
    const link = node(doc, "a", "", threadTitle(thread));
    link.href = "/posts/" + String(thread.id);
    item.append(link, node(doc, "span", "post-meta", " · " + postTime(thread.savedAt)));
    list.append(item);
  }
  main.append(list);
}
