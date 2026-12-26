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

// The admin panel's own host (api/admin-host.ts). The worker stamps
// <meta name="admin-origin"> and <meta name="site-origin"> into the page when
// the desk lives on its own host; without them the desk stays at /admin.
const metaOrigin = (name        , doc                      )         => {
  const content = doc?.querySelector?.                 (`meta[name="${name}"]`)?.content;
  return typeof content === "string" ? content : "";
};

export const adminOrigin = (doc = globalThis.document) => metaOrigin("admin-origin", doc);
export const forumOrigin = (doc = globalThis.document) => metaOrigin("site-origin", doc);

// onAdminHost() -> true on the admin panel's host.
export function onAdminHost(loc = globalThis.location, doc = globalThis.document) {
  const admin = adminOrigin(doc);
  return Boolean(admin) && loc?.origin === admin;
}

// deskHref(path) -> where a desk link points: the admin host when there is
// one (a plain cross-origin link the router leaves alone), else the path.
export function deskHref(path = "/admin", loc = globalThis.location, doc = globalThis.document) {
  const admin = adminOrigin(doc);
  return admin && loc?.origin !== admin ? admin + path : path;
}

// otherHostUrl(route, loc) -> the full URL this route belongs on when it is
// on the wrong host, or "" when it belongs here.
export function otherHostUrl(routeName        , loc = globalThis.location, doc = globalThis.document) {
  const admin = adminOrigin(doc);
  const forum = forumOrigin(doc);
  if (!admin || !forum || !loc) return "";
  const here = loc.pathname + loc.search + loc.hash;
  if (routeName === "admin") return loc.origin === admin ? "" : admin + here;
  return loc.origin === admin ? forum + here : "";
}

// Paths only the Worker answers (the sign-in handoff, the site lock). A click on one must
// be a real page load: the router would treat it as a forum page and, on the
// admin host, bounce it to the forum host, where it is a 404.
export function isServerOnlyPath(pathname        )          {
  return pathname.startsWith("/admin-handoff/") || pathname === "/site-lock";
}

// The admin host's sign-in: a trip through the forum (api/admin-host.ts).
export function handoffStartHref(loc = globalThis.location) {
  return "/admin-handoff/start?next=" + encodeURIComponent(loc?.pathname || "/admin");
}
