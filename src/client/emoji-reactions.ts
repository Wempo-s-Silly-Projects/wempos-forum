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

// Emoji reactions on posts and replies (Discourse-parity C5; the
// "discourse-reactions" module, api/post-emoji-reactions.ts). Under each card
// on the post page: one button per emoji in the admin's reaction set, with
// its count, pressed when it's yours (one pick per post; picking another
// switches, picking yours again removes it). An emoji dropped from the set
// still shows its count, but as plain text (frozen). The like button wears
// the main reaction (default ❤️) in place of the thumb; likes themselves are
// unchanged. One GET per batch of cards; textContent only.
import { api, fieldOf } from "./api.ts";
import type { ApiOptions } from "./api.ts";
import { t } from "./i18n.ts";
import { mainReaction, reactionSet, REACTIONS_MODULE } from "./reaction-set.ts";
import { siteModuleOptedIn } from "./site-modules.ts";
import { siteSetting } from "./site-settings.ts";

const ROUTE = "/api/post-reactions";
const BATCH = 50;

// count is missing when the server holds it back (Australian visitors get no
// feedback counts, api/core/feedback-counts.ts).
export interface ReactionCount {
  emoji: string;
  count?: number;
  mine?: boolean;
}

export interface ReactionRow {
  emoji: string;
  count: number;
  mine: boolean;
  frozen: boolean;
  // true when the server sent no numbers: the bar shows emoji only.
  hidden?: boolean;
}

interface ReactionsReply {
  reactions?: Readonly<Record<string, readonly ReactionCount[]>> | null;
}

type ReactionRequest = <T = unknown>(path: string, options?: ApiOptions) => Promise<T>;
type OnPick = ((emoji: string) => Promise<void>) | null;

interface AttachOptions {
  request?: ReactionRequest;
  enabled?: boolean;
  setRaw?: unknown;
  mainRaw?: unknown;
}

// A post card: an element carrying data-post-id.
const postIdOf = (card: unknown): string => {
  const id = fieldOf(fieldOf(card, "dataset"), "postId");
  return typeof id === "string" ? id : "";
};

const isPostCard = (card: unknown): card is HTMLElement =>
  postIdOf(card) !== "" && typeof fieldOf(card, "querySelector") === "function";

export const emojiReactionsOn = (doc: Document = globalThis.document): boolean => siteModuleOptedIn(REACTIONS_MODULE, doc);

// mergeCounts(set, counts) -> the set in order (with counts, 0 if none),
// then any frozen emoji that still have reactions.
// A tally with no count means the numbers were held back; the server only
// lists emoji somebody used, so a listed frozen emoji still has reactions.
export function mergeCounts(set: readonly string[], counts: readonly ReactionCount[] = []): ReactionRow[] {
  const byEmoji = new Map(counts.map((item) => [item.emoji, item]));
  const hidden = counts.some((item) => typeof item.count !== "number");
  const flag = hidden ? { hidden: true } : {};
  const rows: ReactionRow[] = set.map((emoji) => ({ emoji, count: byEmoji.get(emoji)?.count ?? 0, mine: Boolean(byEmoji.get(emoji)?.mine), frozen: false, ...flag }));
  for (const item of counts) {
    const used = hidden || (item.count ?? 0) > 0;
    if (!set.includes(item.emoji) && used) rows.push({ emoji: item.emoji, count: item.count ?? 0, mine: Boolean(item.mine), frozen: true, ...flag });
  }
  return rows;
}

// pick(rows, emoji) -> the rows after the viewer taps emoji: one pick per
// post, tapping your own pick removes it.
export function pick(rows: readonly ReactionRow[], emoji: string): ReactionRow[] {
  const current = rows.find((row) => row.mine)?.emoji ?? null;
  const removing = current === emoji;
  return rows.map((row) => {
    let count = row.count;
    if (row.emoji === current) count -= 1;
    if (row.emoji === emoji && !removing) count += 1;
    return { ...row, count: Math.max(0, count), mine: !removing && row.emoji === emoji };
  }).filter((row) => !row.frozen || row.count > 0 || row.hidden === true);
}

// Every locale writes the number as "({count})" or "（{count}）"
// (tests/feedback-counts.test.ts keeps it so), so the count-free label is the
// translated one with that bit cut out.
// A private-use character no translation contains.
const COUNT_MARK = "\uE000";
const COUNT_PART = /\s*[(（]\uE000[)）]/u;
export function reactionLabel(row: Readonly<ReactionRow>, translate: typeof t = t): string {
  const key = row.frozen ? "emojiReactions.frozen" : "emojiReactions.react";
  if (!row.hidden) return translate(key, { emoji: row.emoji, count: row.count });
  return translate(key, { emoji: row.emoji, count: COUNT_MARK }).replace(COUNT_PART, "").replaceAll(COUNT_MARK, "");
}

function drawBar(document: Document, bar: HTMLElement, rows: readonly ReactionRow[], onPick: OnPick): void {
  const items = rows.map((row) => {
    const label = reactionLabel(row);
    const text = row.emoji + (row.count && !row.hidden ? " " + row.count : "");
    if (row.frozen || !onPick) {
      const span = document.createElement("span");
      span.className = "emoji-reaction" + (row.frozen ? " emoji-reaction-frozen" : "");
      span.setAttribute("aria-label", label);
      span.setAttribute("title", label);
      span.textContent = text;
      return span;
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button button-quiet emoji-reaction" + (row.mine ? " reaction-active" : "");
    button.setAttribute("aria-label", label);
    button.setAttribute("title", label);
    button.setAttribute("aria-pressed", String(row.mine));
    button.textContent = text;
    button.addEventListener("click", () => onPick(row.emoji));
    return button;
  });
  bar.replaceChildren(...items);
}

// The like button wears the main reaction instead of the thumb icon.
function dressLikeButton(document: Document, card: HTMLElement, emoji: string): void {
  const like = card.querySelector<HTMLElement>('button[data-action="reaction"][data-value="like"]');
  if (!like || like.querySelector(".main-reaction")) return;
  const icon = like.querySelector("svg");
  const face = document.createElement("span");
  face.className = "main-reaction";
  face.setAttribute("aria-hidden", "true");
  face.textContent = emoji;
  if (icon) icon.replaceWith(face);
  else like.prepend(face);
}

function mountCard(document: Document, card: HTMLElement, rows: ReactionRow[], { request, signedIn }: { request: ReactionRequest; signedIn: boolean }): HTMLElement {
  const postId = postIdOf(card);
  const bar = document.createElement("div");
  bar.className = "emoji-reactions";
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", t("emojiReactions.label"));
  let current = rows;
  let busy = false;
  const onPick: OnPick = signedIn ? async (emoji: string) => {
    if (busy) return;
    busy = true;
    const before = current;
    const removing = before.find((row) => row.mine)?.emoji === emoji;
    current = pick(before, emoji);
    drawBar(document, bar, current, onPick);
    try {
      await request(ROUTE + "?post=" + encodeURIComponent(postId), removing ? { method: "DELETE" } : { method: "PUT", body: { emoji } });
    } catch {
      current = before;
      drawBar(document, bar, current, onPick);
    } finally {
      busy = false;
    }
  } : null;
  drawBar(document, bar, current, onPick);
  const actions = card.querySelector(".post-actions");
  if (actions?.after) actions.after(bar);
  else card.append(bar);
  return bar;
}

// attachEmojiReactions(cards, document, viewer, { request, enabled }) ->
// adds a reaction bar to each card (article[data-post-id]); resolves to the
// bars. Does nothing while the module is off or the set is empty and no
// post has reactions.
export async function attachEmojiReactions(cards: Iterable<unknown> | ArrayLike<unknown> | null | undefined, document: Document, viewer: unknown, {
  request = api, enabled = emojiReactionsOn(document),
  setRaw = siteSetting("discourse_reactions_enabled_reactions", document),
  mainRaw = siteSetting("discourse_reactions_reaction_for_like", document),
}: AttachOptions = {}): Promise<HTMLElement[]> {
  if (!enabled) return [];
  const list = Array.from(cards ?? []).filter(isPostCard).filter((card) => !card.querySelector(".emoji-reactions"));
  if (!list.length) return [];
  const set = reactionSet(setRaw);
  const main = mainReaction(mainRaw);
  const bars: HTMLElement[] = [];
  for (let start = 0; start < list.length; start += BATCH) {
    const chunk = list.slice(start, start + BATCH);
    const ids = chunk.map(postIdOf).join(",");
    const data = await request<ReactionsReply | null>(ROUTE + "?posts=" + encodeURIComponent(ids)).catch(() => null);
    if (!data) continue;
    for (const card of chunk) {
      dressLikeButton(document, card, main);
      const rows = mergeCounts(set, data.reactions?.[postIdOf(card)] ?? []);
      if (rows.length) bars.push(mountCard(document, card, rows, { request, signedIn: Boolean(viewer) }));
    }
  }
  return bars;
}
