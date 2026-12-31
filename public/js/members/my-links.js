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

// Your own links in the browse menu (module custom-sidebar-sections).
import { api } from "../core/api.js";
import { el, panel } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { forgetMenuLinks, readMenuLinks, safeMenuHref } from "../core/menu-links.js";
import { moduleOptedIn } from "../core/site.js";

const LINKS = "/api/sidebar-links";
const DEFAULT_MAX = 10;

function manager(first, max) {
  let links = first;
  const count = el("p", { class: "muted menu-links-count" });
  const list = el("ul", { class: "menu-links-list" });
  const status = el("p", { class: "menu-links-status", role: "status" });

  const row = ({ id, label, href }) => {
    const remove = el("button", { type: "button", class: "button button-quiet", icon: "trash", "aria-label": t("sidebarLinks.removeNamed", { label }), text: t("sidebarLinks.remove") });
    remove.addEventListener("click", async () => {
      remove.disabled = true;
      try {
        await api(`${LINKS}/${id}`, { method: "DELETE" });
        changed(links.filter((link) => link.id !== id));
      } catch {
        remove.disabled = false;
        status.textContent = t("sidebarLinks.failed");
      }
    });
    return el("li", { class: "menu-links-item" }, el("span", { class: "menu-links-label", text: label }), el("span", { class: "muted menu-links-href", text: href }), remove);
  };
  const paint = () => {
    list.replaceChildren(...(links.length ? links.map(row) : [el("li", { class: "muted", text: t("sidebarLinks.none") })]));
    count.textContent = t("sidebarLinks.count", { count: links.length, max });
  };
  function changed(now) {
    links = now;
    status.textContent = t("sidebarLinks.saved");
    paint();
    forgetMenuLinks();
  }

  const name = el("input", { type: "text", maxlength: 40, required: true, "aria-label": t("sidebarLinks.label"), placeholder: t("sidebarLinks.label") });
  const where = el("input", { type: "text", maxlength: 300, required: true, "aria-label": t("sidebarLinks.href"), placeholder: "/c/general" });
  const add = el("button", { type: "submit", class: "button button-primary", icon: "plus", text: t("sidebarLinks.add") });
  const form = el("form", { class: "menu-links-form" }, name, where, add);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const [label, href] = [name.value.trim(), where.value.trim()];
    if (!label || !safeMenuHref(href)) {
      status.textContent = t("sidebarLinks.invalid");
      return;
    }
    add.disabled = true;
    try {
      const saved = await api(LINKS, { method: "POST", body: { scope: "mine", label, href } });
      form.reset();
      changed([...links, ...readMenuLinks([{ label, href, ...saved }])]);
    } catch (error) {
      status.textContent = error.message || t("sidebarLinks.failed");
    }
    add.disabled = false;
  });

  paint();
  return el("div", { class: "menu-links-manager" }, count, list, form, status);
}

/** Null when the module is off or the links can't be read. */
export async function linksPanel() {
  if (!moduleOptedIn("custom-sidebar-sections")) return null;
  const answer = await api(LINKS).catch(() => null);
  if (!Array.isArray(answer?.mine)) return null;
  const node = panel({ icon: "link", text: t("sidebarLinks.mine") }, t("sidebarLinks.mineIntro"), manager(readMenuLinks(answer.mine), Number(answer.max?.mine) || DEFAULT_MAX));
  node.classList.add("menu-links-panel");
  return node;
}
