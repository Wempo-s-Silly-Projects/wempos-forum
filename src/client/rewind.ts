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

// Year in review (Discourse-parity C11, module discourse-rewind;
// api/rewind.ts): a recap card on your OWN profile, with a button per year you
// were around for. It fetches its own payload and never blocks the profile
// render; a failed read just leaves the card out. All text goes in with
// textContent, month names come from Intl in the reader's locale.
import { api, fieldOf } from "./api.ts";
import { boardLabel } from "./boards.ts";
import { t } from "./i18n.ts";
import { threadExcerpt, threadPath } from "./profile-extras.ts";
import { siteModuleOptedIn } from "./site-modules.ts";

export const REWIND_MODULE = "discourse-rewind";
const ROUTE = "/api/me/rewind";

export const rewindOn = (doc: Document | undefined = globalThis.document): boolean => siteModuleOptedIn(REWIND_MODULE, doc);
export const rewindPath = (year?: number): string => (year ? ROUTE + "?year=" + year : ROUTE);

const STAT_KEYS = [
  ["posts", "userSummary.posts"],
  ["replies", "userSummary.replies"],
  ["likesReceived", "userSummary.likesReceived"],
  ["likesGiven", "userSummary.likesGiven"],
  ["activeDays", "rewind.activeDays"],
] as const;

/** 1-12 as a month name in the reader's locale (UTC, so it never slips a month). */
export function monthName(month: number, locale?: string): string {
  try {
    return new Intl.DateTimeFormat(locale || undefined, { month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(2024, month - 1, 1)));
  } catch {
    return String(month);
  }
}

const years = (value: unknown): number[] =>
  (Array.isArray(value) ? value : []).map(Number).filter((year) => Number.isInteger(year) && year > 1999 && year < 10000);

function line(doc: Document, className: string, text: string): HTMLParagraphElement {
  const node = doc.createElement("p");
  node.className = className;
  node.textContent = text;
  return node;
}

/** The card body for one rewind payload (pure DOM, no fetching). */
export function createRewindBody(doc: Document, rewind: unknown, locale?: string): HTMLElement {
  const body = doc.createElement("div");
  body.className = "rewind-body";
  const stats = fieldOf(rewind, "stats");
  const list = doc.createElement("dl");
  list.className = "user-summary-stats";
  let total = 0;
  for (const [field, key] of STAT_KEYS) {
    // Like counts the server held back (Australian visitors) get no cell.
    if ((field === "likesReceived" || field === "likesGiven") && fieldOf(stats, field) === undefined) continue;
    const value = Number(fieldOf(stats, field) ?? 0) || 0;
    total += field === "activeDays" ? 0 : value;
    const cell = doc.createElement("div");
    cell.className = "user-summary-stat";
    const label = doc.createElement("dt");
    label.className = "user-summary-stat-label";
    label.textContent = t(key);
    const number = doc.createElement("dd");
    number.className = "user-summary-stat-value";
    number.textContent = String(value);
    cell.append(label, number);
    list.append(cell);
  }
  body.append(list);
  if (!total) {
    body.append(line(doc, "empty-state", t("rewind.empty")));
    return body;
  }
  const month = Number(fieldOf(rewind, "busiestMonth"));
  if (month >= 1 && month <= 12) body.append(line(doc, "muted", t("rewind.busiestMonth", { month: monthName(month, locale) })));
  const board = fieldOf(rewind, "topBoard");
  if (typeof board === "string" && board) body.append(line(doc, "muted", t("rewind.topBoard", { board: boardLabel(board) })));
  const top = fieldOf(rewind, "topPost");
  if (top) {
    const paragraph = line(doc, "muted", t("rewind.topPost") + " ");
    const link = doc.createElement("a");
    link.href = threadPath(fieldOf(top, "rootId")) + (Number(fieldOf(top, "id")) === Number(fieldOf(top, "rootId")) ? "" : "#reply-" + Number(fieldOf(top, "id")));
    link.setAttribute("data-app-link", "");
    link.textContent = threadExcerpt(fieldOf(top, "body")) || t("profile.threadUntitled");
    paragraph.append(link);
    body.append(paragraph);
  }
  return body;
}

/** The card: a title, a button per year (the shown one is aria-pressed) and the body. */
export function createRewind(
  doc: Document, rewind: unknown, onPick: (year: number) => void, locale?: string,
): HTMLElement {
  const section = doc.createElement("section");
  section.className = "user-summary rewind";
  const year = Number(fieldOf(rewind, "year"));
  const heading = doc.createElement("h2");
  heading.className = "user-summary-title";
  heading.textContent = t("rewind.title", { year });
  section.append(heading);
  const all = years(fieldOf(rewind, "years"));
  if (all.length > 1) {
    const box = doc.createElement("div");
    box.className = "leaderboard-periods";
    box.setAttribute("role", "group");
    box.setAttribute("aria-label", t("rewind.yearsLabel"));
    for (const option of all) {
      const button = doc.createElement("button");
      button.type = "button";
      button.className = "button button-quiet leaderboard-period";
      button.textContent = String(option);
      button.setAttribute("aria-pressed", String(option === year));
      button.addEventListener("click", () => onPick(option));
      box.append(button);
    }
    section.append(box);
  }
  section.append(createRewindBody(doc, rewind, locale));
  return section;
}

/** Appends a slot now (so the order holds), then fills or removes it. Own profile only. */
export async function renderRewind(
  container: Element,
  profile: { id?: unknown } | null | undefined,
  viewerId: unknown,
  doc: Document,
  { request = api, locale, isCurrent = () => true }: {
    request?: (path: string) => Promise<unknown>;
    locale?: string;
    isCurrent?: () => boolean;
  } = {},
): Promise<HTMLElement | null> {
  if (!rewindOn(doc) || !profile || viewerId == null || Number(profile.id) !== Number(viewerId)) return null;
  const slot = doc.createElement("div");
  slot.className = "user-summary-slot";
  container.append(slot);
  const paint = async (year?: number): Promise<HTMLElement | null> => {
    let data: unknown;
    try {
      data = await request(rewindPath(year));
    } catch {
      data = null;
    }
    if (!isCurrent() || !Number.isFinite(Number(fieldOf(data, "year")))) {
      slot.remove();
      return null;
    }
    const card = createRewind(doc, data, (picked) => { void paint(picked); }, locale);
    slot.replaceChildren(card);
    return card;
  };
  return paint();
}
