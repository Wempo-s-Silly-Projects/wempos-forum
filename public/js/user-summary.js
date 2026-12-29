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

// User summary (Discourse-parity D6, module user-summary; api/user-summary.ts):
// a "summary" section on the profile, under the bio and above recent posts.
// Counts, then top posts, top replies and the boards the member posts in
// most. It fetches its own payload and never blocks the profile render; a
// closed summary (block, hidden profile, ban) or a failed read just leaves
// the section out. All text goes in with textContent.
import { api, fieldOf } from "./api.js";
import { boardLabel } from "./boards.js";
import { t } from "./i18n.js";
import { formatJoinedDate, threadExcerpt, threadPath } from "./profile-extras.js";
import { siteModuleOptedIn } from "./site-modules.js";

export const USER_SUMMARY_MODULE = "user-summary";
const ROUTE = "/api/user-summary/";

export const userSummaryOn = (doc                       = globalThis.document)          => siteModuleOptedIn(USER_SUMMARY_MODULE, doc);

const STAT_KEYS = [
  ["posts", "userSummary.posts"],
  ["replies", "userSummary.replies"],
  ["likesReceived", "userSummary.likesReceived"],
  ["likesGiven", "userSummary.likesGiven"],
]         ;
const FEEDBACK_STATS                      = new Set(["likesReceived", "likesGiven"]);

// The api/user-summary.ts payload rows; fields are read defensively.
                              
              
                  
                 
                    
                  
 
                        
                 
                 
 

function textNode                                       (doc          , tag   , className        , text        )                           {
  const node = doc.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

export function itemPath(item                                    )         {
  const base = threadPath(item.rootId);
  return Number(item.id) === Number(item.rootId) ? base : base + "#reply-" + Number(item.id);
}

function createStats(doc          , stats         )                   {
  const list = doc.createElement("dl");
  list.className = "user-summary-stats";
  for (const [field, key] of STAT_KEYS) {
    // Like counts the server held back (Australian visitors) get no cell.
    if (FEEDBACK_STATS.has(field) && fieldOf(stats, field) === undefined) continue;
    const cell = doc.createElement("div");
    cell.className = "user-summary-stat";
    cell.append(textNode(doc, "dt", "user-summary-stat-label", t(key)),
      textNode(doc, "dd", "user-summary-stat-value", String(Number(fieldOf(stats, field) ?? 0))));
    list.append(cell);
  }
  return list;
}

function createItems(doc          , titleKey        , items                        , locale                    )                 {
  const block = doc.createElement("div");
  block.className = "user-summary-block";
  block.append(textNode(doc, "h3", "user-summary-heading", t(titleKey)));
  const list = doc.createElement("ul");
  list.className = "user-summary-list";
  if (!items.length) list.append(textNode(doc, "li", "empty-state", t("userSummary.empty")));
  for (const item of items) {
    const row = doc.createElement("li");
    row.className = "user-summary-item";
    const link = doc.createElement("a");
    link.className = "user-summary-link";
    link.href = itemPath(item);
    link.setAttribute("data-app-link", "");
    link.textContent = threadExcerpt(item.body) || t("profile.threadUntitled");
    const when = doc.createElement("time");
    when.className = "user-summary-time";
    when.dateTime = item.createdAt;
    when.textContent = formatJoinedDate(item.createdAt, locale);
    row.append(link);
    if (item.likes !== undefined) row.append(textNode(doc, "span", "user-summary-likes", t("userSummary.likeCount", { count: Number(item.likes) })));
    row.append(when);
    list.append(row);
  }
  block.append(list);
  return block;
}

function createBoards(doc          , boards                         )                 {
  const block = doc.createElement("div");
  block.className = "user-summary-block";
  block.append(textNode(doc, "h3", "user-summary-heading", t("userSummary.topBoards")));
  const list = doc.createElement("ul");
  list.className = "user-summary-list";
  if (!boards.length) list.append(textNode(doc, "li", "empty-state", t("userSummary.empty")));
  for (const entry of boards) {
    const row = doc.createElement("li");
    row.className = "user-summary-item";
    const link = doc.createElement("a");
    link.className = "user-summary-link";
    link.href = "/c/" + encodeURIComponent(String(entry.board));
    link.setAttribute("data-app-link", "");
    link.textContent = boardLabel(String(entry.board));
    row.append(link, textNode(doc, "span", "user-summary-count", String(Number(entry.count))));
    list.append(row);
  }
  block.append(list);
  return block;
}

// The section for an available summary payload.
export function createUserSummary(doc          , summary         , locale         )              {
  const section = doc.createElement("section");
  section.className = "user-summary";
  section.append(textNode(doc, "h2", "user-summary-title", t("userSummary.title")), createStats(doc, fieldOf(summary, "stats")));
  const list = (key        ) => {
    const value = fieldOf(summary, key);
    return Array.isArray(value) ? value : [];
  };
  section.append(
    createItems(doc, "userSummary.topPosts", list("topPosts"), locale),
    createItems(doc, "userSummary.topReplies", list("topReplies"), locale),
    createBoards(doc, list("topBoards")),
  );
  return section;
}

// Appends a placeholder at once (so the order holds whichever fetch lands
// first), then fills or removes it. Resolves to the section, or null.
export async function renderUserSummary(
  container         ,
  profile                                                 ,
  doc          ,
  { request = api, locale, isCurrent = () => true }   
                                                 
                    
                              
    = {},
)                              {
  if (!userSummaryOn(doc) || !profile?.username) return null;
  const slot = doc.createElement("div");
  slot.className = "user-summary-slot";
  container.append(slot);
  let summary         ;
  try {
    summary = await request(ROUTE + encodeURIComponent(profile.username));
  } catch {
    summary = null;
  }
  if (!isCurrent() || !fieldOf(summary, "available")) {
    slot.remove();
    return null;
  }
  const section = createUserSummary(doc, summary, locale);
  slot.replaceWith(section);
  return section;
}
