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

// Links from a new account are text, not something to click: spammers sign up,
// post their link and leave. It lasts as long as author.isNew does (7 days)
// and never touches what's stored, so the links start working by themselves.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";

/** Whether this author's links stay text. Staff's always work. */
export const hasPlainLinks = (author) => author?.isNew === true && author.role !== "owner" && author.role !== "admin";

export const plainLink = (text) => el("span", { class: "plain-link", title: t("render.newMemberTitle"), text });

const staysHere = (href) => href.startsWith("#") || (href.startsWith("/") && !href.startsWith("//"));

/** Every link out of the forum in these elements becomes "label (address)", so a label can't hide the address. */
export function plainOutboundLinks(elements) {
  for (const link of elements.flatMap((element) => [...element.querySelectorAll("a[href]")])) {
    const href = link.getAttribute("href");
    if (staysHere(href)) continue;
    link.replaceWith(plainLink(link.textContent === href ? href : `${link.textContent} (${href})`));
  }
}
