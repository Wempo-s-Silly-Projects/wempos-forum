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

// Illegal-content reports (Discourse-parity F9; opt-in module
// "dsa-reporting"): the report dialog's "it's illegal" part and the
// notification copy for its receipts and outcomes. The server re-checks
// everything (api/dsa-reports.ts). Signed-in members only for now.
import { t } from "./i18n.ts";
import { siteModuleOptedIn } from "./site-modules.ts";

export const DSA_MODULE = "dsa-reporting";
export const dsaReportingOn = (doc = globalThis.document) => siteModuleOptedIn(DSA_MODULE, doc);

// Show or hide the dialog part for this target, reset to "not illegal".
export function prepareIllegalReport(doc: Document, targetType: string): void {
  const fieldset = doc.querySelector<HTMLElement>("#report-illegal");
  if (!fieldset) return;
  fieldset.hidden = !(targetType === "post" && dsaReportingOn(doc));
  const toggle = doc.querySelector<HTMLInputElement>("#report-illegal-toggle");
  if (toggle) {
    toggle.checked = false;
    toggle.onchange = () => syncIllegalFields(doc);
  }
  syncIllegalFields(doc);
}

// The toggle opens the law field and the (then required) confirmation, and
// the reason box becomes the explanation.
export function syncIllegalFields(doc: Document): boolean {
  const fieldset = doc.querySelector<HTMLElement>("#report-illegal");
  const on = Boolean(fieldset && !fieldset.hidden && doc.querySelector<HTMLInputElement>("#report-illegal-toggle")?.checked);
  const fields = doc.querySelector<HTMLElement>("#report-illegal-fields");
  if (fields) fields.hidden = !on;
  const confirm = doc.querySelector<HTMLInputElement>("#report-good-faith");
  if (confirm) {
    confirm.required = on;
    if (!on) confirm.checked = false;
  }
  const label = doc.querySelector("label[for='report-reason']");
  if (label) label.textContent = on ? t("dsaReports.explain") : t("shell.reportReason");
  return on;
}

// The request's `illegal` part from the form values, or null.
export function illegalPayload(
  values: { get(name: string): unknown },
  doc: Document | null | undefined,
): { law: string; goodFaith: boolean } | null {
  const fieldset = doc?.querySelector?.<HTMLElement>("#report-illegal");
  if (!fieldset || fieldset.hidden) return null;
  if (String(values.get("illegal") ?? "") !== "on") return null;
  return { law: String(values.get("law") ?? "").trim(), goodFaith: String(values.get("goodFaith") ?? "") === "on" };
}

// Notification rows the server writes as "dsa:..." labels, in the reader's
// language; null for anything else.
export function dsaNotificationLabel(label: unknown): string | null {
  const value = String(label ?? "");
  if (value === "dsa:received") return t("dsaReports.received");
  if (value === "dsa:actioned") return t("dsaReports.actioned");
  if (value === "dsa:dismissed") return t("dsaReports.dismissed");
  const hidden = value.match(/^dsa:hidden:([0-9]+):(.*)$/s);
  if (hidden) {
    const law = (hidden[2] ?? "").trim();
    return law
      ? t("dsaReports.authorHidden", { post: hidden[1], law })
      : t("dsaReports.authorHiddenNoLaw", { post: hidden[1] });
  }
  return null;
}
