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

// Links from new accounts: shown as text, not clickable, while the account is
// new (the server's author.isNew, younger than 7 days). Staff are exempt. The
// post itself is unchanged, so the edit box still has what was typed, and the
// links work by themselves once the account isn't new any more.
import { t } from "./i18n.js";

/** What decides it: the "is new" boolean and the public role. */
                             
                           
                          
 

export const hasPlainLinks = (author                               )          =>
  author?.isNew === true && author.role !== "owner" && author.role !== "admin";

// "label (address)", so a label can't hide where the link goes.
export function plainLinkText(label        , href        )         {
  return label === href ? href : `${label} (${href})`;
}

// Links inside the forum (mentions, hashtags, footnotes, /posts/…) stay links.
export const isOutboundHref = (href        )          =>
  !href.startsWith("#") && (!href.startsWith("/") || href.startsWith("//"));

export function createPlainLink(document          , text        )                  {
  const span = document.createElement("span");
  span.className = "plain-link";
  span.textContent = text;
  span.setAttribute("title", t("render.newMemberTitle"));
  return span;
}

// Swaps every outbound link under `roots` for its text. The painted first
// screen does the same (api/core/markup-dom.ts plainOutboundMarkup).
export function plainOutboundLinks(document          , roots                    )       {
  for (const root of roots) {
    for (const link of Array.from(root.querySelectorAll("a"))) {
      const href = String(link.getAttribute("href") ?? link.href);
      if (!isOutboundHref(href)) continue;
      link.replaceWith(createPlainLink(document, plainLinkText(link.textContent, href)));
    }
  }
}
