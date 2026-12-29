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

// The notification bell in the header, and the way in to the page's list
// (notification-list.ts). All DOM building is textContent-based.
import { t } from "./i18n.ts";
import { createIcon } from "./icons.ts";
import { applyTabUnread, pageStorage } from "./tab-unread.ts";
import { EVENTS, bus } from "./event-bus.ts";

const SPOILER_MARK = "||";

// A row of GET /api/me/notifications, untrusted until read field by field.
export interface NotificationRow {
  id?: unknown;
  targetPostId?: unknown;
  read?: unknown;
  label?: unknown;
  postPreview?: unknown;
  createdAt?: unknown;
}

export interface NotificationGroup {
  ids: number[];
  count: number;
  read: boolean;
  targetPostId: number | null;
  preview: string;
  first: NotificationRow;
}

export interface NotificationView {
  id: number;
  targetPostId: number | null;
  read: boolean;
  href: string | null;
  createdAt: string | null;
  label: string;
}

// v4.21: previews pass through maskSpoilers (the v4.20 law). The server cuts
// bodies at 80 chars, which can leave a spoiler's opener without its closer
// ("the twist: ||he di") — maskSpoilers cannot pair that, so anything from a
// leftover "||" on is dropped behind an ellipsis.
export const notificationPreview = (raw: unknown): string => {
  const masked = maskSpoilers(String(raw ?? ""));
  const open = masked.indexOf(SPOILER_MARK);
  if (open === -1) return masked;
  return masked.slice(0, open).trim() + "…";
};

// v4.21: label-less reply notifications that share a thread fold into one
// row, sitting where the newest of them sat. Labelled rows (mentions, appeal
// outcomes, chat pings) and post-less rows stay their own items. Pure.
export const groupNotifications = (items: readonly NotificationRow[] | null | undefined): NotificationGroup[] => {
  const groups: NotificationGroup[] = [];
  const byThread = new Map<number, NotificationGroup>();
  for (const entry of items ?? []) {
    const target = Number(entry?.targetPostId);
    const groupable = !entry?.label && target > 0;
    const existing = groupable ? byThread.get(target) : null;
    if (existing) {
      existing.ids.push(Number(entry.id));
      existing.count += 1;
      existing.read = existing.read && Boolean(entry.read);
      continue;
    }
    const group: NotificationGroup = {
      ids: [Number(entry?.id)],
      count: 1,
      read: Boolean(entry?.read),
      targetPostId: target > 0 ? target : null,
      preview: String(entry?.postPreview ?? ""),
      first: entry,
    };
    if (groupable) byThread.set(target, group);
    groups.push(group);
  }
  return groups;
};

// v5.39.0: a followed member's new thread is stored as "New thread from <name>"
// (api/follows.ts) and painted in the viewer's language.
const FOLLOW_THREAD_PREFIX = "New thread from ";

export { notificationPreview, groupNotifications, notificationItemView, renderNotificationsPage } from "./notification-list.ts";
export type { NotificationRow, NotificationGroup, NotificationView } from "./notification-list.ts";

// Header bell: shown for signed-in users only (renderAccountNavigation decides
// whether to append it). The unread badge is hidden when the count is zero but
// stays in the DOM so updateBell() can reveal it later without a rebuild.

export const createNotificationBell = (unreadCount: unknown, document: Document): HTMLAnchorElement => {
  const bell = document.createElement("a");
  bell.id = "notification-bell";
  // icon-button is required: the shared icon sizing/stroke CSS scopes to it.
  bell.className = "button button-secondary notification-bell icon-button";
  bell.href = "/notifications";
  const count = Number(unreadCount) || 0;
  bell.setAttribute("aria-label",
    count ? t("bell.labelUnread", { count }) : t("bell.label"));
  bell.append(createIcon(document, "bell"));
  // The unread indicator is a tiny red (coral) DOT — the count lives in the
  // bell's aria-label, not in a number pill (owner spec, v2.5).
  const badge = document.createElement("span");
  badge.className = "notification-badge";
  badge.dataset.notificationCount = "true";
  badge.textContent = "";
  badge.hidden = count === 0;
  bell.append(badge);
  return bell;
};

// Refresh the badge in the already-rendered header. A no-op when the bell is
// not in the DOM (guests, or a page rendered before the header existed).
export function updateBell(unreadCount: unknown): void {
  const badge = document.querySelector<HTMLElement>("#notification-bell [data-notification-count]");
  if (!badge) return;
  const count = Number(unreadCount) || 0;
  badge.textContent = ""; // a dot, not a number — the count lives in aria-label
  badge.hidden = count === 0;
  applyTabUnread(document, count, pageStorage()); // opt-in tab-title count (v5.3)
  bus.emit(EVENTS.unread, "notifications", count); // favicon badge + other tabs (batch K bus)
  const bell = document.querySelector("#notification-bell");
  if (bell) {
    bell.setAttribute("aria-label",
      count ? t("bell.labelUnread", { count }) : t("bell.label"));
  }
}
