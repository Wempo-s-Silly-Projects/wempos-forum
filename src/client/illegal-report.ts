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

// The /report-illegal page's forms: report illegal content (anyone, account or
// not), check a report with its code, and ask for one more look. The page's
// long text is api/core/illegal-report-notice.ts. Server side and the rules:
// api/illegal-reports.ts. Everything is textContent, never HTML. There is no
// file input here on purpose: nobody should ever send us the material.
import { fieldOf } from "./api.ts";
import { currentLocale, t } from "./i18n.ts";
import { takeItDownHref } from "./safety-notices.ts";
import { ILLEGAL_REPORT_PATH, illegalReportHref } from "./site-settings.ts";

export { ILLEGAL_REPORT_PATH, illegalReportHref };
type Values = { get(name: string): unknown };

// Same caps as the server (api/illegal-reports.ts).
const MAX_LONG = 2000;
const MAX_LINE = 200;
const MAX_EMAIL = 254;
const MAX_CODE = 40;

// Same ids, same order as ILLEGAL_KINDS in api/illegal-reports.ts.
export const ILLEGAL_KIND_KEYS: Readonly<Record<string, string>> = Object.freeze({
  csea: "illegalReport.kindCsea",
  terrorism: "illegalReport.kindTerrorism",
  hate: "illegalReport.kindHate",
  harassment: "illegalReport.kindThreats",
  "coercive-control": "illegalReport.kindCoercive",
  "intimate-image": "illegalReport.kindIntimate",
  "extreme-porn": "illegalReport.kindPorn",
  "sexual-exploitation": "illegalReport.kindSexual",
  trafficking: "illegalReport.kindTrafficking",
  immigration: "illegalReport.kindImmigration",
  fraud: "illegalReport.kindFraud",
  "proceeds-of-crime": "illegalReport.kindProceeds",
  drugs: "illegalReport.kindDrugs",
  weapons: "illegalReport.kindWeapons",
  "suicide-self-harm": "illegalReport.kindSuicide",
  "foreign-interference": "illegalReport.kindForeign",
  "animal-cruelty": "illegalReport.kindAnimals",
  cyberflashing: "illegalReport.kindFlashing",
  other: "illegalReport.kindOther",
});
export const illegalKindText = (kind: unknown): string =>
  t(ILLEGAL_KIND_KEYS[String(kind)] ?? "illegalReport.kindOther");

function node<K extends keyof HTMLElementTagNameMap>(doc: Document, tag: K, text?: string, className?: string): HTMLElementTagNameMap[K] {
  const element = doc.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function labelled(doc: Document, labelKey: string, control: HTMLElement, hintKey?: string): HTMLLabelElement {
  const label = node(doc, "label", undefined, "form-field");
  label.append(node(doc, "strong", t(labelKey)));
  if (hintKey) label.append(node(doc, "small", t(hintKey), "muted"));
  label.append(control);
  return label;
}

function textArea(doc: Document, name: string, value = ""): HTMLTextAreaElement {
  const area = doc.createElement("textarea");
  area.name = name;
  area.rows = 3;
  area.maxLength = MAX_LONG;
  area.required = true;
  area.value = value;
  return area;
}

function input(doc: Document, name: string, maxLength: number, autocomplete: string, type = "text"): HTMLInputElement {
  const field = doc.createElement("input");
  field.type = type;
  field.name = name;
  field.maxLength = maxLength;
  field.setAttribute("autocomplete", autocomplete);
  return field;
}

function kindPicker(doc: Document): HTMLSelectElement {
  const select = doc.createElement("select");
  select.name = "kind";
  const none = node(doc, "option", "");
  none.value = "";
  select.append(none, ...Object.keys(ILLEGAL_KIND_KEYS).map((kind) => {
    const option = node(doc, "option", illegalKindText(kind));
    option.value = kind;
    return option;
  }));
  return select;
}

// Picking "intimate image" points to the take it down page first: it has a
// 48-hour limit. Reporting here still works.
function intimateHint(doc: Document, picker: HTMLSelectElement, location: string): HTMLElement {
  const hint = node(doc, "p", undefined, "notice");
  const link = node(doc, "a", t("shell.reportTakeItDown"));
  link.setAttribute("href", takeItDownHref(location.match(/\/posts\/([0-9]+)$/)?.[1]));
  hint.append(link);
  hint.setAttribute("role", "status");
  hint.hidden = true;
  picker.addEventListener("change", () => { hint.hidden = picker.value !== "intimate-image"; });
  return hint;
}

function submitButton(doc: Document, labelKey: string): HTMLButtonElement {
  const button = node(doc, "button", t(labelKey), "button button-primary");
  button.type = "submit";
  return button;
}

// The report form (data-form="report-illegal"; routes/pages.ts submits it).
export function createIllegalReportForm(doc: Document, location = ""): HTMLFormElement {
  const form = node(doc, "form", undefined, "panel");
  form.dataset.form = "report-illegal";
  const picker = kindPicker(doc);
  const cseaNotice = node(doc, "p");
  cseaNotice.append(node(doc, "strong", t("illegalReport.csea") + " " + t("illegalReport.cseaNoName")));
  form.append(
    node(doc, "h3", t("shell.reportIllegal")),
    cseaNotice,
    labelled(doc, "takeItDown.locations", textArea(doc, "locations", location), "takeItDown.locationsHint"),
    labelled(doc, "dsaReports.explain", textArea(doc, "reason")),
    labelled(doc, "illegalReport.kind", picker),
    intimateHint(doc, picker, location),
    labelled(doc, "dsaReports.law", input(doc, "law", MAX_LINE, "off")),
    node(doc, "p", t("illegalReport.contactHint"), "muted"),
    labelled(doc, "illegalReport.name", input(doc, "name", MAX_LINE, "name")),
    labelled(doc, "recoveryEmail.email", input(doc, "email", MAX_EMAIL, "email", "email")),
  );
  const goodFaith = node(doc, "label", undefined, "report-check");
  const box = doc.createElement("input");
  box.type = "checkbox";
  box.name = "goodFaith";
  box.required = true;
  goodFaith.append(box, doc.createTextNode(" "), node(doc, "span", t("dsaReports.confirm")));
  form.append(goodFaith, node(doc, "p", t("illegalReport.notTold"), "muted"), submitButton(doc, "shell.reportSend"));
  return form;
}

// The request body from the form's values.
export function illegalReportBody(values: Values): Record<string, unknown> {
  const text = (name: string) => String(values.get(name) ?? "");
  return {
    locations: text("locations"),
    reason: text("reason"),
    kind: text("kind"),
    law: text("law"),
    goodFaith: values.get("goodFaith") === "on",
    name: text("name"),
    email: text("email"),
  };
}

// After sending: the code, on its own line so it's easy to copy (it is only
// ever shown here), then how long it takes and what can come of it.
export function illegalReportReceipt(doc: Document, reply: unknown): HTMLElement {
  const box = node(doc, "div", undefined, "panel");
  box.setAttribute("role", "status");
  box.tabIndex = -1;
  const line = node(doc, "p");
  line.append(node(doc, "code", String(fieldOf(reply, "ref") ?? ""), "illegal-report-code"));
  box.append(node(doc, "p", t("illegalReport.sent")), line, node(doc, "p", t("illegalReport.next")));
  if (fieldOf(reply, "canReply") !== true) box.append(node(doc, "p", t("illegalReport.contactHint"), "muted"));
  return box;
}

// "check a report": the code in, the outcome out.
export function createIllegalStatusForm(doc: Document): HTMLFormElement {
  const form = node(doc, "form", undefined, "panel");
  form.dataset.form = "report-illegal-status";
  const code = input(doc, "ref", MAX_CODE, "off");
  code.required = true;
  code.setAttribute("spellcheck", "false");
  code.setAttribute("autocapitalize", "characters");
  form.append(node(doc, "h3", t("illegalReport.check")), labelled(doc, "illegalReport.code", code), submitButton(doc, "illegalReport.check"));
  return form;
}

// Where the outcome lands: its own box after the form, because it can hold
// the complaint form and forms can't nest.
export function createIllegalResultBox(doc: Document): HTMLDivElement {
  const box = node(doc, "div", undefined, "illegal-report-result");
  box.setAttribute("role", "status");
  return box;
}

const statusText = (status: unknown): string => {
  if (status === "action_taken") return t("dsaReports.decisionAction");
  if (status === "no_action") return t("dsaReports.decisionNone");
  return t("dsaReports.decisionPending");
};

// Sent in the body: request logs keep addresses, and the code is the key.
export const illegalStatusBody = (code: string): { ref: string } => ({ ref: code.trim() });

function complaintForm(doc: Document, code: string): HTMLFormElement {
  const form = node(doc, "form", undefined, "panel");
  form.dataset.form = "report-illegal-complaint";
  const ref = input(doc, "ref", MAX_CODE, "off", "hidden");
  ref.value = code;
  form.append(ref, labelled(doc, "illegalReport.complain", textArea(doc, "text")), submitButton(doc, "common.send"));
  return form;
}

// What the code shows: the state, the decision's date and reason, and the one
// "look again" form after a "no action" decision.
export function illegalStatusView(doc: Document, reply: unknown, code: string): HTMLElement {
  const box = node(doc, "div", undefined, "panel");
  const at = fieldOf(reply, "decidedAt") ?? fieldOf(reply, "submittedAt");
  const date = typeof at === "string" ? new Date(at).toLocaleDateString(currentLocale(), { dateStyle: "long" }) : "";
  box.append(node(doc, "strong", statusText(fieldOf(reply, "status")) + (date ? " · " + date : "")));
  const reason = fieldOf(reply, "reason");
  if (typeof reason === "string" && reason) box.append(node(doc, "p", reason));
  if (fieldOf(reply, "canComplain") === true) box.append(complaintForm(doc, code));
  return box;
}
