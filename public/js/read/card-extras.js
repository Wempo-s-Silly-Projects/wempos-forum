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

// What some forums add to the cards on a post's page: emoji reactions, posts
// anybody can edit, and reminders for saved posts. Each is a switch of the
// owner's, and asks the server for a whole batch of cards at once.
import { api } from "../core/api.js";
import { deliver } from "../core/deliver.js";
import { el, setMessage } from "../core/dom.js";
import { currentLocale, t } from "../core/i18n.js";
import { moduleOptedIn, setting } from "../core/site.js";
import { state } from "../core/state.js";
import { mainReaction, reactionSet } from "../shared/reaction-set.js";

const AT_ONCE = 50;

const idOf = (card) => Number(card.dataset.postId);
export const rowOf = (card) => card.querySelector(":scope > .post-actions");
export const headerOf = (card) => card.querySelector(":scope > .post-header");
export const drop = (card, selector) => { for (const node of card.querySelectorAll(selector)) node.remove(); };

/** The line on a card that says how something went. */
export function say(card, name, text) {
  let line = card.querySelector(`:scope > .${name}`);
  if (!line) {
    line = el("p", { class: name, role: "status" });
    card.append(line);
  }
  line.textContent = text;
}

/** Asks about the cards in batches; show(some, answer) for each. */
export async function askAbout(path, cards, show) {
  for (let start = 0; start < cards.length; start += AT_ONCE) {
    const some = cards.slice(start, start + AT_ONCE);
    show(some, await api(`${path}?posts=${some.map(idOf).join(",")}`));
  }
}

// ---- Emoji reactions (module "discourse-reactions")

/** The set the owner picked, plus what people used before it changed. */
export function reactionRows(set, counts = []) {
  // A count that may not be shown isn't in the answer.
  const hidden = counts.some(({ count }) => count === undefined);
  const old = counts.filter(({ emoji, count }) => !set.includes(emoji) && (hidden || count > 0));
  return [...set.map((emoji) => ({ emoji, ...counts.find((item) => item.emoji === emoji) })), ...old.map((item) => ({ ...item, frozen: true }))]
    .map(({ emoji, count = 0, mine = false, frozen = false }) => ({ emoji, count, mine: Boolean(mine), frozen, hidden }));
}

/** The rows after a click: one emoji per member, and the same one again takes it back. */
export function afterPick(rows, emoji) {
  const before = rows.find(({ mine }) => mine)?.emoji;
  const now = before === emoji ? null : emoji;
  return rows.map((row) => ({ ...row, mine: row.emoji === now, count: Math.max(0, row.count + Number(row.emoji === now) - Number(row.emoji === before)) }))
    .filter(({ frozen, hidden, count }) => !frozen || hidden || count > 0);
}

const COUNT_SPOT = "\uE000";
/** What it's called for a screen reader. Without a count the text loses its brackets. */
export function reactionLabel({ emoji, count, frozen, hidden }) {
  const text = (shown) => t(frozen ? "emojiReactions.frozen" : "emojiReactions.react", { emoji, count: shown });
  return hidden ? text(COUNT_SPOT).replace(/\s*[(（]\uE000[)）]/u, "").replaceAll(COUNT_SPOT, "") : text(count);
}

function reactionBar(postId, first) {
  const bar = el("div", { class: "emoji-reactions", role: "group", "aria-label": t("emojiReactions.label") });
  let rows = first;
  let busy = false;
  async function pick(emoji) {
    if (busy) return;
    busy = true;
    const before = rows;
    const again = before.some((row) => row.mine && row.emoji === emoji);
    paint(afterPick(before, emoji));
    try {
      await deliver({ kind: "set", slot: "emoji", target: postId, threadId: state.page.id ?? null, path: "/api/post-reactions?post={post}", ...(again ? { method: "DELETE" } : { method: "PUT", data: { emoji } }) });
    } catch (error) {
      paint(before);
      setMessage(error.message, true);
    }
    busy = false;
  }
  const item = (row) => {
    const label = reactionLabel(row);
    const text = row.count && !row.hidden ? `${row.emoji} ${row.count}` : row.emoji;
    if (row.frozen || !state.user) return el("span", { class: `emoji-reaction${row.frozen ? " emoji-reaction-frozen" : ""}`, "aria-label": label, title: label, text });
    return el("button", {
      type: "button", class: `button button-quiet emoji-reaction${row.mine ? " reaction-active" : ""}`, "aria-label": label, title: label,
      "aria-pressed": String(row.mine), on: { click: () => pick(row.emoji) }, text,
    });
  };
  function paint(next) {
    rows = next;
    const at = [...bar.children].indexOf(document.activeElement);
    bar.replaceChildren(...rows.map(item));
    // The keyboard stays where it was.
    if (at >= 0) bar.children[at]?.focus();
  }
  paint(first);
  return bar;
}

const reactions = (cards) => askAbout("/api/post-reactions", cards, (some, { reactions: counts }) => {
  const set = reactionSet(setting("discourse_reactions_enabled_reactions"));
  const face = mainReaction(setting("discourse_reactions_reaction_for_like"));
  for (const card of some) {
    // The like button wears the main emoji.
    rowOf(card).querySelector("[data-action='reaction'][data-value='like'] svg")
      ?.replaceWith(el("span", { class: "main-reaction", "aria-hidden": "true", text: face }));
    const rows = reactionRows(set, counts?.[idOf(card)]);
    if (rows.length) rowOf(card).after(reactionBar(idOf(card), rows));
  }
});

// ---- Posts anybody can edit (module "wiki-posts")

const WIKI = "/api/wiki-posts";

function paintWiki(card, { wiki, canEdit, canToggle }) {
  const id = idOf(card);
  const isWiki = wiki.includes(id);
  drop(card, ".wiki-badge, .wiki-edit, .wiki-toggle");
  if (isWiki) headerOf(card).append(el("span", { class: "wiki-badge", text: t("wiki.badge") }));
  if (isWiki && canEdit.includes(id)) {
    rowOf(card).append(el("button", { type: "button", class: "button button-quiet wiki-edit", icon: "pen", data: { action: "edit-post", postId: id }, text: t("wiki.edit") }));
  }
  if (!canToggle.includes(id)) return;
  const change = async ({ currentTarget: button }) => {
    button.disabled = true;
    try {
      await api(`${WIKI}?post=${id}`, { method: isWiki ? "DELETE" : "PUT" });
      const now = await api(`${WIKI}?posts=${id}`);
      paintWiki(card, now);
      say(card, "wiki-status", t(now.wiki.includes(id) ? "wiki.saved" : "wiki.cleared"));
    } catch {
      button.disabled = false;
      say(card, "wiki-status", t("wiki.failed"));
    }
  };
  rowOf(card).append(el("button", { type: "button", class: "button button-quiet wiki-toggle", icon: "users", on: { click: change }, text: t(isWiki ? "wiki.unmake" : "wiki.make") }));
}

const wikis = (cards) => askAbout(WIKI, cards, (some, answer) => { for (const card of some) paintWiki(card, answer); });

// ---- Reminders for saved posts (module "bookmark-reminders")

const REMINDERS = "/api/bookmark-reminders";
const LATER_MS = 3 * 3_600_000;
const MORNING = 9;
const DAYS = { tomorrow: 1, nextWeek: 7 };

/** "later" is in three hours; the others are at nine in the morning. In seconds. */
export function reminderTime(choice, now = Date.now()) {
  if (choice === "later") return Math.floor((now + LATER_MS) / 1000);
  const when = new Date(now);
  when.setDate(when.getDate() + DAYS[choice]);
  return Math.floor(when.setHours(MORNING, 0, 0, 0) / 1000);
}

const reminderText = (at) => t("bookmarkReminder.set", { when: new Date(at).toLocaleString(currentLocale(), { dateStyle: "medium", timeStyle: "short" }) });

function paintReminder(card, at) {
  drop(card, ".bookmark-reminder");
  const options = ["later", "tomorrow", "nextWeek", ...(at ? ["clear"] : [])];
  const change = async ({ currentTarget: picker }) => {
    const choice = picker.value;
    if (!choice) return;
    picker.disabled = true;
    try {
      const saved = await api(`${REMINDERS}?post=${idOf(card)}`, choice === "clear" ? { method: "DELETE" } : { method: "PUT", body: { at: reminderTime(choice) } });
      paintReminder(card, saved.at);
      say(card, "bookmark-reminder-status", saved.at ? reminderText(saved.at) : t("bookmarkReminder.cleared"));
    } catch {
      picker.disabled = false;
      picker.value = "";
      say(card, "bookmark-reminder-status", t("bookmarkReminder.failed"));
    }
  };
  rowOf(card).append(el("select", { class: "bookmark-reminder", "aria-label": t("bookmarkReminder.label"), on: { change } },
    el("option", { value: "", text: t("bookmarkReminder.placeholder") }),
    options.map((value) => el("option", { value, text: t(`bookmarkReminder.${value}`) }))));
  if (at) say(card, "bookmark-reminder-status", reminderText(at));
}

const isSaved = (card) => card.querySelector(".bookmark-toggle")?.dataset.bookmarked === "1";
const reminders = (cards) => askAbout(REMINDERS, cards.filter(isSaved), (some, { reminders: set }) => {
  for (const card of some) paintReminder(card, set[idOf(card)] ?? null);
});

/** Adds what's switched on. The cards are fine without it, so nobody waits and nothing is said when it fails. */
export function attachToCards(cards) {
  const parts = [["discourse-reactions", reactions], ["wiki-posts", wikis], ["bookmark-reminders", reminders]];
  for (const [module, attach] of parts) if (moduleOptedIn(module)) attach(cards).catch(() => {});
}
