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

// How the practice requests went (beta only, owner only; api/removal-drill.ts).
// The server lists decided ones only, so nothing here gives an open one away.
import { fieldOf } from "./api.ts";
import { t } from "./i18n.ts";
import { node } from "./safety-notices.ts";
import type { DeskTools } from "./removal-desk-parts.ts";

interface DrillResult {
  requestId: number; alertMinutes: number | null; decisionMinutes: number | null;
  inTime: boolean; copyDown: boolean; outcome: string;
}
export interface DrillReport { drills: DrillResult[]; summary: { count: number; inTime: number } }

const NOT_FOUND = 404;

// Null where drills are off (the live site answers 404).
export async function readDrills(tools: DeskTools): Promise<DrillReport | null> {
  try {
    const reply = await tools.send("/api/admin/removal-drills");
    return Array.isArray(fieldOf(reply, "drills")) ? reply as DrillReport : null;
  } catch (error) {
    if (fieldOf(error, "status") === NOT_FOUND) return null;
    throw error;
  }
}

const yesNo = (value: boolean): string => (value ? t("common.yes") : t("common.no"));
const lasted = (minutes: number | null): string => (minutes === null
  ? t("common.no")
  : t("takeItDown.drillLasted", { hours: Math.floor(minutes / 60), minutes: Math.round(minutes % 60) }));

function drillRow(doc: Document, drill: DrillResult): HTMLElement {
  const row = node(doc, "tr");
  const name = node(doc, "th", "#" + drill.requestId);
  name.setAttribute("scope", "row");
  const cells = [lasted(drill.alertMinutes), lasted(drill.decisionMinutes), yesNo(drill.inTime), yesNo(drill.copyDown)];
  row.append(name, ...cells.map((text) => node(doc, "td", text)));
  return row;
}

export function drillTable(doc: Document, report: DrillReport): HTMLElement[] {
  const title = node(doc, "h3", t("takeItDown.drillsTitle"));
  const summary = node(doc, "p", t("takeItDown.drillsSummary", { count: report.summary.count, inTime: report.summary.inTime }), "muted");
  if (!report.drills.length) return [title, summary];
  const table = node(doc, "table", undefined, "removal-drills");
  const head = node(doc, "tr");
  const names = ["#", t("takeItDown.drillAlert"), t("takeItDown.drillDecision"), t("takeItDown.drillInTime"), t("takeItDown.drillCopy")];
  head.append(...names.map((text) => {
    const cell = node(doc, "th", text);
    cell.setAttribute("scope", "col");
    return cell;
  }));
  const top = node(doc, "thead");
  top.append(head);
  const body = node(doc, "tbody");
  body.append(...report.drills.map((drill) => drillRow(doc, drill)));
  table.append(top, body);
  return [title, summary, table];
}
