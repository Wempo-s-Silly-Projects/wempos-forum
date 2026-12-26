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

// Notification bell and the /notifications page (spec §12). Items are built
// with notificationItemView; clicking one marks it read and navigates to the
// target thread (handled by app.js's data-action="open-notification"). All DOM
// building is textContent-based.
import { boardFromLabel } from "./board-watch.ts";
import { moveBoardFromLabel } from "./move-board.ts";
import { boardLabel } from "./boards.ts";
import { addText } from "./forms.ts";
import { currentLocale, t, tn } from "./i18n.ts";
import { maskSpoilers } from "./markdown.ts";
import { createUnreadOnlyToggle } from "./notification-filter.ts";
import { createDayHeading, notificationDayKey } from "./notification-days.ts";
import { formatRelative } from "./reltime.ts";
import { dsaNotificationLabel } from "./dsa-reports.ts";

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
  return masked.slice(0, open).trim() + "\u2026";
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
const followThreadLabel = (label: string): string => label.startsWith(FOLLOW_THREAD_PREFIX)
  ? t("bell.followThread", { username: label.slice(FOLLOW_THREAD_PREFIX.length) })
  : label;

// Discourse-parity D11: the sign-up welcome note (api/welcome.ts) is a
// label-only row "welcome:<staff text>"; an empty text means our own line,
// in the viewer's language. Rows with a post target are never this note.
const WELCOME_PREFIX = "welcome:";
// api/solved.ts SOLVED_NOTIFICATION_LABEL.
const SOLVED_LABEL = "solved:answer";
// api/bookmark-reminders.ts BOOKMARK_REMINDER_LABEL.
const BOOKMARK_REMINDER_LABEL = "bookmark:reminder";
// api/post-approvals.ts POST_APPROVED_LABEL.
const POST_APPROVED_LABEL = "approval:post";
// api/flag-auto-hide.ts FLAG_HIDDEN_LABEL.
const FLAG_HIDDEN_LABEL = "flags:hidden";
// api/post-assign.ts ASSIGNED_LABEL: an admin handed you a post.
const ASSIGNED_LABEL = "assign:post";
const storedLabel = (label: string, targetPostId: number | null): string => {
  // Illegal-content reports (F9): receipts and outcomes, translated here.
  const dsa = dsaNotificationLabel(label);
  if (dsa !== null) return dsa;
  // Illegal-content reports from anyone (api/illegal-reports.ts): staff only.
  if (label === "illegal:new") return t("illegalReport.deskNotification");
  // TAKE IT DOWN (api/take-it-down.ts): the owner's 48-hour heads-up.
  if (label === "takeitdown:new") return t("takeItDown.ownerNotification");
  if (label === "takeitdown:waiting") return t("takeItDown.waitingNotification");
  if (targetPostId === null && label.startsWith(WELCOME_PREFIX)) {
    return label.slice(WELCOME_PREFIX.length).trim() || t("welcome.message");
  }
  // Solved (C1): "your reply was picked as the answer", stored as a code.
  if (label === SOLVED_LABEL) return t("solved.notification");
  // Bookmark reminders (A29): "you asked to be reminded about this post".
  if (label === BOOKMARK_REMINDER_LABEL) return t("bookmarkReminder.notification");
  // Post approval (F1): "an admin approved your post".
  if (label === POST_APPROVED_LABEL) return t("postApprovals.notification");
  if (label === ASSIGNED_LABEL) return t("assign.notification");
  // Board move (quiet boards): "moved your post to <board> so people looking
  // there can find it more easily! 💚", the board in the viewer's language.
  const movedTo = targetPostId !== null ? moveBoardFromLabel(label) : null;
  if (movedTo !== null) return t("moveBoard.notification", { board: boardLabel(movedTo) });
  // Board watches (A18): "new post in <board>", the board in the viewer's language.
  const watchedBoard = targetPostId !== null ? boardFromLabel(label) : null;
  if (watchedBoard !== null) return t("boardWatch.notification", { board: boardLabel(watchedBoard) });
  // Auto-hide after flags (F3): "your post was hidden after several reports".
  if (targetPostId === null && label === FLAG_HIDDEN_LABEL) return t("flagHide.notification");
  return followThreadLabel(label);
};

// Pure, DOM-free. Returns { id, targetPostId, read, href, label }. The payload
// never includes the replier's identity, so the label stays generic.
export const notificationItemView = (item: NotificationRow): NotificationView => {
  const preview = notificationPreview(item?.postPreview);
  const rawTarget = Number(item?.targetPostId);
  // NULL = a label-only notification (appeal outcome, chat ping): nothing to
  // navigate to — clicking just marks it read.
  const targetPostId = rawTarget > 0 ? rawTarget : null;
  return {
    id: Number(item?.id),
    targetPostId,
    read: Boolean(item?.read),
    href: targetPostId ? `/posts/${targetPostId}` : null,
    createdAt: typeof item?.createdAt === "string" ? item.createdAt : null,
    // The server-stored label wins (mentions: "You were mentioned by X");
    // every other (or pre-0017) row keeps the generic reply copy.
    label: item.label
      ? storedLabel(String(item.label), targetPostId)
      : (preview ? t("bell.newReplyPreview", { preview }) : t("bell.newReply")),
  };
};

// Header bell: shown for signed-in users only (renderAccountNavigation decides
// whether to append it). The unread badge is hidden when the count is zero but
// stays in the DOM so updateBell() can reveal it later without a rebuild.
import { createIcon } from "./icons.ts";
import { applyTabUnread, pageStorage } from "./tab-unread.ts";
import { EVENTS, bus } from "./event-bus.ts";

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

// Notifications page: heading, "Mark all read" (data-form handled through the
// button's data-action in app.js), and the newest items as buttons. Rows carry
// data-notification-id and their target post id; unread rows add the
// notification-unread class so styles can highlight them.
export function renderNotificationsPage(main: HTMLElement, items: readonly NotificationRow[] | null | undefined): HTMLElement {
  const document = main.ownerDocument;
  const section = document.createElement("section");
  section.className = "panel notifications-panel";
  const heading = document.createElement("h1");
  heading.className = "page-heading";
  heading.textContent = t("bell.label");
  section.append(heading);
  const groups = groupNotifications(items);
  if (!groups.length) {
    addText(document, section, "p",
      t("bell.empty"), "empty-state");
    main.append(section);
    return section;
  }
  // v4.42: "Unread only" hides read rows in place (page-view only).
  section.append(createUnreadOnlyToggle(document, section));
  // v4.44: Today / Yesterday / Earlier headings (notification-days.js); a
  // group files under its newest reply, and an undated row opens none.
  const now = Date.now();
  let lastDay: string | null = null;
  for (const group of groups) {
    const day = notificationDayKey(notificationItemView(group.first).createdAt, now);
    if (day && day !== lastDay) {
      section.append(createDayHeading(document, day));
      lastDay = day;
    }
    section.append(group.count > 1
      ? threadGroupRow(document, group)
      : notificationRow(document, notificationItemView(group.first)));
  }
  const markAll = document.createElement("button");
  markAll.type = "button";
  markAll.className = "button button-secondary";
  markAll.dataset.action = "mark-notifications-read";
  markAll.textContent = t("bell.markAllRead");
  section.append(markAll);
  main.append(section);
  return section;
}

// Wave 22 a11y: unread used to ride aria-current="true", which screen readers
// announce as "current", not "unread". The state is now spoken as a
// visually-hidden "Unread" word at the start of the row's name (the bold +
// border styling stays for sighted readers).
function markUnread(document: Document, row: HTMLElement): void {
  const tag = document.createElement("span");
  tag.className = "visually-hidden";
  tag.textContent = t("bell.unreadTag") + " ";
  row.prepend(tag);
}

// v4.43: when the notification arrived ("5 min. ago"), as a <time> stamp at
// the end of the row. Intl.RelativeTimeFormat localizes it, so there is no
// new string; runtimes without it get the locale's date and time. No stamp
// when the time is missing or does not parse.
function addTimeStamp(document: Document, row: HTMLElement, createdAt: string | null): void {
  if (!createdAt || !Number.isFinite(new Date(createdAt).getTime())) return;
  const locale = currentLocale();
  const stamp = document.createElement("time");
  stamp.className = "notification-time";
  stamp.setAttribute("datetime", createdAt);
  stamp.textContent = formatRelative(createdAt, { locale }) || new Date(createdAt).toLocaleString(locale);
  row.append(" ", stamp);
}

function notificationRow(document: Document, item: NotificationView): HTMLButtonElement {
  const row = document.createElement("button");
  row.type = "button";
  row.className = "notification-item" + (item.read ? "" : " notification-unread");
  row.dataset.action = "open-notification";
  row.dataset.notificationId = String(item.id);
  // Post-less items carry no postId — the click marks read without navigating.
  if (item.targetPostId) row.dataset.postId = String(item.targetPostId);
  row.append(document.createTextNode(item.label));
  if (item.read) row.setAttribute("aria-disabled", "false");
  else markUnread(document, row);
  addTimeStamp(document, row, item.createdAt);
  return row;
}

// One row for several replies in one thread: the click marks the whole
// thread's reply notifications read (POST read-thread) and opens the thread.
function threadGroupRow(document: Document, group: NotificationGroup): HTMLButtonElement {
  const preview = notificationPreview(group.preview);
  const row = document.createElement("button");
  row.type = "button";
  row.className = "notification-item notification-group" + (group.read ? "" : " notification-unread");
  row.dataset.action = "open-notification-thread";
  row.dataset.postId = String(group.targetPostId);
  row.append(document.createTextNode(preview
    ? tn("bell.threadGroupPreview", group.count, { preview })
    : tn("bell.threadGroup", group.count)));
  if (group.read) row.setAttribute("aria-disabled", "false");
  else markUnread(document, row);
  // Rows arrive newest first, so the group's first entry is its newest.
  addTimeStamp(document, row, notificationItemView(group.first).createdAt);
  return row;
}
