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

// Extra links in the menus (module custom-sidebar-sections): the community's,
// picked by the admins, and the member's own.
import { api } from "./api.js";
import { el } from "./dom.js";
import { t } from "./i18n.js";
import { icon } from "./icons.js";
import { moduleOptedIn } from "./site.js";

const MAX_HREF = 300;
const UNSAFE = /[\s"'<>`\\]/;

/** A page here ("/x", never "//x") or an https address, else null. */
export function safeMenuHref(raw) {
  if (typeof raw !== "string" || !raw || raw.length > MAX_HREF || UNSAFE.test(raw)) return null;
  if (raw.startsWith("/")) return raw.startsWith("//") ? null : raw;
  return /^https:\/\/[^/?#]/i.test(raw) ? raw : null;
}

/** [{ id, label, href }] without anything that isn't a link. */
export const readMenuLinks = (rows) => (Array.isArray(rows) ? rows : [])
  .map((row) => ({ id: Number(row?.id), label: row?.label, href: safeMenuHref(row?.href) }))
  .filter(({ id, label, href }) => Number.isInteger(id) && id > 0 && typeof label === "string" && label !== "" && href !== null);

let shown = { viewer: null, links: {} };
let asking = null;
let version = 0;

/** Goes up when the links in the menus change. */
export const menuLinksVersion = () => version;

/** Asks once per viewer; changed() runs when there's something to draw. */
export async function loadMenuLinks(viewer, changed) {
  if (!moduleOptedIn("custom-sidebar-sections") || shown.viewer === viewer || asking === viewer) return;
  asking = viewer;
  try {
    const answer = await api("/api/sidebar-links");
    // Somebody else signed in meanwhile, or a link was edited.
    if (asking !== viewer) return;
    shown = { viewer, links: { community: readMenuLinks(answer?.community), mine: readMenuLinks(answer?.mine) } };
    version += 1;
    changed();
  } catch {
    // Then the menus just don't have them.
  } finally {
    if (asking === viewer) asking = null;
  }
}

/** After an edit: the next menu asks again. */
export function forgetMenuLinks() {
  shown = { viewer: null, links: {} };
  asking = null;
  version += 1;
}

function menuLink({ label, href }) {
  const outside = !href.startsWith("/");
  return el("a", { class: "button button-quiet nav-menu-item", href, rel: outside ? "noopener noreferrer nofollow" : null, "data-app-link": !outside },
    outside && icon("link"), el("span", { text: label }));
}

/** group(name, heading, entries, class) draws one group of a menu. */
export const menuLinkGroups = (group) => ["community", "mine"].filter((name) => shown.links[name]?.length)
  .map((name) => group(`links-${name}`, t(`sidebarLinks.${name}`), shown.links[name].map(menuLink), "nav-group-links"));
