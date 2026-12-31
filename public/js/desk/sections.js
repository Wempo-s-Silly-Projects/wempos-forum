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
const page = (slug, icon, from, part, { label = `admin.section.${part}`, lede = `admin.lede.${part}`, ...rest } = {}) =>
  Object.freeze({ slug, icon, from, part, label, lede, ...rest });
const OWNER = Object.freeze({ ownerOnly: true });

export const DASHBOARD = Object.freeze({ slug: "dashboard", icon: "layout-grid", label: "admin.section.dashboard" });

export const SECTIONS = Object.freeze([
  DASHBOARD,
  page("reports", "flag", () => import("./reports.js"), "reports", { label: "admin.section.allReports", lede: "admin.lede.allReports" }),
  page("appeals", "scale", people, "appeals"),
  page("approvals", "user-check", people, "approvals", { module: "must-approve-users" }),
  page("held-posts", "hourglass", people, "heldPosts", { module: "approve-post-count" }),
  page("assigned", "clipboard-check", people, "assigned", { module: "discourse-assign" }),
  page("cases", "gavel", () => import("./cases.js"), "cases"),
  page("media", "images", media, "media"),
  page("flashing", "triangle-alert", () => import("./flash-checks.js"), "flashing"),
  page("css", "palette", media, "css"),
  page("hidden", "eye-off", media, "hidden"),
  page("bans", "ban", people, "bans"),
  page("automod", "shield-alert", () => import("./reports.js"), "automod"),
  page("tags", "tag", look, "tags"),
  page("rules", "scroll", look, "rules"),
  page("filter", "funnel", look, "filter"),
  page("watched-words", "eye", () => import("./word-lists.js"), "watchedWords", { module: "watched-words" }),
  page("branding", "sparkles", look, "branding"),
  page("sidebar-links", "link", look, "sidebarLinks", { module: "custom-sidebar-sections" }),
  page("shared-drafts", "file-text", panels, "sharedDrafts", { module: "shared-drafts" }),
  page("fediverse", "globe", () => import("./fediverse.js"), "fediverse", { module: "fediverse" }),
  page("silence", "volume-x", panels, "silence", { module: "user-silence", label: "modules.label.silence", lede: "modules.desc.silence" }),
  page("bulk-actions", "list-checks", panels, "bulkActions", { module: "bulk-actions", label: "modules.label.bulkActions", lede: "modules.desc.bulkActions" }),
  page("move-reply", "forward", panels, "moveReply", { module: "move-posts", label: "modules.label.movePosts", lede: "modules.desc.movePosts" }),
  page("board-moves", "folder-open", look, "boardMoves"),
  page("site-texts", "type", () => import("./site-texts.js"), "siteTexts", { ...OWNER, module: "site-texts" }),
  page("user-fields", "user-cog", () => import("./user-fields.js"), "userFields", { ...OWNER, module: "user-fields" }),
  page("site-health", "gauge", () => import("./health.js"), "siteHealth"),
  page("staff-log", "history", () => import("./staff-log.js"), "staffLog", OWNER),
  page("experiments", "flask-conical", () => import("./experiments.js"), "experiments", OWNER),
  page("import", "database", () => import("./import.js"), "communityImport", { ...OWNER, module: "community-import", label: "admin.section.import", lede: "admin.lede.import" }),
  page("settings", "settings", () => import("./settings.js"), "settings", { ...OWNER, label: "admin.section.siteSettings", lede: "admin.lede.siteSettings" }),
]);

/** Where pages that became part of another one went. */
export const MOVED = Object.freeze({
  visits: "/admin/site-health",
  "profile-reports": "/admin/reports?view=profiles",
  images: "/admin/media",
  avatars: "/admin/media",
  gifs: "/admin/media",
  modules: "/admin/settings",
});

export const sectionsFor = (user, isOn = moduleOptedIn) =>
  SECTIONS.filter(({ ownerOnly, module }) => (!ownerOnly || user.role === "owner") && (!module || isOn(module)));
