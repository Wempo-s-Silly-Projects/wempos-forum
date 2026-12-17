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

// Custom menu links (Discourse-parity G4, module custom-sidebar-sections;
// api/sidebar-links.ts). Two extra groups in the header's Browse menu and the
// phone's More menu: "community links" (the admins', for everyone) above
// "my links" (yours only). Also the add/remove list used by Settings (my
// links) and the desk (community links). All text goes in with textContent;
// hrefs are checked again here (forum path or https only) before painting.
import { api, fieldOf,                 } from "./api.js";
import { t } from "./i18n.js";
import { createIcon } from "./icons.js";
import { siteModuleOptedIn } from "./site-modules.js";

export const SIDEBAR_LINKS_MODULE = "custom-sidebar-sections";
export const SIDEBAR_LINKS_PATH = "/api/sidebar-links";
                                             
                                                                     
                                                                                                                                                    
                                                                                    

export const sidebarLinksOn = (doc           = globalThis.document)          => siteModuleOptedIn(SIDEBAR_LINKS_MODULE, doc);

/** A forum path ("/x", never "//x") or an https URL; anything else is dropped. */
export function safeMenuHref(raw         )                {
  if (typeof raw !== "string" || !raw || raw.length > 300 || /[\s"'<>`\\]/.test(raw)) return null;
  if (raw.startsWith("/")) return raw.startsWith("//") ? null : raw;
  return /^https:\/\/[^/?#]/i.test(raw) ? raw : null;
}

export const isExternalHref = (href        )          => !href.startsWith("/");

function readList(value         )             {
  if (!Array.isArray(value)) return [];
  return value.flatMap((row         ) => {
    const id = Number(fieldOf(row, "id"));
    const label = fieldOf(row, "label");
    const href = safeMenuHref(fieldOf(row, "href"));
    return Number.isInteger(id) && id > 0 && typeof label === "string" && label && href ? [{ id, label, href }] : [];
  });
}

/** The GET /api/sidebar-links answer, checked field by field. */
export function readMenuLinks(data         )            {
  const mine = fieldOf(data, "mine");
  const max = fieldOf(data, "max");
  return {
    community: readList(fieldOf(data, "community")),
    mine: Array.isArray(mine) ? readList(mine) : null,
    canManageCommunity: fieldOf(data, "canManageCommunity") === true,
    max: { community: Number(fieldOf(max, "community")) || 20, mine: Number(fieldOf(max, "mine")) || 10 },
  };
}

// ---- the menus ----

let loaded                                           = null;
let pending                = null;
let version = 0;

/** Changes whenever the links the menus show change (part of the nav's reuse key). */
export const menuLinksVersion = ()         => version;

/** The links for the menus right now (null until loaded, or while off). */
export const currentMenuLinks = ()                   => loaded?.links ?? null;

// Loads the links once per signed-in member (or guest); `rerender` runs when
// they arrive so the menus can draw them. Failures leave the menus as they are.
export function ensureMenuLinks(viewerKey        , rerender            , { doc = globalThis.document, request = api                 } = {})       {
  if (!sidebarLinksOn(doc)) return;
  if (loaded?.key === viewerKey || pending === viewerKey) return;
  pending = viewerKey;
  request(SIDEBAR_LINKS_PATH).then((data) => {
    if (pending !== viewerKey) return;
    loaded = { key: viewerKey, links: readMenuLinks(data) };
    version += 1;
    rerender();
  }).catch(() => {}).finally(() => {
    if (pending === viewerKey) pending = null;
  });
}

/** Forget the loaded links (after an edit) so the next nav render fetches them again. */
export function resetMenuLinks()       {
  loaded = null;
  pending = null;
  version += 1;
}

function createMenuLink(doc          , link          )                    {
  const node = doc.createElement("a");
  node.className = "button button-quiet nav-menu-item";
  node.href = link.href;
  if (isExternalHref(link.href)) {
    node.rel = "noopener noreferrer nofollow"; // i18n-ignore: link relation tokens
    node.append(createIcon(doc, "link"));
  } else {
    node.setAttribute("data-app-link", "");
  }
  const text = doc.createElement("span");
  text.textContent = link.label;
  node.append(text);
  return node;
}

function createLinkGroup(doc          , scope        , name           , links            )                 {
  const group = doc.createElement("div");
  group.className = `nav-group nav-group-links nav-group-links-${name}`;
  group.setAttribute("role", "group");
  const heading = doc.createElement("span");
  heading.className = "nav-group-label";
  heading.id = `nav-${scope}-group-links-${name}`;
  heading.textContent = t(name === "community" ? "sidebarLinks.community" : "sidebarLinks.mine");
  group.setAttribute("aria-labelledby", heading.id);
  group.append(heading, ...links.map((link) => createMenuLink(doc, link)));
  return group;
}

/** The link groups for one menu ("header" or "mobile"): community first, then mine. Empty groups are left out. */
export function createMenuLinkGroups(doc          , scope        , links                   = currentMenuLinks())                   {
  if (!links) return [];
  const groups                   = [];
  if (links.community.length) groups.push(createLinkGroup(doc, scope, "community", links.community));
  if (links.mine?.length) groups.push(createLinkGroup(doc, scope, "mine", links.mine));
  return groups;
}

// ---- the add/remove list (Settings: my links; desk: community links) ----

function node                                       (doc          , tag   , className = "", text = "")                           {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

                                                                                                                                       

export function createLinkManager(doc          , { scope, links, max, request = api                , onChange = resetMenuLinks }                    )              {
  const box = node(doc, "div", "menu-links-manager");
  const list = node(doc, "ul", "menu-links-list");
  const count = node(doc, "p", "muted menu-links-count");
  const status = node(doc, "p", "menu-links-status");
  status.setAttribute("role", "status");
  let current = [...links];

  const paint = ()       => {
    list.replaceChildren(...current.map((link) => {
      const item = node(doc, "li", "menu-links-item");
      const name = node(doc, "span", "menu-links-label", link.label);
      const where = node(doc, "span", "muted menu-links-href", link.href);
      const remove = node(doc, "button", "button button-quiet", t("sidebarLinks.remove"));
      remove.type = "button";
      remove.setAttribute("aria-label", t("sidebarLinks.removeNamed", { label: link.label }));
      remove.addEventListener("click", () => {
        remove.disabled = true;
        request(`${SIDEBAR_LINKS_PATH}/${link.id}`, { method: "DELETE" }).then(() => {
          current = current.filter((entry) => entry.id !== link.id);
          status.textContent = t("sidebarLinks.saved");
          paint();
          onChange();
        }).catch(() => {
          remove.disabled = false;
          status.textContent = t("sidebarLinks.failed");
        });
      });
      item.append(name, where, remove);
      return item;
    }));
    if (!current.length) list.append(node(doc, "li", "muted", t("sidebarLinks.none")));
    count.textContent = t("sidebarLinks.count", { count: current.length, max });
  };

  const form = node(doc, "form", "menu-links-form");
  const labelInput = node(doc, "input");
  labelInput.type = "text";
  labelInput.maxLength = 40;
  labelInput.required = true;
  labelInput.setAttribute("aria-label", t("sidebarLinks.label"));
  labelInput.placeholder = t("sidebarLinks.label");
  const hrefInput = node(doc, "input");
  hrefInput.type = "text";
  hrefInput.maxLength = 300;
  hrefInput.required = true;
  hrefInput.setAttribute("aria-label", t("sidebarLinks.href"));
  hrefInput.placeholder = "/c/general";
  const add = node(doc, "button", "button", t("sidebarLinks.add"));
  add.type = "submit";
  form.append(labelInput, hrefInput, add);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    const label = labelInput.value.trim();
    const href = hrefInput.value.trim();
    if (!label || !safeMenuHref(href)) {
      status.textContent = t("sidebarLinks.invalid");
      return;
    }
    add.disabled = true;
    request         (SIDEBAR_LINKS_PATH, { method: "POST", body: { scope, label, href } }).then((data) => {
      const id = Number(fieldOf(data, "id"));
      const saved = { id, label: String(fieldOf(data, "label") ?? label), href: safeMenuHref(fieldOf(data, "href")) ?? href };
      if (Number.isInteger(id) && id > 0) current = [...current, saved];
      labelInput.value = "";
      hrefInput.value = "";
      status.textContent = t("sidebarLinks.saved");
      paint();
      onChange();
    }).catch((error         ) => {
      const message = fieldOf(error, "message");
      status.textContent = typeof message === "string" && message ? message : t("sidebarLinks.failed");
    }).finally(() => {
      add.disabled = false;
    });
  });

  paint();
  box.append(count, list, form, status);
  return box;
}

// Settings hook: "my links" (with its h2, so the settings tabs file it under
// appearance). Goes away again if the read fails or nobody's signed in.
export async function renderMyLinksSettings(container         , doc           = globalThis.document, request               = api                )                              {
  if (!sidebarLinksOn(doc)) return null;
  const panel = node(doc, "section", "panel menu-links-panel");
  panel.append(node(doc, "h2", "", t("sidebarLinks.mine")), node(doc, "p", "muted", t("sidebarLinks.mineIntro")));
  panel.hidden = true;
  container.append(panel);
  try {
    const links = readMenuLinks(await request(SIDEBAR_LINKS_PATH));
    if (!links.mine) {
      panel.remove();
      return null;
    }
    panel.append(createLinkManager(doc, { scope: "mine", links: links.mine, max: links.max.mine, request }));
    panel.hidden = false;
    return panel;
  } catch {
    panel.remove();
    return null;
  }
}

/** The desk's community-links panel. */
export function createCommunityLinksPanel(data         , doc           = globalThis.document, request               = api                )              {
  const links = readMenuLinks(data);
  return createLinkManager(doc, { scope: "community", links: links.community, max: links.max.community, request });
}
