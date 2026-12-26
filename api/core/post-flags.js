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

// Per-post and per-member flags kept as site_settings rows (no migration),
// each joined to its own switch so turning the switch off undoes the effect
// at once while the rows stay stored. All of them bind nothing.
//
// Unlisted posts (Discourse's "unlist topic", rebuilt): an unlisted root post
// stays reachable by its link but drops out of every list members, guests and
// robots read (home feed, categories, search, tags, profiles, RSS, sitemap,
// MCP). Staff still see it in lists so they can relist it. Built against
// GHSA-qf99-xpx6-hgxp (only staff can unlist; nothing on the create or edit
// path knows it exists) and GHSA-h2q4-93mj-v5xr (every list surface shares
// this one clause, RSS and the sitemap included).
//
// Link posts (Discourse's featured link): one outside link per root post. URL
// rules: public/js/shared/featured-link.js (GHSA-695w-7fv8-mxg3).
//
// Hide my profile (Discourse's allow_users_to_hide_profile): while staff allow
// it, a member can hide their profile from everyone but staff and themselves.
// Built against GHSA-jwww-46gv-564m (no bio in page meta) and
// GHSA-q83g-cj26-j4x5 (no member onebox; every surface checks the gate).
import { db } from "./db.js";
import { isStaffViewer } from "./roles.js";

export const UNLIST_MODULE = "unlist";
export const UNLISTED_PREFIX = "unlisted.";
export const FEATURED_LINK_MODULE = "featured-link";
export const FEATURED_LINK_PREFIX = "featured_link.";
export const HIDE_PROFILE_PREFIX = "hide_profile.";

const moduleRowSql = (alias, moduleAlias, moduleId, prefix, idSql) =>
  `FROM site_settings ${alias} JOIN instance_modules ${moduleAlias} ON ${moduleAlias}.id = '${moduleId}' ` +
  `AND ${moduleAlias}.enabled = 1 WHERE ${alias}.key = '${prefix}' || ${idSql}`;

/** The post payload's unlisted flag: true only while the "unlist" module is on. */
export function unlistedFlagSql(rootIdSql) {
  return `EXISTS (SELECT 1 ${moduleRowSql("us", "um", UNLIST_MODULE, UNLISTED_PREFIX, rootIdSql)})`;
}

/** " AND NOT EXISTS (...)" for the root rootIdSql, or "" for staff. */
export function unlistedFilterSql(rootIdSql, viewer = null) {
  return isStaffViewer(viewer) ? "" : ` AND NOT ${unlistedFlagSql(rootIdSql)}`;
}

/** The root post's featured link, or NULL (also NULL while the module is off). */
export function featuredLinkSql(rootIdSql) {
  return `(SELECT fl.value ${moduleRowSql("fl", "fm", FEATURED_LINK_MODULE, FEATURED_LINK_PREFIX, rootIdSql)})`;
}

/** True only while staff allow hiding AND the member chose it. */
export function hiddenProfileSql(userIdSql) {
  return "(EXISTS (SELECT 1 FROM site_settings hs WHERE hs.key = 'setting.allow_users_to_hide_profile' " +
    "AND hs.value = 'true') AND EXISTS (SELECT 1 FROM site_settings hp WHERE hp.key = " +
    `'${HIDE_PROFILE_PREFIX}' || ${userIdSql}))`;
}

/** Is this member's profile hidden from this viewer? Staff and the member always see it. */
export async function profileHiddenFrom(env, viewer, userId) {
  if (isStaffViewer(viewer) || (viewer && Number(viewer.id) === Number(userId))) return false;
  const row = await db(env).prepare(`SELECT ${hiddenProfileSql("?")} AS hidden`).bind(String(Number(userId))).first();
  return Number(row?.hidden) === 1;
}
