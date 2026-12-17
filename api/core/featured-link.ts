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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck.json (docs/typescript.md)
// Link posts (Discourse-parity A11, Discourse's topic_featured_link_enabled):
// one outside link per root post, stored as a "featured_link.<postId>" row
// in site_settings (no migration). The payload column is bind-free and joins
// the module's own switch, so turning "featured-link" off hides every chip
// at once and keeps the links. URL rules and GHSA-695w-7fv8-mxg3:
// public/js/featured-link-url.js.
export const FEATURED_LINK_MODULE = "featured-link";
export const FEATURED_LINK_PREFIX = "featured_link.";

export function featuredLinkSql(rootIdSql) {
  return "(SELECT fl.value FROM site_settings fl JOIN instance_modules fm " +
    "ON fm.id = '" + FEATURED_LINK_MODULE + "' AND fm.enabled = 1 " +
    "WHERE fl.key = '" + FEATURED_LINK_PREFIX + "' || " + rootIdSql + ")";
}
