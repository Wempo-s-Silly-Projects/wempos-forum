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

// Assigned posts on the desk (Discourse-parity C2, module discourse-assign;
// api/post-assign.ts): what's been handed to you first, then everyone's, each
// with a link to the post, who has it, and unassign. Everything is textContent.
import { api } from "../api.js";
import { currentLocale, t } from "../i18n.js";
import { readPerson,                   } from "../post-assign.js";

export const ASSIGN_MODULE = "discourse-assign";
export const ASSIGNMENTS_PATH = "/api/admin/assignments";
                                                                                                                
                                  
                                                                                
                                             
 
                                                                                    

const text = (key        , params                          )         => String(t(key, params));
const defaultRequest                     = (path, init) => api(path, init);

function readEntry(raw         )                         {
  if (!raw || typeof raw !== "object") return null;
  const row = raw                           ;
  const assignee = readPerson(row.assignee);
  if (!Number.isSafeInteger(row.id) || !Number.isSafeInteger(row.rootId) || !assignee || typeof row.author !== "string") return null;
  return {
    id: row.id          ,
    rootId: row.rootId          ,
    isReply: row.isReply === true,
    author: row.author,
    preview: typeof row.preview === "string" ? row.preview : "",
    assignee,
    assignedAt: typeof row.assignedAt === "string" ? row.assignedAt : "",
  };
}

export function readAssignments(data         )                  {
  const pick = (key        )                    => {
    const list = (data                                  )?.[key];
    return Array.isArray(list) ? list.map(readEntry).filter((entry)                           => entry !== null) : [];
  };
  return { mine: pick("mine"), all: pick("all") };
}

function dateText(iso        )         {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString(currentLocale());
}

function node                                       (doc          , tag   , value         , className         )                           {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

function row(doc          , entry                 , reload            , request                    )                {
  const item = node(doc, "li", undefined, "assignment-row");
  const link = node(doc, "a", text(entry.isReply ? "assign.reply" : "assign.post", { author: entry.author }), "assignment-link");
  link.setAttribute("href", "/posts/" + entry.rootId);
  const meta = node(doc, "p", text("assign.with", { assignee: entry.assignee.username }) + " · " + dateText(entry.assignedAt), "assignment-meta");
  const preview = node(doc, "p", entry.preview, "assignment-preview");
  const remove = node(doc, "button", text("assign.unassign"), "button button-quiet assignment-remove");
  remove.type = "button";
  remove.addEventListener("click", () => {
    remove.disabled = true;
    request(ASSIGNMENTS_PATH + "/post/" + entry.id, { method: "DELETE" }).then(reload, () => {
      remove.disabled = false;
      remove.textContent = text("assign.failed");
    });
  });
  item.append(link, meta, preview, remove);
  return item;
}

function list(doc          , headingKey        , entries                   , reload            , request                    )              {
  const section = node(doc, "section", undefined, "assignment-list");
  section.append(node(doc, "h2", text(headingKey)));
  if (!entries.length) {
    section.append(node(doc, "p", text("assign.empty"), "assignment-empty"));
    return section;
  }
  const items = node(doc, "ul");
  for (const entry of entries) items.append(row(doc, entry, reload, request));
  section.append(items);
  return section;
}

// createAssignmentsPanel(data, doc, request) -> the panel; unassign reloads it.
export function createAssignmentsPanel(data         , doc          , request                     = defaultRequest)              {
  const panel = node(doc, "div", undefined, "assignments-panel");
  const paint = (lists                 )       => {
    const reload = ()       => {
      request(ASSIGNMENTS_PATH).then((next) => paint(readAssignments(next)), () => {});
    };
    panel.replaceChildren(list(doc, "assign.mine", lists.mine, reload, request), list(doc, "assign.all", lists.all, reload, request));
  };
  paint(readAssignments(data));
  return panel;
}
