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

// Illegal-content reports' audit trail on the Site settings page
// (Discourse-parity F9): under the dsa-reporting module's switch, staff see
// each report's submission, the law named, the reporter, and the decision
// with who made it and when (GET /api/admin/dsa-reports). Read-only; the
// reports themselves are handled on the desk queue. Everything is textContent.
import { api, fieldOf } from "../api.ts";
import { t } from "../i18n.ts";

const PATH = "/api/admin/dsa-reports";

export interface DsaReport {
  postId: number | string;
  reportId: number | string;
  law?: string | null;
  reporter?: string | null;
  submittedAt?: string | null;
  decision?: string | null;
  decidedAt?: string | null;
  decidedBy?: string | null;
}
interface DsaReportsPanel extends HTMLDivElement { ready?: Promise<void> }

function node<K extends keyof HTMLElementTagNameMap>(
  document: Document, tag: K, value?: string, className?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (value !== undefined) element.textContent = value;
  return element;
}

const when = (iso: string | null | undefined): string => (iso ? new Date(iso).toLocaleString() : "");
const decisionText = (decision: unknown): string => {
  if (decision === "action_taken") return t("dsaReports.decisionAction");
  if (decision === "no_action") return t("dsaReports.decisionNone");
  return t("dsaReports.decisionPending");
};

export function auditRow(document: Document, report: DsaReport): HTMLLIElement {
  const item = node(document, "li");
  const link = node(document, "a", "#" + report.postId);
  link.href = "/posts/" + String(report.postId);
  item.append(node(document, "span", t("dsaReports.auditReport", { report: report.reportId }) + " · "), link);
  if (report.law) item.append(node(document, "span", " · "), node(document, "q", report.law));
  item.append(node(document, "span", " · " + t("dsaReports.auditFrom", { reporter: report.reporter ?? "?" }) + " · " + when(report.submittedAt)));
  const decision = node(document, "span", " · " + decisionText(report.decision), "muted");
  item.append(decision);
  if (report.decidedAt) item.append(node(document, "span", " · " + (report.decidedBy ?? "?") + " · " + when(report.decidedAt), "muted"));
  return item;
}

// createDsaReportsPanel(document, request) -> the panel; it loads itself.
export function createDsaReportsPanel(document: Document, request: (path: string) => Promise<unknown> = api): DsaReportsPanel {
  const panel: DsaReportsPanel = node(document, "div", undefined, "permalinks dsa-reports");
  const list = node(document, "ul", undefined, "dsa-reports-list");
  panel.append(node(document, "h4", t("dsaReports.auditTitle")), node(document, "p", t("dsaReports.auditNote"), "muted"), list);
  panel.ready = (async () => {
    try {
      const data = await request(PATH);
      const raw = fieldOf(data, "reports");
      const reports: DsaReport[] = Array.isArray(raw) ? raw : [];
      list.replaceChildren(...(reports.length
        ? reports.map((report) => auditRow(document, report))
        : [node(document, "li", t("dsaReports.auditEmpty"), "muted")]));
    } catch (error) {
      const message = fieldOf(error, "message");
      list.replaceChildren(node(document, "li", typeof message === "string" && message ? message : t("permalinks.failed"), "muted"));
    }
  })();
  return panel;
}
