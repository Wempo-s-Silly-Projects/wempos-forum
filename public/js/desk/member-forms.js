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

// What staff can do to an account. These forms stand on the desk and on the
// member's profile, so afterwards whichever page is open is drawn again.
import { api } from "../core/api.js";
import { setMessage } from "../core/dom.js";
import { t, tn } from "../core/i18n.js";
import { navigate } from "../core/router.js";
import { focusTitle, refreshed } from "./parts.js";

const HOUR_SECONDS = 3600;
const about = ({ dataset }, what) => `/api/admin/users/${dataset.userId}/${what}`;
const post = (form, what, body) => api(about(form, what), { method: "POST", body });

/** hours 0 is a ban for good. */
export function banBody({ reason, hours, ipBan }, now = Date.now()) {
  return {
    reason,
    ...(hours > 0 && { expiresAt: Math.floor(now / 1000) + hours * HOUR_SECONDS }),
    ...(ipBan && { ipBan: true }),
  };
}

const changeRole = (action, message) => async (form, text) => {
  const reason = text("reason").trim();
  await post(form, action, reason ? { reason } : {});
  await refreshed(t(message));
};

export const FORMS = {
  "admin-ban": async (form, text) => {
    const hours = Number(text("duration")) || 0;
    await post(form, "bans", banBody({ reason: text("reason"), hours, ipBan: text("ipBan") === "on" }));
    await refreshed(t(hours > 0 ? "admin.msg.bannedTimed" : "admin.msg.banned"));
  },
  "admin-unban": async (form, text) => {
    await api(about(form, "bans"), { method: "DELETE", body: { reason: text("reason") } });
    await refreshed(t("admin.msg.unbanned"));
  },
  "admin-promote": changeRole("promote", "admin.msg.promoted"),
  "admin-demote": changeRole("demote", "admin.msg.demoted"),
  // The server checks the typed name against the account before it erases.
  "admin-erase": async (form, text) => {
    await post(form, "erase", { confirm: text("confirm").trim() });
    await navigate("/", { replace: true });
    setMessage(t("admin.msg.erased"));
  },
  "admin-age-hold": async (form, text) => {
    await post(form, "age-hold", { ageGroup: text("ageGroup") });
    await refreshed(t("admin.msg.ageHoldCleared"));
  },
  "admin-hide-recent": async (form, text) => {
    const count = Number(text("count"));
    if (!window.confirm(tn("desk.hideRecent.confirm", count, { username: form.dataset.username }))) return setMessage();
    const { hidden } = await post(form, "hide-recent", { count });
    await refreshed(tn("admin.msg.hidRecent", hidden));
    return focusTitle();
  },
};
