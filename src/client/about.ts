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

// About page (Discourse-parity D12): paints GET /api/about — the blurb, the
// staff list and the public numbers. Text only (textContent), no markup from
// the server. The route lives in routes/pages.js; this module only builds
// nodes so it can be tested without the page shell.
import { t } from "./i18n.ts";

const ROLE_KEYS: Readonly<Record<string, string>> = Object.freeze({ owner: "profile.roleOwner", admin: "profile.roleAdmin" });

interface StaffEntry { username?: unknown; role?: unknown }
export interface AboutData { name?: unknown; description?: unknown; staff?: unknown; stats?: Record<string, unknown> | null }

function add<K extends keyof HTMLElementTagNameMap>(
  document: Document, parent: Element, tagName: K, text?: string, className = "",
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tagName);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  parent.append(node);
  return node;
}

function staffList(document: Document, staff: readonly StaffEntry[]): HTMLUListElement {
  const list = document.createElement("ul");
  list.className = "about-staff";
  for (const person of staff) {
    const row = add(document, list, "li", undefined, "about-staff-row");
    const link = add(document, row, "a", String(person.username ?? ""), "about-staff-name");
    link.setAttribute("href", "/users/" + encodeURIComponent(String(person.username ?? "")));
    const roleKey = typeof person.role === "string" && Object.hasOwn(ROLE_KEYS, person.role) ? ROLE_KEYS[person.role] : null;
    if (roleKey) add(document, row, "span", t(roleKey), "about-staff-role muted");
  }
  return list;
}

function statsList(document: Document, stats: Record<string, unknown>): HTMLUListElement {
  const list = document.createElement("ul");
  list.className = "about-stats";
  const count = (value: unknown): string => String(Number(value) || 0);
  add(document, list, "li", t("about.statPosts", { total: count(stats.topics), week: count(stats.topicsWeek) }));
  add(document, list, "li", t("about.statReplies", { total: count(stats.replies), week: count(stats.repliesWeek) }));
  add(document, list, "li", t("about.statMembers", { total: count(stats.members) }));
  return list;
}

// createAboutPage(document, data) -> a <section> for main.
export function createAboutPage(document: Document, data: AboutData = {}): HTMLElement {
  const section = document.createElement("section");
  section.className = "about-page";
  add(document, section, "h2", t("about.title", { name: String(data.name ?? "") }));
  const description = String(data.description ?? "").trim();
  if (description) add(document, section, "p", description, "about-description");
  add(document, section, "h3", t("about.staffTitle"));
  const staff: readonly StaffEntry[] = Array.isArray(data.staff) ? data.staff : [];
  if (staff.length) section.append(staffList(document, staff));
  else add(document, section, "p", t("about.staffNone"), "empty-state");
  add(document, section, "h3", t("about.statsTitle"));
  section.append(statsList(document, data.stats ?? {}));
  return section;
}
