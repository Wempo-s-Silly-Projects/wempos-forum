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

// Bookmark reminders (Discourse-parity A29, module bookmark-reminders;
// api/bookmark-reminders.ts): on the post page, every card the member has
// saved gets a small "remind me" picker (later today, tomorrow morning, next
// week, or no reminder). The server sends a notification when it's time. All
// text goes in with textContent.
import { api } from "./api.ts";
import { t } from "./i18n.ts";
import { siteModuleOptedIn } from "./site-modules.ts";

export const BOOKMARK_REMINDERS_MODULE = "bookmark-reminders";
export const BOOKMARK_REMINDERS_ROUTE = "/api/bookmark-reminders";
export const REMINDER_LIST_CHUNK = 50;
export const REMINDER_PRESETS = Object.freeze(["later", "tomorrow", "nextWeek"] as const);
export type ReminderPreset = (typeof REMINDER_PRESETS)[number];
export type ReminderState = Map<number, string>;
export type ReminderRequest = (path: string, init?: { method?: string; body?: unknown }) => Promise<unknown>;
type ReminderCard = HTMLElement & { reminderUi?: Element[]; reminderStatus?: HTMLElement };

const HOUR_MS = 60 * 60 * 1000;
const LATER_TODAY_MS = 3 * HOUR_MS;
const MORNING_HOUR = 9;
const WEEK_DAYS = 7;
const CLEAR = "clear";

const text = (key: string): string => String(t(key, undefined));
const defaultRequest: ReminderRequest = (path, init) => api(path, init);

export const remindersOn = (doc: Document): boolean => Boolean(siteModuleOptedIn(BOOKMARK_REMINDERS_MODULE, doc));

const isPreset = (value: string): value is ReminderPreset => (REMINDER_PRESETS as readonly string[]).includes(value);

// presetTime(kind, nowMs) -> unix seconds, in the member's own time zone.
export function presetTime(kind: ReminderPreset, nowMs: number): number {
  if (kind === "later") return Math.floor((nowMs + LATER_TODAY_MS) / 1000);
  const when = new Date(nowMs);
  when.setDate(when.getDate() + (kind === "tomorrow" ? 1 : WEEK_DAYS));
  when.setHours(MORNING_HOUR, 0, 0, 0);
  return Math.floor(when.getTime() / 1000);
}

export function readReminderState(data: unknown): ReminderState {
  const raw = (data as { reminders?: unknown } | null)?.reminders;
  const state: ReminderState = new Map();
  if (!raw || typeof raw !== "object") return state;
  for (const [key, value] of Object.entries(raw)) {
    const id = Number(key);
    if (Number.isSafeInteger(id) && id > 0 && typeof value === "string" && !Number.isNaN(Date.parse(value))) state.set(id, value);
  }
  return state;
}

const isCard = (node: unknown): node is ReminderCard => Boolean((node as HTMLElement | null)?.dataset?.postId);
const isSaved = (card: HTMLElement): boolean => card.querySelector<HTMLElement>(".bookmark-toggle")?.dataset.bookmarked === "1";
const actionsOf = (card: HTMLElement): HTMLElement => card.querySelector<HTMLElement>(".post-actions") ?? card;

function track<T extends Element>(card: ReminderCard, node: T): T {
  (card.reminderUi ??= []).push(node);
  return node;
}
function clearUi(card: ReminderCard): void {
  for (const node of card.reminderUi ?? []) node.remove();
  card.reminderUi = [];
}

function statusOf(card: ReminderCard, doc: Document): HTMLElement {
  if (!card.reminderStatus) {
    const status = doc.createElement("p");
    status.className = "bookmark-reminder-status";
    status.setAttribute("role", "status");
    card.append(status);
    card.reminderStatus = status;
  }
  return card.reminderStatus;
}

export function reminderLine(isoTime: string, doc: Document): string {
  const when = new Date(isoTime).toLocaleString(doc.documentElement?.lang || undefined, { dateStyle: "medium", timeStyle: "short" });
  return String(t("bookmarkReminder.set", { when }));
}

function option(doc: Document, value: string, label: string): HTMLOptionElement {
  const node = doc.createElement("option");
  node.value = value;
  node.textContent = label;
  return node;
}

export function paintReminders(
  cards: readonly ReminderCard[], doc: Document, state: ReminderState,
  { request = defaultRequest, now = () => Date.now() }: { request?: ReminderRequest; now?: () => number } = {},
): void {
  for (const card of cards) {
    clearUi(card);
    const id = Number(card.dataset.postId);
    const current = state.get(id);
    const picker = track(card, doc.createElement("select"));
    picker.className = "bookmark-reminder";
    picker.setAttribute("aria-label", text("bookmarkReminder.label"));
    picker.append(option(doc, "", text("bookmarkReminder.placeholder")));
    for (const preset of REMINDER_PRESETS) picker.append(option(doc, preset, text("bookmarkReminder." + preset)));
    if (current) picker.append(option(doc, CLEAR, text("bookmarkReminder.clear")));
    picker.addEventListener("change", async () => {
      const choice = picker.value;
      if (choice !== CLEAR && !isPreset(choice)) return;
      picker.disabled = true;
      const status = statusOf(card, doc);
      try {
        const route = BOOKMARK_REMINDERS_ROUTE + "?post=" + id;
        if (choice === CLEAR) {
          await request(route, { method: "DELETE" });
          state.delete(id);
        } else {
          const saved = (await request(route, { method: "PUT", body: { at: presetTime(choice, now()) } })) as { at?: unknown } | null;
          if (typeof saved?.at === "string") state.set(id, saved.at);
        }
        paintReminders([card], doc, state, { request, now });
        const next = state.get(id);
        status.textContent = next ? reminderLine(next, doc) : text("bookmarkReminder.cleared");
      } catch {
        picker.disabled = false;
        picker.value = "";
        status.textContent = text("bookmarkReminder.failed");
      }
    });
    actionsOf(card).append(picker);
    if (current) statusOf(card, doc).textContent = reminderLine(current, doc);
  }
}

// The post page: one read per 50 saved cards, then paint. Resolves to the
// state, or null when the module is off or nothing on the page is saved.
export async function attachBookmarkReminders(
  nodes: Iterable<unknown> | ArrayLike<unknown> | null | undefined, doc: Document,
  { request = defaultRequest }: { request?: ReminderRequest } = {},
): Promise<ReminderState | null> {
  if (!remindersOn(doc)) return null;
  const cards = Array.from(nodes ?? []).filter(isCard).filter(isSaved);
  if (!cards.length) return null;
  const state: ReminderState = new Map();
  for (let start = 0; start < cards.length; start += REMINDER_LIST_CHUNK) {
    const chunk = cards.slice(start, start + REMINDER_LIST_CHUNK);
    const part = readReminderState(await request(BOOKMARK_REMINDERS_ROUTE + "?posts=" + chunk.map((card) => card.dataset.postId).join(",")));
    for (const [id, at] of part) state.set(id, at);
  }
  paintReminders(cards, doc, state, { request });
  return state;
}
