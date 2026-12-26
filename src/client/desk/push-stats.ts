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

// Site health's phone notifications part: daily totals and how many signed-in
// members turned them on (api/push.ts handleStats). Totals only, never who.
import { addText } from "../forms.ts";
import { currentLocale, t } from "../i18n.ts";

export interface PushStats {
  configured: boolean;
  membersOn: number;
  membersSignedIn: number;
  daily: { day: string; sent: number; failed: number; opened: number }[];
}
export const PUSH_STATS_URL = "/api/admin/push-stats?days=30";

export function createPushStats(document: Document, stats: PushStats): HTMLElement {
  const panel = document.createElement("div");
  panel.className = "visits-panel";
  const count = (value: number): string => value.toLocaleString(currentLocale());
  if (!stats.configured) addText(document, panel, "p", t("push.notSetUp"), "muted");
  addText(document, panel, "p", t("desk.push.optIn", { count: count(stats.membersOn), total: count(stats.membersSignedIn) }), "visits-total");
  if (stats.daily.length === 0) return panel;
  const table = document.createElement("table");
  table.className = "visits-table";
  const head = document.createElement("thead");
  const headRow = document.createElement("tr");
  for (const key of ["desk.visits.dayColumn", "desk.push.sent", "desk.push.failed", "desk.push.opened"]) {
    const cell = document.createElement("th");
    cell.setAttribute("scope", "col");
    cell.textContent = t(key);
    headRow.append(cell);
  }
  head.append(headRow);
  const body = document.createElement("tbody");
  for (const row of stats.daily) {
    const line = document.createElement("tr");
    for (const text of [row.day, count(row.sent), count(row.failed), count(row.opened)]) {
      const cell = document.createElement("td");
      cell.textContent = text;
      line.append(cell);
    }
    body.append(line);
  }
  table.append(head, body);
  panel.append(table);
  return panel;
}
