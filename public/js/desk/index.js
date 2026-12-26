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

// The staff's desk, the staff's buttons elsewhere, and the report window.
import { on } from "../core/bus.js";
import { moduleOptedIn } from "../core/site.js";
import { isStaff } from "../core/state.js";

export default {
  modules: [
    [() => import("./admin.js"), { pages: ["admin"] }],
    [() => import("./look.js"), {
      actions: ["tag-delete", "save-forum-rules"],
      forms: ["branding-save", "saturday-fools-save", "filter-save", "filter-bulk-add", "tag-create"],
    }],
    [() => import("./queue-actions.js"), {
      actions: [
        "gif-approve", "gif-reject", "emoji-approve", "emoji-reject", "css-approve", "css-reject", "resolve-profile-report", "resolve-dm-report",
        "report-claim", "report-release", "post-restore", "member-peek", "member-note-delete",
      ],
      forms: [
        "admin-resolve", "admin-avatar-approve", "admin-avatar-reject", "admin-attachment-approve", "admin-attachment-reject", "admin-appeal",
        "admin-member-search", "member-note-add",
      ],
    }],
    [() => import("./chat-desk.js"), { actions: ["wchat-read", "wchat-resolve", "wchat-remove", "wchat-find", "wchat-toggle"] }],
    [() => import("./member-forms.js"), {
      forms: ["admin-ban", "admin-unban", "admin-promote", "admin-demote", "admin-erase", "admin-age-hold", "admin-hide-recent"],
    }],
    [() => import("./post-actions.js"), {
      actions: [
        "thread-pin", "thread-unpin", "thread-lock", "thread-unlock", "thread-unlist", "thread-relist", "banner-set", "banner-clear", "post-notice-edit",
      ],
    }],
    [() => import("./report.js"), { actions: ["report", "report-profile", "close-report"], forms: ["report"] }],
  ],
  onStart() {
    // The post's page keeps a place for the staff's notes.
    on("place", async (name, box, post) => {
      if (name === "whispers" && isStaff() && moduleOptedIn("whispers")) (await import("./whispers.js")).showWhispers(box, post.id);
    });
  },
};
