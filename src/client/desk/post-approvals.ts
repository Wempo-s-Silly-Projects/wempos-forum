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

// Held posts on the desk (Discourse-parity F1, module approve-post-count;
// api/post-approvals.ts): new members' posts and replies waiting for an
// admin, each with a preview, a link, approve and reject, and the ones
// already turned away, each with approve. Rejecting keeps the post hidden;
// nothing is deleted. Everything is textContent.
import { api } from "../api.ts";
import { currentLocale, t } from "../i18n.ts";

export const POST_APPROVAL_MODULE = "approve-post-count";
export const POST_APPROVALS_PATH = "/api/admin/post-approvals";
export type HeldPostRequest = (path: string, init?: { method?: string; body?: unknown }) => Promise<unknown>;
export type HeldPostDecision = "approve" | "reject";
export interface HeldPostEntry {
  id: number; isReply: boolean; username: string; preview: string; createdAt: string; decidedAt: string | null;
}
export interface HeldPostQueue { pending: HeldPostEntry[]; rejected: HeldPostEntry[] }

const text = (key: string, params?: Record<string, unknown>): string => String(t(key, params));
const defaultRequest: HeldPostRequest = (path, init) => api(path, init);

function readEntry(raw: unknown): HeldPostEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  if (!Number.isSafeInteger(row.id) || typeof row.username !== "string" || typeof row.createdAt !== "string") return null;
  return {
    id: row.id as number,
    isReply: row.isReply === true,
    username: row.username,
    preview: typeof row.preview === "string" ? row.preview : "",
    createdAt: row.createdAt,
    decidedAt: typeof row.decidedAt === "string" ? row.decidedAt : null,
  };
}

// readHeldQueue(data) -> both lists, dropping anything that isn't a well-formed row.
export function readHeldQueue(data: unknown): HeldPostQueue {
  const pick = (key: string): HeldPostEntry[] => {
    const list = (data as Record<string, unknown> | null)?.[key];
    return Array.isArray(list) ? list.map(readEntry).filter((entry): entry is HeldPostEntry => entry !== null) : [];
  };
  return { pending: pick("pending"), rejected: pick("rejected") };
}

export const heldDecisionPath = (id: number, decision: HeldPostDecision): string =>
  POST_APPROVALS_PATH + "/" + String(id) + "/" + decision;

function dateText(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString(currentLocale());
}

function node<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, value?: string, className?: string): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

// createPostApprovalsPanel(data, doc, request) -> the panel; buttons reload
// it from the server after each decision.
export function createPostApprovalsPanel(data: unknown, doc: Document, request: HeldPostRequest = defaultRequest): HTMLElement {
  const panel = node(doc, "div", undefined, "post-approvals");
  const status = node(doc, "p", "", "post-approvals-status");
  status.setAttribute("role", "status");
  const pendingList = node(doc, "ul", undefined, "post-approvals-pending");
  const rejectedList = node(doc, "ul", undefined, "post-approvals-rejected");
  panel.append(status, node(doc, "h2", text("postApprovals.pendingTitle")), pendingList,
    node(doc, "h2", text("postApprovals.rejectedTitle")), rejectedList);

  const decide = async (entry: HeldPostEntry, decision: HeldPostDecision, button: HTMLButtonElement): Promise<void> => {
    button.disabled = true;
    status.textContent = "";
    try {
      await request(heldDecisionPath(entry.id, decision), { method: "POST" });
      status.textContent = text(decision === "approve" ? "postApprovals.approved" : "postApprovals.rejected", { username: entry.username });
      paint(readHeldQueue(await request(POST_APPROVALS_PATH)));
    } catch (error) {
      status.textContent = error instanceof Error && error.message ? error.message : text("postApprovals.failed");
      button.disabled = false;
    }
  };

  const row = (entry: HeldPostEntry, decisions: HeldPostDecision[]): HTMLLIElement => {
    const item = node(doc, "li", undefined, "post-approvals-row");
    const kind = text(entry.isReply ? "postApprovals.reply" : "postApprovals.post");
    const when = dateText(entry.decidedAt ?? entry.createdAt);
    const link = node(doc, "a", text("postApprovals.open"));
    link.href = "/posts/" + String(entry.id);
    item.append(node(doc, "strong", entry.username),
      node(doc, "span", " " + text("postApprovals.meta", { kind, date: when }), "muted"),
      node(doc, "p", entry.preview, "post-approvals-preview"), link);
    for (const decision of decisions) {
      const button = node(doc, "button", text(decision === "approve" ? "postApprovals.approve" : "postApprovals.reject"),
        decision === "approve" ? "button" : "button button-danger");
      button.type = "button";
      button.addEventListener("click", () => { void decide(entry, decision, button); });
      item.append(button);
    }
    return item;
  };

  function paint(queue: HeldPostQueue): void {
    pendingList.replaceChildren(...(queue.pending.length
      ? queue.pending.map((entry) => row(entry, ["approve", "reject"]))
      : [node(doc, "li", text("postApprovals.nonePending"), "muted")]));
    rejectedList.replaceChildren(...(queue.rejected.length
      ? queue.rejected.map((entry) => row(entry, ["approve"]))
      : [node(doc, "li", text("postApprovals.noneRejected"), "muted")]));
  }

  paint(readHeldQueue(data));
  return panel;
}
