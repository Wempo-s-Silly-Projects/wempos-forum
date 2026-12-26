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

// Policy posts (Discourse-parity C7, module discourse-policy; api/policy.ts):
// a box under a policy post with the accepted count and an "I accept"
// button; admins also get "make this a policy", "ask everyone again", a
// two-click "stop the policy" and the list of who accepted. All text goes in
// with textContent.
import { api, fieldOf, type ApiOptions } from "./api.ts";
import { t } from "./i18n.ts";
import { siteModuleOptedIn } from "./site-modules.ts";

export const POLICY_MODULE = "discourse-policy";
const ROUTE = "/api/policy";

/** GET /api/policy?post= (api/policy.ts). */
export interface PolicyState {
  policy?: { version?: unknown; acceptedCount?: unknown; accepted?: unknown; members?: unknown } | null;
  canManage?: boolean;
  canAccept?: boolean;
}

/** The root card, plus the box this module added (a plain JS property). */
export interface PolicyCard extends HTMLElement {
  policyBox?: HTMLElement | undefined;
}

type PolicyRequest = <T = unknown>(path: string, options?: ApiOptions) => Promise<T>;

export const policyOn = (doc: Document = globalThis.document): boolean => siteModuleOptedIn(POLICY_MODULE, doc);

const postIdOf = (card: unknown): string => String(fieldOf(fieldOf(card, "dataset"), "postId") ?? "");

export function memberNames(members: unknown): string[] {
  if (!Array.isArray(members)) return [];
  return members.map((member) => fieldOf(member, "username")).filter((name): name is string => typeof name === "string" && name !== "");
}

function makeButton(doc: Document, label: string, onClick: () => void, extra = "button-secondary"): HTMLButtonElement {
  const button = doc.createElement("button");
  button.type = "button";
  button.className = "button " + extra + " policy-button";
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
}

function textNode<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, className: string, text: string): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function membersList(doc: Document, members: unknown): HTMLDetailsElement {
  const details = doc.createElement("details");
  details.className = "policy-members";
  details.append(textNode(doc, "summary", "policy-members-title", t("policy.members")));
  const names = memberNames(members);
  if (!names.length) {
    details.append(textNode(doc, "p", "policy-members-none", t("policy.noMembers")));
    return details;
  }
  const list = doc.createElement("ul");
  for (const name of names) list.append(textNode(doc, "li", "policy-member", name));
  details.append(list);
  return details;
}

// Builds (or rebuilds) the box from a state; each action repaints from the
// state the server sends back.
export function paintPolicy(rootCard: PolicyCard, doc: Document, state: PolicyState, { request = api }: { request?: PolicyRequest } = {}): HTMLElement | null {
  rootCard.policyBox?.remove();
  rootCard.policyBox = undefined;
  const policy = state.policy ?? null;
  if (!policy && !state.canManage) return null;
  const box = doc.createElement("section");
  box.className = "policy-box";
  const status = textNode(doc, "p", "policy-status", "");
  status.setAttribute("role", "status");
  const path = ROUTE + "?post=" + encodeURIComponent(postIdOf(rootCard));
  const body = { post: Number(postIdOf(rootCard)) };
  const run = (call: () => Promise<unknown>) => async () => {
    for (const node of Array.from(box.querySelectorAll("button"))) node.disabled = true;
    try {
      const next = (await call()) as PolicyState;
      const fresh = paintPolicy(rootCard, doc, next ?? {}, { request });
      const freshStatus = fresh?.querySelector(".policy-status");
      if (freshStatus) freshStatus.textContent = t("policy.saved");
    } catch {
      for (const node of Array.from(box.querySelectorAll("button"))) node.disabled = false;
      status.textContent = t("policy.failed");
    }
  };
  if (!policy) {
    box.append(makeButton(doc, t("policy.make"), run(() => request(ROUTE, { method: "PUT", body }))), status);
    rootCard.append(box);
    rootCard.policyBox = box;
    return box;
  }
  box.append(textNode(doc, "h3", "policy-title", t("policy.title")));
  box.append(textNode(doc, "p", "policy-meta",
    t("policy.version", { version: String(Number(policy.version) || 1) }) + " · " +
    t("policy.count", { count: String(Number(policy.acceptedCount) || 0) })));
  if (policy.accepted === true) box.append(textNode(doc, "p", "policy-accepted", t("policy.accepted")));
  else if (state.canAccept) box.append(makeButton(doc, t("policy.accept"), run(() => request(ROUTE + "/accept", { method: "POST", body })), "button-primary"));
  else box.append(textNode(doc, "p", "policy-sign-in", t("policy.signIn")));
  if (state.canManage) {
    box.append(makeButton(doc, t("policy.bump"), run(() => request(ROUTE + "/bump", { method: "POST", body }))));
    let armed = false;
    const stopButton = makeButton(doc, t("policy.stop"), () => {
      if (!armed) {
        armed = true;
        stopButton.textContent = t("policy.stopConfirm");
        return;
      }
      void run(() => request(path, { method: "DELETE" }))();
    });
    box.append(stopButton, membersList(doc, policy.members));
  }
  box.append(status);
  rootCard.append(box);
  rootCard.policyBox = box;
  return box;
}

// The post page: one read, then paint. Resolves to the state (or null).
export async function attachPolicyControls(
  rootCard: HTMLElement | null | undefined,
  doc: Document,
  { request = api }: { request?: PolicyRequest } = {},
): Promise<PolicyState | null> {
  if (!policyOn(doc) || !rootCard || !postIdOf(rootCard)) return null;
  const state = await request<PolicyState | null>(ROUTE + "?post=" + encodeURIComponent(postIdOf(rootCard)));
  if (!state) return null;
  paintPolicy(rootCard, doc, state, { request });
  return state;
}
