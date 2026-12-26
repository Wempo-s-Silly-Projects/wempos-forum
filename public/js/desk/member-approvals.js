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

// Member approval on the desk (Discourse-parity E3, module must-approve-users;
// api/member-approval.ts): the people waiting to get in, each with approve and
// reject, and the people already turned away, each with approve. Reject signs
// the member out but never deletes the account. Everything is textContent.
import { api } from "../api.js";
import { currentLocale, t } from "../i18n.js";

export const MEMBER_APPROVAL_MODULE = "must-approve-users";
export const MEMBER_APPROVALS_PATH = "/api/admin/member-approvals";
                                                                                                             
                                                    
                                
                                                                            
 
                                                                                      

const text = (key        , params                          )         => String(t(key, params));
const defaultRequest                  = (path, init) => api(path, init);

function readEntry(raw         )                       {
  if (!raw || typeof raw !== "object") return null;
  const row = raw                           ;
  if (!Number.isSafeInteger(row.id) || typeof row.username !== "string" || typeof row.createdAt !== "string") return null;
  return {
    id: row.id          ,
    username: row.username,
    createdAt: row.createdAt,
    decidedAt: typeof row.decidedAt === "string" ? row.decidedAt : null,
  };
}

// readQueue(data) -> both lists, dropping anything that isn't a well-formed row.
export function readQueue(data         )                {
  const pick = (key        )                  => {
    const list = (data                                  )?.[key];
    return Array.isArray(list) ? list.map(readEntry).filter((entry)                         => entry !== null) : [];
  };
  return { pending: pick("pending"), rejected: pick("rejected") };
}

export const decisionPath = (id        , decision                  )         =>
  MEMBER_APPROVALS_PATH + "/" + String(id) + "/" + decision;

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

// createMemberApprovalsPanel(data, doc, request) -> the panel; buttons
// reload it from the server after each decision.
export function createMemberApprovalsPanel(data         , doc          , request                  = defaultRequest)              {
  const panel = node(doc, "div", undefined, "member-approvals");
  const status = node(doc, "p", "", "member-approvals-status");
  status.setAttribute("role", "status");
  const pendingList = node(doc, "ul", undefined, "member-approvals-pending");
  const rejectedList = node(doc, "ul", undefined, "member-approvals-rejected");
  panel.append(status, node(doc, "h2", text("memberApprovals.pendingTitle")), pendingList,
    node(doc, "h2", text("memberApprovals.rejectedTitle")), rejectedList);

  const decide = async (entry               , decision                  , button                   )                => {
    button.disabled = true;
    status.textContent = "";
    try {
      await request(decisionPath(entry.id, decision), { method: "POST" });
      status.textContent = text(decision === "approve" ? "memberApprovals.approved" : "memberApprovals.rejected", { username: entry.username });
      paint(readQueue(await request(MEMBER_APPROVALS_PATH)));
    } catch (error) {
      status.textContent = error instanceof Error && error.message ? error.message : text("memberApprovals.failed");
      button.disabled = false;
    }
  };

  const row = (entry               , decisions                    , whenKey        )                => {
    const item = node(doc, "li", undefined, "member-approvals-row");
    item.append(node(doc, "strong", entry.username),
      node(doc, "span", " " + text(whenKey, { date: dateText(entry.decidedAt ?? entry.createdAt) }), "muted"));
    for (const decision of decisions) {
      const button = node(doc, "button", text(decision === "approve" ? "memberApprovals.approve" : "memberApprovals.reject"),
        decision === "approve" ? "button" : "button button-danger");
      button.type = "button";
      button.addEventListener("click", () => { void decide(entry, decision, button); });
      item.append(button);
    }
    return item;
  };

  function paint(queue               )       {
    pendingList.replaceChildren(...(queue.pending.length
      ? queue.pending.map((entry) => row(entry, ["approve", "reject"], "memberApprovals.signedUp"))
      : [node(doc, "li", text("memberApprovals.nonePending"), "muted")]));
    rejectedList.replaceChildren(...(queue.rejected.length
      ? queue.rejected.map((entry) => row(entry, ["approve"], "memberApprovals.rejectedOn"))
      : [node(doc, "li", text("memberApprovals.noneRejected"), "muted")]));
  }

  paint(readQueue(data));
  return panel;
}
