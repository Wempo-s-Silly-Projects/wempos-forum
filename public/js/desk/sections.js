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

// Every page of the desk, in the order of its menu. A page's code comes when
// it's opened.
import { moduleOptedIn } from "../core/site.js";

const people = () => import("./people-pages.js");
const look = () => import("./look.js");
const media = () => import("./media.js");
const panels = () => import("./staff-panels.js");

// from() fetches the file, part names the page in it. module: only while that
// module is on. label and lede: text keys that don't follow from the address.
const page = (slug, from, part, { label = `admin.section.${part}`, lede = `admin.lede.${part}`, ...rest } = {}) =>
  Object.freeze({ slug, from, part, label, lede, ...rest });
const OWNER = Object.freeze({ ownerOnly: true });

export const DASHBOARD = Object.freeze({ slug: "dashboard", label: "admin.section.dashboard" });

export const SECTIONS = Object.freeze([
  DASHBOARD,
  page("reports", () => import("./reports.js"), "reports", { label: "admin.section.allReports", lede: "admin.lede.allReports" }),
  page("appeals", people, "appeals"),
  page("approvals", people, "approvals", { module: "must-approve-users" }),
  page("held-posts", people, "heldPosts", { module: "approve-post-count" }),
  page("assigned", people, "assigned", { module: "discourse-assign" }),
  page("cases", () => import("./cases.js"), "cases"),
  page("media", media, "media"),
  page("css", media, "css"),
  page("hidden", media, "hidden"),
  page("bans", people, "bans"),
  page("wempo-chat", () => import("./chat-desk.js"), "wempoChat"),
  page("automod", () => import("./reports.js"), "automod"),
  page("tags", look, "tags"),
  page("rules", look, "rules"),
  page("filter", look, "filter"),
  page("watched-words", () => import("./word-lists.js"), "watchedWords", { module: "watched-words" }),
  page("branding", look, "branding"),
  page("sidebar-links", look, "sidebarLinks", { module: "custom-sidebar-sections" }),
  page("shared-drafts", panels, "sharedDrafts", { module: "shared-drafts" }),
  page("silence", panels, "silence", { module: "user-silence", label: "modules.label.silence", lede: "modules.desc.silence" }),
  page("bulk-actions", panels, "bulkActions", { module: "bulk-actions", label: "modules.label.bulkActions", lede: "modules.desc.bulkActions" }),
  page("move-reply", panels, "moveReply", { module: "move-posts", label: "modules.label.movePosts", lede: "modules.desc.movePosts" }),
  page("board-moves", look, "boardMoves"),
  page("site-texts", () => import("./site-texts.js"), "siteTexts", { ...OWNER, module: "site-texts" }),
  page("user-fields", () => import("./user-fields.js"), "userFields", { ...OWNER, module: "user-fields" }),
  page("site-health", () => import("./health.js"), "siteHealth"),
  page("staff-log", () => import("./staff-log.js"), "staffLog", { ...OWNER, label: "render.history", lede: null }),
  page("experiments", () => import("./experiments.js"), "experiments", OWNER),
  page("import", () => import("./import.js"), "communityImport", { ...OWNER, label: "admin.section.import", lede: "admin.lede.import" }),
  page("settings", () => import("./settings.js"), "settings", { ...OWNER, label: "admin.section.siteSettings", lede: "admin.lede.siteSettings" }),
]);

/** Where pages that became part of another one went. */
export const MOVED = Object.freeze({
  visits: "/admin/site-health",
  "dm-log": "/admin/wempo-chat",
  "chat-log": "/admin/wempo-chat",
  "profile-reports": "/admin/reports?view=profiles",
  "dm-reports": "/admin/reports?view=dms",
  images: "/admin/media",
  avatars: "/admin/media",
  gifs: "/admin/media",
  modules: "/admin/settings",
});

export const sectionsFor = (user, isOn = moduleOptedIn) =>
  SECTIONS.filter(({ ownerOnly, module }) => (!ownerOnly || user.role === "owner") && (!module || isOn(module)));
