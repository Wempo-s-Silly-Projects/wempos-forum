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

// The outside link a post can carry: checked by the server before saving and
// by the browser before showing it.
export const FEATURED_LINK_MAX = 500;
// eslint-disable-next-line no-control-regex -- control characters are what it looks for
const NEVER_IN_A_URL = /[\u0000-\u0020\u007f\\]/;

/** The link in its normal form, or "" unless it's a plain http(s) address without a login in it. */
export function safeFeaturedLink(raw) {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (!text || text.length > FEATURED_LINK_MAX || NEVER_IN_A_URL.test(text) || !URL.canParse(text)) return "";
  const url = new URL(text);
  const plain = ["https:", "http:"].includes(url.protocol) && url.hostname && !url.username && !url.password;
  return plain && url.href.length <= FEATURED_LINK_MAX ? url.href : "";
}

/** The site a link goes to, for its label. Look-alike names show as punycode. */
export const featuredLinkHost = (href) => (URL.canParse(href) ? new URL(href).hostname.replace(/^www\./, "") : "");
