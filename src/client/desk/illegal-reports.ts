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

// Illegal-content reports from anyone (/report-illegal) on the desk's Reports
// page: child sexual abuse and terrorism first, then the oldest, then the
// latest decisions. Hide the named posts or dismiss with a reason; whoever
// holds the report's code can read that reason. api/illegal-reports.ts
// re-checks everything. Everything is textContent.
import { api, fieldOf } from "../api.ts";
import { t } from "../i18n.ts";
import { illegalKindText } from "../illegal-report.ts";
import { readPostNumbers } from "../safety-notices.ts";

export interface IllegalReport {
  id: number; status: string; kind: string; locations: string; postIds: readonly number[]; reason: string; law: string;
  name: string | null; email: string | null; submittedAt: string | null; decidedAt: string | null; decidedBy: string | null;
  note: string; hiddenPosts: number; complaint: string;
}
type Send = (path: string, options?: { method?: string; body?: unknown }) => Promise<unknown>;

const MAX_NOTE = 500;
const when = (iso: string | null): string => (iso ? new Date(iso).toLocaleString() : "");

function node<K extends keyof HTMLElementTagNameMap>(document: Document, tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function field(document: Document, label: string, value: string, maxLength: number): HTMLInputElement {
  const input = document.createElement("input");
  input.type = "text";
  input.value = value;
  input.maxLength = maxLength;
  input.placeholder = label;
  input.setAttribute("aria-label", label);
  return input;
}

function decisionRow(document: Document, report: IllegalReport, card: HTMLElement, send: Send): HTMLElement {
  const box = node(document, "div");
  const status = node(document, "p", "", "error");
  status.setAttribute("role", "status");
  const row = node(document, "p", undefined, "take-it-down-actions");
  const ids = field(document, t("takeItDown.postNumbers"), report.postIds.join(", "), MAX_NOTE);
  const note = field(document, t("illegalReport.deskReason"), "", MAX_NOTE);
  const decide = async (what: "action" | "dismiss", body: unknown): Promise<void> => {
    try {
      await send("/api/admin/illegal-reports/" + report.id + "/" + what, { method: "POST", body });
      card.remove();
    } catch (error) { status.textContent = String(fieldOf(error, "message") || t("permalinks.failed")); }
  };
  const hide = node(document, "button", t("desk.reports.hidePost"), "button button-danger");
  hide.type = "button";
  hide.addEventListener("click", () => { void decide("action", { postIds: readPostNumbers(ids.value), reason: note.value }); });
  const dismiss = node(document, "button", t("desk.reports.dismiss"), "button button-secondary");
  dismiss.type = "button";
  dismiss.addEventListener("click", () => {
    if (!note.value.trim()) {
      status.textContent = t("illegalReport.deskReason");
      note.focus();
      return;
    }
    void decide("dismiss", { reason: note.value });
  });
  row.append(ids, document.createTextNode(" "), note, document.createTextNode(" "), hide, document.createTextNode(" "), dismiss);
  box.append(row, status);
  return box;
}

function reportCard(document: Document, report: IllegalReport, send: Send): HTMLElement {
  const open = report.status === "open";
  const card = node(document, "article", undefined, "report-queue-item");
  card.append(node(document, "p", t("dsaReports.auditReport", { report: report.id }) + " · " + illegalKindText(report.kind) + " · " + when(report.submittedAt), "report-queue-head"));
  if (report.locations) card.append(node(document, "pre", report.locations, "take-it-down-text"));
  if (report.postIds.length) {
    const links = node(document, "p");
    for (const id of report.postIds) {
      const link = node(document, "a", "#" + id);
      link.href = "/posts/" + id;
      links.append(link, document.createTextNode(" "));
    }
    card.append(links);
  }
  if (report.reason) card.append(node(document, "p", report.reason, "report-queue-reason"));
  if (report.law) card.append(node(document, "q", report.law));
  const from = [report.name, report.email].filter(Boolean).join(" · ");
  if (from) card.append(node(document, "p", t("dsaReports.auditFrom", { reporter: from }), "muted"));
  if (report.complaint) card.append(node(document, "p", t("illegalReport.deskComplaint", { text: report.complaint }), "report-repeat"));
  if (open) {
    card.append(decisionRow(document, report, card, send));
    return card;
  }
  const outcome = report.status === "actioned" ? t("dsaReports.decisionAction") : t("dsaReports.decisionNone");
  card.append(node(document, "p", outcome + " · " + (report.decidedBy ?? "?") + " · " + when(report.decidedAt), "muted"));
  if (report.note) card.append(node(document, "p", report.note, "muted"));
  return card;
}

export function createIllegalReportQueue(reports: readonly IllegalReport[], document: Document, send: Send = api): HTMLDivElement {
  const list = node(document, "div", undefined, "illegal-report-queue");
  list.append(...(reports.length
    ? reports.map((report) => reportCard(document, report, send))
    : [node(document, "p", t("dsaReports.auditEmpty"), "empty-state")]));
  return list;
}
