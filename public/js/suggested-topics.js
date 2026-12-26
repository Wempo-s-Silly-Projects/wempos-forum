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

// Suggested posts (Discourse-parity A14, opt-in module "suggested-topics"):
// a short "keep reading" list under a post. Server side:
// api/suggested-topics.ts (same visibility filters as the feed).
import { t } from "./i18n.js";
import { siteModuleOptedIn } from "./site-modules.js";

export const SUGGESTED_TOPICS_MODULE = "suggested-topics";
export const suggestedTopicsOn = (doc = globalThis.document) => siteModuleOptedIn(SUGGESTED_TOPICS_MODULE, doc);
export const suggestedPath = (id         )         => "/api/posts/" + Number(id) + "/suggested";

// <section><h2/><ul><li><a>excerpt</a> <span>by name</span></li></ul></section>,
// or null when there is nothing to suggest. Text only, never markup.
/** One suggestion row; nothing about it is trusted. */
                         
                        
                             
                            
 

export function createSuggestedList(doc          , posts         )                     {
  const rows                                                = Array.isArray(posts) ? posts : [];
  const shown = rows.filter((post)                        => Number.isSafeInteger(Number(post?.id)) && Number(post?.id) > 0);
  if (!shown.length) return null;
  const section = doc.createElement("section");
  section.className = "suggested-topics";
  const heading = doc.createElement("h2");
  heading.textContent = t("suggestedTopics.title");
  const list = doc.createElement("ul");
  list.className = "suggested-topics-list";
  for (const post of shown) {
    const item = doc.createElement("li");
    const link = doc.createElement("a");
    link.href = "/posts/" + Number(post.id);
    link.textContent = String(post.excerpt ?? "").trim() || t("suggestedTopics.untitled");
    item.append(link);
    if (post.author) {
      const by = doc.createElement("span");
      by.className = "suggested-topics-by";
      by.textContent = t("suggestedTopics.by", { name: String(post.author) });
      item.append(" ", by);
    }
    list.append(item);
  }
  section.append(heading, list);
  return section;
}
