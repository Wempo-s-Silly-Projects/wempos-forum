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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-client.json (docs/typescript.md)
// Featured link URL check (Discourse-parity A11), shared by the server
// (before saving) and the browser (before painting). No imports, so the
// Worker can load it.
//
// GHSA-695w-7fv8-mxg3 (CVE-2026-55424): Discourse's featured link reached
// the topic list without enough normalising and escaping (stored XSS). Here
// only an absolute http(s) URL with no credentials survives, re-serialised
// by URL; the card builds the link with setAttribute and textContent, and
// the CSP still bans inline script.
export const FEATURED_LINK_MAX = 500;
// eslint-disable-next-line no-control-regex -- matching control characters is the point
const URL_CONTROL = /[\u0000-\u0020\u007f\\]/;

// The link to store or paint, or "" when it isn't one.
export function safeFeaturedLink(raw) {
  if (typeof raw !== "string") return "";
  const text = raw.trim();
  if (!text || text.length > FEATURED_LINK_MAX || URL_CONTROL.test(text)) return "";
  let url;
  try {
    url = new URL(text);
  } catch {
    return "";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return "";
  if (url.username || url.password || !url.hostname) return "";
  return url.href.length > FEATURED_LINK_MAX ? "" : url.href;
}

// What the chip says: the host (punycode for look-alike names), no "www.".
export function featuredLinkHost(href) {
  try {
    return new URL(href).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
