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

// The staff's buttons on a post: pin, lock, banner, unlist and notice.
import { api } from "../core/api.js";
import { t } from "../core/i18n.js";
import { loadBanner } from "../core/shell.js";
import { moduleOptedIn } from "../core/site.js";
import { refreshed } from "./parts.js";

const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/**
 * "2026-12-31" -> the second the next day starts here, so the pin lasts that
 * whole day. "" -> null (no end). Anything else -> undefined.
 */
export function pinEnd(text) {
  if (!text.trim()) return null;
  const [, year, month, day] = (DATE.exec(text.trim()) ?? []).map(Number);
  const date = new Date(year, month - 1, day);
  // February 30 would quietly become March 2.
  if (!year || date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return undefined;
  return Math.floor(new Date(year, month - 1, day + 1).getTime() / 1000);
}

/** null: nothing to do. "": take the notice away. Else the new notice. */
export function noticeChange(current, answer) {
  const next = answer?.trim();
  return next === undefined || next === current.trim() ? null : next;
}

const change = (method, path, message, body) => async ({ dataset }) => {
  await api(path(dataset.postId), { method, ...(body && { body: body(dataset.postId) }) });
  await refreshed(t(message));
};
const thread = (action) => (id) => `/api/admin/threads/${encodeURIComponent(id)}/${action}`;

async function pin(button) {
  if (!moduleOptedIn("pin-options")) return change("POST", thread("pin"), "admin.msg.threadPinned")(button);
  const answer = window.prompt(t("pinOptions.untilPrompt"), "");
  if (answer === null) return undefined;
  const until = pinEnd(answer);
  if (until === undefined) throw new Error(t("pinOptions.badDate"));
  const global = window.confirm(t("pinOptions.homeConfirm"));
  return change("PUT", thread("pin-options"), "admin.msg.threadPinned", () => ({ until, global }))(button);
}

const banner = (method, message, body) => async ({ dataset }) => {
  await api("/api/admin/banner", { method, ...(body && { body: body(dataset) }) });
  await loadBanner();
  await refreshed(t(message));
};

export const ACTIONS = {
  "thread-pin": pin,
  "thread-unpin": change("POST", thread("unpin"), "admin.msg.threadUnpinned"),
  "thread-lock": async (button) => {
    const reason = window.prompt(t("threadLock.reasonPrompt"), "");
    if (reason !== null) await change("PUT", thread("lock"), "threadLock.locked", () => ({ reason }))(button);
  },
  "thread-unlock": change("DELETE", thread("lock"), "threadLock.unlocked"),
  "thread-unlist": change("PUT", thread("unlist"), "unlist.unlisted"),
  "thread-relist": change("DELETE", thread("unlist"), "unlist.relisted"),
  "banner-set": banner("PUT", "banner.made", ({ postId }) => ({ postId: Number(postId) })),
  "banner-clear": banner("DELETE", "banner.removed"),
  "post-notice-edit": async (button) => {
    const current = button.dataset.noticeText ?? "";
    const next = noticeChange(current, window.prompt(t("postNotices.prompt"), current));
    if (next === null) return;
    const path = (id) => `/api/admin/post-notices/${encodeURIComponent(id)}`;
    await (next ? change("PUT", path, "postNotices.saved", () => ({ text: next })) : change("DELETE", path, "postNotices.cleared"))(button);
  },
};
