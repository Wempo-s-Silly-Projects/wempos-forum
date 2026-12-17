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

// Assign a post to an admin (Discourse-parity C2, module discourse-assign;
// api/post-assign.ts): on the post page, admins and the owner see who is on
// the post and can hand it to another admin or take it back. Members never
// get this box (or the request behind it). Everything is textContent.
import { api } from "./api.ts";
import { t } from "./i18n.ts";
import { siteModuleOptedIn } from "./site-modules.ts";

export const ASSIGN_MODULE = "discourse-assign";
export const ASSIGN_ROUTE = "/api/admin/assignments";
export type AssignRequest = (path: string, init?: { method?: string; body?: unknown }) => Promise<unknown>;
export interface AssignPerson { id: number; username: string }
export interface AssignState { assignee: AssignPerson | null; admins: AssignPerson[] }
type AssignCard = HTMLElement & { assignUi?: HTMLElement };

const text = (key: string, params?: Record<string, unknown>): string => String(t(key, params));
const defaultRequest: AssignRequest = (path, init) => api(path, init);

export const assignOn = (doc: Document): boolean => Boolean(siteModuleOptedIn(ASSIGN_MODULE, doc));
export const isStaffViewer = (viewer: { role?: unknown } | null | undefined): boolean =>
  viewer?.role === "owner" || viewer?.role === "admin";
export const assignPostPath = (postId: number | string): string => ASSIGN_ROUTE + "/post/" + String(postId);

export function readPerson(raw: unknown): AssignPerson | null {
  const row = raw as { id?: unknown; username?: unknown } | null;
  if (!row || !Number.isSafeInteger(row.id) || typeof row.username !== "string" || !row.username) return null;
  return { id: row.id as number, username: row.username };
}

export function readAssignState(data: unknown): AssignState {
  const raw = data as { assignee?: unknown; admins?: unknown } | null;
  const admins = Array.isArray(raw?.admins) ? raw.admins.map(readPerson).filter((p): p is AssignPerson => p !== null) : [];
  return { assignee: readPerson(raw?.assignee), admins };
}

function button(doc: Document, key: string, className: string): HTMLButtonElement {
  const node = doc.createElement("button");
  node.type = "button";
  node.className = className;
  node.textContent = text(key);
  return node;
}

// The staff box under a post's actions. Repaints itself after each change;
// a refused change (cap reached, not an admin) shows the server's words.
export function paintAssignControls(
  card: AssignCard, doc: Document, state: AssignState, request: AssignRequest = defaultRequest,
): HTMLElement {
  card.assignUi?.remove();
  const box = doc.createElement("div");
  box.className = "post-assign";
  const current = doc.createElement("p");
  current.className = "post-assign-current";
  current.textContent = state.assignee ? text("assign.current", { name: state.assignee.username }) : text("assign.none");
  const select = doc.createElement("select");
  select.className = "post-assign-pick";
  select.setAttribute("aria-label", text("assign.label"));
  for (const admin of state.admins) {
    const option = doc.createElement("option");
    option.value = admin.username;
    option.textContent = admin.username;
    if (state.assignee?.id === admin.id) option.selected = true;
    select.append(option);
  }
  const save = button(doc, "assign.assign", "button post-assign-save");
  const status = doc.createElement("p");
  status.className = "post-assign-status";
  status.setAttribute("role", "status");
  const path = assignPostPath(card.dataset.postId ?? "");
  const run = async (work: () => Promise<AssignPerson | null>): Promise<void> => {
    for (const node of Array.from(box.querySelectorAll("button"))) node.disabled = true;
    try {
      const assignee = await work();
      paintAssignControls(card, doc, { ...state, assignee }, request);
    } catch (error) {
      for (const node of Array.from(box.querySelectorAll("button"))) node.disabled = false;
      const message = (error as { message?: unknown } | null)?.message;
      status.textContent = typeof message === "string" && message ? message : text("assign.failed");
    }
  };
  save.addEventListener("click", () => {
    const username = select.value;
    if (!username) return;
    run(async () => readPerson(((await request(path, { method: "PUT", body: { username } })) as { assignee?: unknown } | null)?.assignee))
      .catch(() => {});
  });
  box.append(current, select, save);
  if (state.assignee) {
    const remove = button(doc, "assign.unassign", "button button-quiet post-assign-remove");
    remove.addEventListener("click", () => {
      run(async () => { await request(path, { method: "DELETE" }); return null; }).catch(() => {});
    });
    box.append(remove);
  }
  box.append(status);
  card.assignUi = box;
  const actions = card.querySelector<HTMLElement>(".post-actions");
  if (actions) actions.after(box);
  else card.append(box);
  return box;
}

// The post page: staff only, module on, one read. Resolves to the box or null.
export async function attachPostAssign(
  rootCard: unknown, doc: Document, viewer: { role?: unknown } | null | undefined,
  { request = defaultRequest }: { request?: AssignRequest } = {},
): Promise<HTMLElement | null> {
  if (!assignOn(doc) || !isStaffViewer(viewer)) return null;
  const card = rootCard as AssignCard | null;
  if (!card?.dataset?.postId) return null;
  const state = readAssignState(await request(assignPostPath(card.dataset.postId)));
  return paintAssignControls(card, doc, state, request);
}
