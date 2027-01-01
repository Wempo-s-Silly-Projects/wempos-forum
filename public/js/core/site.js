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

// This forum's own facts, which the server writes into the page as <meta>
// tags: its name, what's switched on, the settings its owner changed.
import { GUEST_ROUTES } from "../shared/guest-routes.js";
import { OPT_IN_PAGE_MODULES } from "../shared/routes.js";

export const DEFAULT_SITE_NAME = "Wempo's Forum";

const meta = (name) => globalThis.document?.querySelector(`meta[name="${name}"]`)?.content?.trim() ?? "";
const ids = (name) => meta(name).split(",").map((id) => id.trim());

export const servedBuild = () => meta("app-build");
export const sourceUrl = () => meta("source-url");
export const liveConnectionOn = () => meta("live-connection") === "1";
export const brand = () => ({ siteName: meta("site-name") || DEFAULT_SITE_NAME, tagline: meta("site-tagline"), footer: meta("site-footer") });

/** Features that are on until the owner switches them off. */
export const moduleOn = (id) => !ids("site-modules-off").includes(id);
/** Features that are off until the owner switches them on. */
export const moduleOptedIn = (id) => ids("site-modules-on").includes(id);
/** Whether this forum has ready-made pages, and with them a search that runs in the browser (read/static-search.js). */
export const readyPagesOn = () => meta("ready-pages") === "1";
/** A page that belongs to a feature is there only while that feature is on. The search page is there for the ready-made search, too. */
export const pageModuleOn = (id) => (id === "search" && readyPagesOn()) || (OPT_IN_PAGE_MODULES.includes(id) ? moduleOptedIn(id) : moduleOn(id));

// The settings a page may read, at their defaults (api/core/settings.js has
// the full list; a test keeps the two the same).
export const SETTING_DEFAULTS = Object.freeze({
  global_notice: "",
  enable_markdown_typographer: false,
  login_required: false,
  invite_only: false,
  kid_accounts_enabled: false,
  allow_users_to_hide_profile: false,
  topic_views_heat_low: 0,
  topic_views_heat_medium: 0,
  topic_views_heat_high: 0,
  topic_post_like_heat_low: 0,
  topic_post_like_heat_medium: 0,
  topic_post_like_heat_high: 0,
  tos_url: "/terms",
  privacy_policy_url: "/privacy",
  faq_url: "",
  android_app_url: "",
  ios_app_url: "",
  min_password_length: 12,
  min_username_length: 3,
  max_username_length: 24,
  password_unique_characters: 0,
  top_menu: "latest|new|unread|hot|categories",
  default_homepage: "",
  default_locale: "",
  default_text_size: "normal",
  canned_replies_groups: "staff",
  edit_wiki_post_allowed_groups: "members",
  self_wiki_allowed_groups: "staff",
  discourse_reactions_enabled_reactions: "❤️ 👍 😆 😮 👏 🎊 🤗",
  discourse_reactions_reaction_for_like: "❤️",
  translation_on_device: false,
});

function changedSettings() {
  try {
    const changed = JSON.parse(meta("site-settings") || "{}");
    return changed && typeof changed === "object" ? changed : {};
  } catch {
    return {};
  }
}

export function setting(key) {
  if (!Object.hasOwn(SETTING_DEFAULTS, key)) throw new RangeError(`no such public setting: ${key}`);
  const [standard, changed] = [SETTING_DEFAULTS[key], changedSettings()[key]];
  return typeof changed === typeof standard ? changed : standard;
}

/** On a members-only forum a guest gets only the pages it takes to come in. */
export function guestMustSignIn(pageName, user) {
  if (user || !setting("login_required")) return false;
  // The admin panel's own host has its own way in.
  return !GUEST_ROUTES.includes(pageName) && !(pageName === "admin" && onAdminHost());
}

// The admin pages can live on a host of their own.
const adminOrigin = () => meta("admin-origin");
export const onAdminHost = () => adminOrigin() !== "" && location.origin === adminOrigin();
export const deskHref = (path = "/admin") => (adminOrigin() && !onAdminHost() ? adminOrigin() + path : path);
export const handoffHref = () => "/admin-handoff/start?next=" + encodeURIComponent(location.pathname || "/admin");
/** Addresses only the server answers: a click on one is a real page load. */
export const isServerPath = (pathname) => pathname.startsWith("/admin-handoff/") || pathname === "/site-lock";

/** Where a page lives when it isn't on this host, else "". */
export function otherHostUrl(pageName) {
  const [admin, forum] = [adminOrigin(), meta("site-origin")];
  if (!admin || !forum || (pageName === "admin") === onAdminHost()) return "";
  return (pageName === "admin" ? admin : forum) + location.pathname + location.search + location.hash;
}
