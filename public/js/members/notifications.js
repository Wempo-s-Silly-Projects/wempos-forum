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
import { el, heading, setMessage } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { SIGN_IN_PATH, setUnread } from "../core/nav.js";
import { navigate, rerender } from "../core/router.js";
import { NOTIFICATIONS_PATH, notificationsPanel } from "./notification-rows.js";

async function notificationsPage({ main, user, signal }) {
  if (!user) {
    main.append(heading({ icon: "bell", text: t("notificationsPage.title") }), el("p", { class: "muted", text: t("notificationsPage.signInPrompt") }),
      el("a", { class: "button button-secondary", icon: "log-in", href: SIGN_IN_PATH, text: t("common.signIn") }));
    return;
  }
  main.append(notificationsPanel(await api(NOTIFICATIONS_PATH, { signal })));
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
