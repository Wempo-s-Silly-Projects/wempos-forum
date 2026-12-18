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

// Unlisted posts (Discourse-parity A2, owner ask 2026-12-16): Discourse's
// "unlist topic", rebuilt for this forum (no Discourse code). An unlisted
// root post stays reachable by its link but drops out of every list
// members, guests and robots read: the home feed and categories, search,
// tag pages, profiles, the showcase, RSS, the sitemap and the MCP tools.
// Staff still see it in lists, so they can find it to relist.
//
// Storage: one site_settings row per post, "unlisted.<postId>" = when, so
// no migration. The filter is plain SQL that also joins the module's own
// switch (instance_modules), so it needs no async check at each call site
// and turning the "unlist" module off relists everything at once. (A module
// forced off with the MODULE_UNLIST env var while its stored switch is on
// still filters; unset the stored switch too.)
//
// Advisories this is built against:
//   - GHSA-qf99-xpx6-hgxp: any signed-in user could create an unlisted
//     topic. Here only staff can unlist (api/unlist.ts); nothing on the
//     post create or edit path knows it exists.
//   - GHSA-h2q4-93mj-v5xr: hidden topics leaked through RSS, metadata and
//     the digest. Every list surface above, RSS and the sitemap included,
//     shares this one clause.
export const UNLIST_MODULE = "unlist";
export const UNLISTED_PREFIX = "unlisted.";

const isStaff = (viewer: { readonly role?: unknown } | null | undefined): boolean => Boolean(viewer && (viewer.role === "owner" || viewer.role === "admin"));

// " AND NOT EXISTS (...)" for the root whose id is `rootIdSql`, or "" for
// staff. Bind-free.
export function unlistedFilterSql(
  rootIdSql: string, viewer: { readonly role?: unknown } | null = null,
): string {
  if (viewer && isStaff(viewer)) return "";
  return " AND NOT EXISTS (SELECT 1 FROM site_settings us JOIN instance_modules um " +
    "ON um.id = '" + UNLIST_MODULE + "' AND um.enabled = 1 " +
    "WHERE us.key = '" + UNLISTED_PREFIX + "' || " + rootIdSql + ")";
}

// The post payload's flag (bind-free, true only while the module is on).
export function unlistedFlagSql(rootIdSql: string): string {
  return "EXISTS (SELECT 1 FROM site_settings us JOIN instance_modules um " +
    "ON um.id = '" + UNLIST_MODULE + "' AND um.enabled = 1 " +
    "WHERE us.key = '" + UNLISTED_PREFIX + "' || " + rootIdSql + ")";
}
