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

// Browser side of the site settings (docs/site-settings.md). The worker
// stamps the PUBLIC settings the owner changed into
// <meta name="site-settings" content='{"global_notice":"..."}'>. No meta (or
// a broken one) means every setting is at its default. Nothing here fetches.

export const SITE_SETTINGS_META = "site-settings";

// Mirrors the public entries of SETTINGS in api/core/site-settings.mjs
// (pinned equal by tests/site-settings.test.mjs).
export const PUBLIC_SETTING_DEFAULTS = Object.freeze({
  global_notice: "",
  enable_markdown_typographer: false,
  login_required: false,
  invite_only: false,
});

export function readSiteSettings(doc = globalThis.document) {
  try {
    const raw = doc?.querySelector?.(`meta[name="${SITE_SETTINGS_META}"]`)?.getAttribute("content");
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

export function siteSetting(key, doc = globalThis.document) {
  if (!Object.hasOwn(PUBLIC_SETTING_DEFAULTS, key)) throw new RangeError(`site-settings:unknown:${key}`);
  const stored = readSiteSettings(doc);
  const fallback = PUBLIC_SETTING_DEFAULTS[key];
  return Object.hasOwn(stored, key) && typeof stored[key] === typeof fallback ? stored[key] : fallback;
}

// Discourse's global notice (A3): the owner's one line, on top of every page,
// right under the header. Plain text only (textContent).
// login_required (docs/site-settings.md): pages a guest may still open; any
// other route sends a guest to /signin. The worker does the same for a full
// page load, so this only covers in-app navigation.
export const GUEST_ROUTES = Object.freeze(["signin", "setup", "join"]);

export function guestMustSignIn(routeName, session, doc = globalThis.document) {
  return siteSetting("login_required", doc) === true && !session?.user && !GUEST_ROUTES.includes(routeName);
}

export function paintGlobalNotice(doc = globalThis.document) {
  const text = siteSetting("global_notice", doc).trim();
  const old = doc?.querySelector?.(".global-notice");
  if (old) old.remove();
  const header = doc?.querySelector?.(".site-header");
  if (!text || !header) return null;
  const notice = doc.createElement("div");
  notice.className = "global-notice";
  notice.setAttribute("role", "note");
  notice.textContent = text;
  header.after(notice);
  return notice;
}
