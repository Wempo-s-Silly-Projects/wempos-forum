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

// Which page of the plain version (/plain/...) stands for a page of the app.
import { pageAt } from "../../public/js/shared/routes.js";
import { escapeAttribute } from "../core/escape.js";

export const PLAIN = "/plain";
const SAME_NAME = ["signin", "settings", "notifications", "mine", "rules", "about", "terms", "privacy", "copyright", "take-it-down", "leaderboard", "tags"];
const REPLY = /^#reply-(\d{1,15})$/;
const encoded = encodeURIComponent;

function pathOf({ name, ...route }) {
  if (SAME_NAME.includes(name)) return `${PLAIN}/${name}`;
  switch (name) {
    case "home": return route.view ? `${PLAIN}?view=${route.view}` : PLAIN;
    case "category": return `${PLAIN}/c/${route.board}${route.view ? `?view=${route.view}` : ""}`;
    case "post": return `${PLAIN}/posts/${route.id}`;
    case "profile": return `${PLAIN}/users/${encoded(route.username)}`;
    case "search": case "full-search": return `${PLAIN}/search?q=${encoded(route.query)}`;
    case "tag": return `${PLAIN}/tag/${route.slug}`;
    case "bookmarks": return `${PLAIN}/saved`;
    default: return null;
  }
}

/** The plain page for an address of the app, or null when there is none. */
export function plainPath(pathname, search = "", hash = "") {
  const page = pageAt(pathname, search);
  // A reply has a page of its own, so it's found wherever it sits.
  const reply = page.name === "post" && REPLY.exec(hash)?.[1];
  return reply ? `${PLAIN}/posts/${reply}` : pathOf(page);
}

/** The page, sending a browser that runs no scripts on to its plain twin. The rest of the browsers skip a <noscript>. */
export const withPlainRefresh = (html, twin) =>
  html.replace("</head>", () => `<noscript><meta http-equiv="refresh" content="0;url=${escapeAttribute(twin)}"></noscript></head>`);

/** Where a link leads on a plain page: to its plain twin if it has one, else where it did. */
export function plainHref(href, origin) {
  if (!/^(?:\/(?!\/)|https?:)/i.test(href)) return href;
  if (!URL.canParse(href, origin)) return href;
  const url = new URL(href, origin);
  if (url.origin !== origin || url.pathname === PLAIN || url.pathname.startsWith(`${PLAIN}/`)) return href;
  return plainPath(url.pathname, url.search, url.hash) ?? href;
}

/** A page of ours to go on to after a form, or `fallback`. Never another site, whatever was sent. */
export function nextPage(value, origin, fallback = PLAIN) {
  if (typeof value !== "string" || value.length > 500 || !URL.canParse(value, origin)) return fallback;
  const url = new URL(value, origin);
  if (url.origin !== origin || !(url.pathname === PLAIN || url.pathname.startsWith(`${PLAIN}/`))) return fallback;
  return url.pathname + url.search + url.hash;
}
