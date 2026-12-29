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

// The notifications page: what happened since you were last here, newest first.
import { api } from "../core/api.js";
import { boardLabel } from "../core/boards.js";
import { el, heading, setMessage } from "../core/dom.js";
import { t, tn } from "../core/i18n.js";
import { SIGN_IN_PATH, setUnread } from "../core/nav.js";
import { navigate, rerender } from "../core/router.js";
import { timeTag } from "../core/time.js";
import { BOARDS } from "../shared/boards.js";
import { maskSpoilers } from "../shared/markdown-core.js";
import { actionButton } from "./bits.js";

// ---- what a row says -----------------------------------------------------------------

/** The server cuts previews short, maybe in the middle of a spoiler: nothing after a lone || is shown. */
export function safePreview(text) {
  const masked = maskSpoilers(text ?? "");
  const open = masked.indexOf("||");
  return open < 0 ? masked : `${masked.slice(0, open).trim()}…`;
}

// The server keeps codes, so everybody reads them in their own language.
const CODES = Object.freeze({
  "dsa:received": "dsaReports.received",
  "dsa:actioned": "dsaReports.actioned",
  "dsa:dismissed": "dsaReports.dismissed",
  "takeitdown:new": "takeItDown.ownerNotification",
  "takeitdown:waiting": "takeItDown.waitingNotification",
  "solved:answer": "solved.notification",
  "bookmark:reminder": "bookmarkReminder.notification",
  "approval:post": "postApprovals.notification",
  "assign:post": "assign.notification",
});

// Codes with something behind them. A null answer means: show the label as it is.
const PATTERNS = Object.freeze([
  [/^dsa:hidden:(\d+):(.*)$/s, ([, post, law]) => (law.trim() ? t("dsaReports.authorHidden", { post, law: law.trim() }) : t("dsaReports.authorHiddenNoLaw", { post }))],
  [/^welcome:(.*)$/s, ([, note], onPost) => (onPost ? null : note.trim() || t("welcome.message"))],
  [/^flags:hidden$/, (_, onPost) => (onPost ? null : t("flagHide.notification"))],
  [/^move:board:(.+)$/, ([, board], onPost) => (onPost && Object.hasOwn(BOARDS, board) ? t("moveBoard.notification", { board: boardLabel(board) }) : null)],
  [/^boardwatch:([a-z-]{1,40})$/, ([, board], onPost) => (onPost ? t("boardWatch.notification", { board: boardLabel(board) }) : null)],
  [/^New thread from (.*)$/s, ([, username]) => t("bell.followThread", { username })],
]);

export function labelText(label, onPost) {
  if (Object.hasOwn(CODES, label)) return t(CODES[label]);
  for (const [pattern, words] of PATTERNS) {
    const found = label.match(pattern);
    if (found) return words(found, onPost) ?? label;
  }
  return label;
}

/** Replies to the same post share a row, where the newest of them is. */
export function groupReplies(items) {
  const byPost = new Map();
  const rows = [];
  for (const item of items) {
    const postId = Number(item.targetPostId) > 0 ? Number(item.targetPostId) : null;
    const reply = !item.label && postId !== null;
    const group = reply && byPost.get(postId);
    if (group) {
      group.count += 1;
      group.read &&= Boolean(item.read);
      continue;
    }
    const row = { id: Number(item.id), postId, label: item.label, preview: safePreview(item.postPreview), createdAt: item.createdAt, read: Boolean(item.read), count: 1 };
    if (reply) byPost.set(postId, row);
    rows.push(row);
  }
  return rows;
}

function rowText({ label, postId, preview, count }) {
  if (label) return labelText(String(label), postId !== null);
  if (count > 1) return preview ? tn("bell.threadGroupPreview", count, { preview }) : tn("bell.threadGroup", count);
  return preview ? t("bell.newReplyPreview", { preview }) : t("bell.newReply");
}

/** Which heading a time goes under, by the reader's own midnight. */
export function dayOf(when, now = Date.now()) {
  const time = when ? new Date(when).getTime() : NaN;
  if (Number.isNaN(time)) return null;
  const midnight = (daysAgo) => {
    const day = new Date(now);
    return new Date(day.getFullYear(), day.getMonth(), day.getDate() - daysAgo).getTime();
  };
  if (time >= midnight(0)) return "today";
  return time >= midnight(1) ? "yesterday" : "earlier";
}

// ---- the page ------------------------------------------------------------------------

const DAYS = Object.freeze({ today: "bell.dayToday", yesterday: "bell.dayYesterday", earlier: "bell.dayEarlier" });

function drawRow(row) {
  const many = row.count > 1;
  return el("button", {
    type: "button",
    class: `notification-item${many ? " notification-group" : ""}${row.read ? "" : " notification-unread"}`,
    data: many ? { action: "open-notification-thread", postId: row.postId } : { action: "open-notification", notificationId: row.id, ...(row.postId ? { postId: row.postId } : {}) },
  },
  !row.read && el("span", { class: "visually-hidden", text: `${t("bell.unreadTag")} ` }),
  rowText(row),
  dayOf(row.createdAt) && [" ", timeTag(row.createdAt, { class: "notification-time" })]);
}

/** [{ title, rows }]: a new part whenever the day changes; rows without a date stay where they are. */
function days(rows) {
  const parts = [];
  for (const row of rows) {
    const day = dayOf(row.createdAt);
    if (!parts.length || (day && day !== parts.at(-1).day)) {
      parts.push({ day, title: day && el("h2", { class: "notification-day", data: { day }, text: t(DAYS[day]) }), rows: [] });
    }
    parts.at(-1).rows.push({ read: row.read, node: drawRow(row) });
  }
  return parts;
}

// "Unread only" is for this visit; it isn't kept.
function unreadSwitch(parts) {
  const status = el("p", { class: "notifications-unread-empty empty-state", role: "status", hidden: true });
  const box = el("input", { type: "checkbox" });
  box.addEventListener("change", () => {
    let shown = 0;
    for (const { title, rows } of parts) {
      for (const { read, node } of rows) node.hidden = box.checked && read;
      const here = rows.filter(({ node }) => !node.hidden).length;
      if (title) title.hidden = here === 0;
      shown += here;
    }
    status.textContent = shown ? "" : t("bell.noUnread");
    status.hidden = shown > 0;
  });
  return el("div", { class: "notifications-filter" }, el("label", { class: "notifications-unread-only" }, box, el("span", { text: t("bell.unreadOnly") })), status);
}

async function notificationsPage({ main, user, signal }) {
  if (!user) {
    main.append(heading(t("notificationsPage.title")), el("p", { class: "muted", text: t("notificationsPage.signInPrompt") }),
      el("a", { class: "button button-secondary", href: SIGN_IN_PATH, text: t("common.signIn") }));
    return;
  }
  const { notifications } = await api("/api/me/notifications", { signal });
  const parts = days(groupReplies(notifications ?? []));
  main.append(el("section", { class: "panel notifications-panel" }, heading(t("bell.label")), parts.length
    ? [unreadSwitch(parts), parts.map(({ title, rows }) => [title, rows.map(({ node }) => node)]), actionButton("mark-notifications-read", t("bell.markAllRead"), "button button-secondary")]
    : el("p", { class: "empty-state", text: t("bell.empty") })));
}

// ---- the buttons ----------------------------------------------------------------------

async function openOne({ dataset: { notificationId, postId } }) {
  await api(`/api/me/notifications/${notificationId}/read`, { method: "POST" });
  await (postId ? navigate(`/posts/${postId}`) : rerender());
}

async function openGroup({ dataset: { postId } }) {
  await api(`/api/me/notifications/read-thread/${postId}`, { method: "POST" });
  await navigate(`/posts/${postId}`);
}

async function readAll() {
  await api("/api/me/notifications/read-all", { method: "POST" });
  setUnread(0);
  await rerender();
  setMessage(t("notificationsPage.allRead"));
}

export const PAGES = { notifications: notificationsPage };
export const ACTIONS = { "open-notification": openOne, "open-notification-thread": openGroup, "mark-notifications-read": readAll };
