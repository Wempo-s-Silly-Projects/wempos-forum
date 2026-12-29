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

// Moderation v4, the desk's Cases page: open a case, look up a member
// (points, cases, the collapsed v3 history), find a case by id (amend,
// confirm, notes, overturn), the pending-review queue and the mod log.
// The Restore dialog's hold picker lives here too. Forms here handle their
// own submit (app.js's delegation ignores form names it does not own).
// Every string is painted with textContent; requests go through api().
import { api } from "../api.ts";
import type { ApiOptions } from "../api.ts";
import { addText, createCheckbox, createForm, createInput, createSelect, createTextarea } from "../forms.ts";
import { currentLocale, t } from "../i18n.ts";
import { outcomeLabel, reasonLabel, reasonList, statusLabel } from "../mod-notices.ts";

const OUTCOMES = ["removal", "warning", "ban", "permanent_ban"];
const REASONS = ["spam", "advertising", "harassment", "hate", "nsfw", "personal_info", "ban_evasion", "impersonation", "other"];
const SEVERITIES = ["light", "moderate", "severe"];
const CONTENT = /^(post|reply|lobby|dm|group_dm|wall|profile):(\d{1,15})(?::(bio|status|custom_css))?$/;

type CaseRequest = <T = unknown>(path: string, options?: ApiOptions) => Promise<T>;
type FormField = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement;

interface CaseEvent {
  createdAt?: string | null;
  actor?: string | null;
  action?: string;
  reason?: string | null;
  caseId?: string | null;
  target?: string | null;
}
interface StaffCase {
  id: number | string;
  user?: { username?: string | null } | null;
  outcome?: string;
  status?: string;
  moderatorNote?: string | null;
  staffNote?: string | null;
  suggestedHours?: number | null;
  infractions?: { reason?: unknown; snapshot?: string | null }[] | null;
  effects?: { skipped?: unknown }[] | null;
  events?: CaseEvent[] | null;
}
interface CaseReply { case: StaffCase }
interface ArchiveEntry { createdAt?: string | null; reason?: string | null; action?: string }
export interface MemberModeration {
  user: { username: string };
  activePoints?: number;
  cases?: StaffCase[] | null;
  archive?: { bans?: ArchiveEntry[] | null; automod?: ArchiveEntry[] | null } | null;
}
export interface CasesData { pending?: StaffCase[] | null; events?: CaseEvent[] | null }
interface CaseUser { role?: unknown }
interface InfractionInput {
  reason: string;
  severity: string;
  details?: string;
  contentKind?: string;
  contentId?: number;
  field?: string;
}
export interface HeldEntry { holds: { id: number | string; holderKind: string }[] }
export interface ReleaseChoice { release: (number | string)[]; reason: string }

let uid = 0;
const nextId = (base: string): string => base + "-" + (++uid);
const when = (iso: string | null | undefined): string => (iso ? new Date(iso).toLocaleString(currentLocale()) : "");
// By the element's name property (not a [name] selector), so it reads the
// same in browsers and in the tests' fake DOM.
const field = (form: ParentNode, name: string): FormField | null =>
  [...form.querySelectorAll<FormField>("input, select, textarea")].find((element) => element.name === name) ?? null;
const submitButton = (form: ParentNode): HTMLButtonElement | null => [...form.querySelectorAll("button")].find((button) => button.type === "submit") ?? null;
const isChecked = (form: ParentNode, name: string): boolean => {
  const node = field(form, name);
  return node !== null && "checked" in node && node.checked === true;
};
const value = (form: ParentNode, name: string): string => String(field(form, name)?.value ?? "").trim();

const outcomeOptions = () => OUTCOMES.map((outcome) => ({ value: outcome, label: outcomeLabel(outcome) }));
const reasonOptions = () => REASONS.map((reason) => ({ value: reason, label: reasonLabel(reason) }));
const severityOptions = () => SEVERITIES.map((severity) => ({ value: severity, label: t("desk.cases.severity." + severity) }));

function statusLine(document: Document): HTMLParagraphElement {
  const line = document.createElement("p");
  line.className = "desk-cases-status";
  line.setAttribute("role", "status");
  return line;
}

// Wraps a form's submit: run(), then paint the message or the error.
function onSubmit(form: HTMLFormElement, status: HTMLElement, run: () => Promise<string>): void {
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = submitButton(form);
    if (submit) submit.disabled = true;
    try {
      const message = await run();
      if (message) status.textContent = message;
    } catch (error: unknown) {
      const message: unknown = error ? Reflect.get(Object(error), "message") : undefined;
      status.textContent = message ? String(message) : t("api.requestFailed", { status: 0 });
    } finally {
      if (submit) submit.disabled = false;
    }
  });
}

const reasonField = (document: Document): HTMLDivElement => createInput(document, {
  id: nextId("case-action-reason"), name: "reason", label: t("desk.cases.actionReason"), required: true, maxLength: 500,
});
const hoursField = (document: Document, required = false): HTMLDivElement => createInput(document, {
  id: nextId("case-hours"), name: "hours", label: t("desk.cases.hours"), type: "number", required,
});

function infractionFields(document: Document): HTMLFieldSetElement {
  const box = document.createElement("fieldset");
  box.className = "case-infraction";
  box.append(
    createSelect(document, { id: nextId("case-reason"), name: "infReason", label: t("desk.cases.reason"), options: reasonOptions() }),
    createSelect(document, { id: nextId("case-severity"), name: "infSeverity", label: t("desk.cases.severity"), options: severityOptions() }),
    createInput(document, { id: nextId("case-details"), name: "infDetails", label: t("desk.cases.details"), maxLength: 500 }),
    createInput(document, { id: nextId("case-content"), name: "infContent", label: t("desk.cases.content", { example: "post:42" }), maxLength: 40 }),
  );
  return box;
}

function readInfractions(form: ParentNode): InfractionInput[] {
  return [...form.querySelectorAll(".case-infraction")].map((box) => {
    const item: InfractionInput = {
      reason: value(box, "infReason"),
      severity: value(box, "infSeverity"),
    };
    const details = value(box, "infDetails");
    if (details) item.details = details;
    const content = value(box, "infContent");
    if (content) {
      const match = content.match(CONTENT);
      if (!match) throw new Error(t("desk.cases.contentInvalid", { example: "post:42" }));
      item.contentKind = match[1] ?? "";
      item.contentId = Number(match[2]);
      if (match[3]) item.field = match[3];
    }
    return item;
  });
}

function createOpenCaseForm(document: Document, request: CaseRequest, user: CaseUser | null, showCase: (item: StaffCase) => void): HTMLElement {
  const status = statusLine(document);
  const fields = [
    createInput(document, { id: nextId("case-username"), name: "username", label: t("desk.cases.username"), required: true, maxLength: 24 }),
    createSelect(document, { id: nextId("case-outcome"), name: "outcome", label: t("desk.cases.outcome"), options: outcomeOptions() }),
    hoursField(document),
    infractionFields(document),
  ];
  const form = createForm(document, "case-open", fields, t("desk.cases.openButton"));
  const more = document.createElement("button");
  more.type = "button";
  more.className = "button";
  more.textContent = t("desk.cases.addReason");
  more.addEventListener("click", () => {
    if (form.querySelectorAll(".case-infraction").length < 10) more.before(infractionFields(document));
  });
  const submit = submitButton(form);
  submit?.before(
    more,
    createTextarea(document, { id: nextId("case-mod-note"), name: "moderatorNote", label: t("desk.cases.moderatorNote"), maxLength: 1000, rows: 2 }),
    createTextarea(document, { id: nextId("case-staff-note"), name: "staffNote", label: t("desk.cases.staffNote"), maxLength: 1000, rows: 2 }),
    createCheckbox(document, { id: nextId("case-remove"), name: "removeContent", label: t("desk.cases.removeContent") }),
  );
  if (user?.role === "owner") {
    submit?.before(createCheckbox(document, { id: nextId("case-ip"), name: "ipBan", label: t("desk.cases.ipBan") }));
  }
  onSubmit(form, status, async () => {
    const outcome = value(form, "outcome");
    const body: Record<string, unknown> = {
      username: value(form, "username"),
      outcome,
      infractions: readInfractions(form),
      moderatorNote: value(form, "moderatorNote") || null,
      staffNote: value(form, "staffNote") || null,
      removeContent: isChecked(form, "removeContent"),
      ipBan: isChecked(form, "ipBan"),
    };
    if (outcome === "ban") body.hours = Number(value(form, "hours"));
    const result = await request<CaseReply>("/api/admin/cases", { method: "POST", body });
    showCase(result.case);
    return t("desk.cases.opened", { id: result.case.id });
  });
  const section = document.createElement("section");
  section.className = "desk-cases-open";
  addText(document, section, "h2", t("desk.cases.openTitle"));
  section.append(form, status);
  return section;
}

// The full case for staff: what happened, every log line, and the forms.
export function createCaseDetail(
  item: StaffCase,
  document: Document,
  request: CaseRequest = api,
  onChange: (item: StaffCase) => void = () => {},
): HTMLElement {
  const card = document.createElement("article");
  card.className = "case-card";
  card.dataset.caseId = String(item.id);
  addText(document, card, "h3", t("desk.cases.caseHead", {
    id: item.id, username: item.user?.username || "?", outcome: outcomeLabel(item.outcome), status: statusLabel(item.status),
  }));
  const reasons = reasonList(item.infractions);
  if (reasons) addText(document, card, "p", t("modnotice.reasons", { list: reasons }));
  if (item.moderatorNote) addText(document, card, "p", t("modnotice.note", { note: item.moderatorNote }));
  if (item.staffNote) addText(document, card, "p", t("desk.cases.staffNoteLine", { note: item.staffNote }), "muted");
  if (item.status === "pending_review" && item.suggestedHours) {
    addText(document, card, "p", t("desk.cases.suggested", { hours: item.suggestedHours }), "muted");
  }
  for (const inf of item.infractions || []) {
    if (!inf.snapshot) continue;
    const quote = document.createElement("blockquote");
    quote.className = "mod-case-snapshot";
    quote.textContent = inf.snapshot;
    card.append(quote);
  }
  if ((item.effects || []).some((effect) => effect.skipped === "not_restorable")) {
    addText(document, card, "p", t("modnotice.notRestorable"), "muted");
  }
  if (Array.isArray(item.events) && item.events.length) {
    const log = document.createElement("ol");
    log.className = "case-events";
    for (const event of item.events) {
      addText(document, log, "li", t("desk.cases.eventLine", {
        when: when(event.createdAt), actor: event.actor || "?", action: event.action, reason: event.reason || "",
      }));
    }
    card.append(log);
  }
  const status = statusLine(document);
  const refresh = (shaped: StaffCase): void => {
    const next = createCaseDetail(shaped, document, request, onChange);
    card.replaceWith(next);
    onChange(shaped);
  };
  const post = (action: string, body: object): Promise<CaseReply> => request<CaseReply>("/api/admin/cases/" + item.id + "/" + action, { method: action === "notes" ? "PATCH" : "POST", body });
  if (item.status !== "overturned") {
    if (item.status === "pending_review") {
      const confirm = createForm(document, "case-confirm", [hoursField(document), reasonField(document)], t("desk.cases.confirmButton"));
      onSubmit(confirm, status, async () => {
        const body: { reason: string; hours?: number } = { reason: value(confirm, "reason") };
        if (value(confirm, "hours")) body.hours = Number(value(confirm, "hours"));
        refresh((await post("confirm", body)).case);
        return t("desk.cases.saved");
      });
      card.append(confirm);
    }
    const amend = createForm(document, "case-amend", [
      createSelect(document, { id: nextId("case-amend-outcome"), name: "outcome", label: t("desk.cases.outcome"), options: outcomeOptions() }),
      hoursField(document),
      reasonField(document),
    ], t("desk.cases.amendButton"));
    const amendOutcome = field(amend, "outcome");
    if (amendOutcome) amendOutcome.value = item.outcome ?? "";
    onSubmit(amend, status, async () => {
      const body: { outcome: string; reason: string; hours?: number } = { outcome: value(amend, "outcome"), reason: value(amend, "reason") };
      if (value(amend, "hours")) body.hours = Number(value(amend, "hours"));
      refresh((await post("amend", body)).case);
      return t("desk.cases.saved");
    });
    const overturn = createForm(document, "case-overturn", [reasonField(document)], t("desk.cases.overturnButton"));
    const overturnSubmit = submitButton(overturn);
    if (overturnSubmit) overturnSubmit.className = "button button-danger";
    onSubmit(overturn, status, async () => {
      refresh((await post("overturn", { reason: value(overturn, "reason") })).case);
      return t("desk.cases.saved");
    });
    card.append(amend, overturn);
  }
  const notes = createForm(document, "case-notes", [
    createTextarea(document, { id: nextId("case-notes-mod"), name: "moderatorNote", label: t("desk.cases.moderatorNote"), maxLength: 1000, rows: 2 }),
    createTextarea(document, { id: nextId("case-notes-staff"), name: "staffNote", label: t("desk.cases.staffNote"), maxLength: 1000, rows: 2 }),
  ], t("desk.cases.notesButton"));
  const modNote = field(notes, "moderatorNote");
  if (modNote) modNote.value = item.moderatorNote || "";
  const staffNote = field(notes, "staffNote");
  if (staffNote) staffNote.value = item.staffNote || "";
  onSubmit(notes, status, async () => {
    refresh((await post("notes", {
      moderatorNote: value(notes, "moderatorNote"), staffNote: value(notes, "staffNote"),
    })).case);
    return t("desk.cases.saved");
  });
  card.append(notes, status);
  return card;
}

function createCaseFinder(document: Document, request: CaseRequest, results: HTMLElement): HTMLElement {
  const status = statusLine(document);
  const form = createForm(document, "case-find", [
    createInput(document, { id: nextId("case-find-id"), name: "caseId", label: t("desk.cases.caseId"), required: true, maxLength: 10 }),
  ], t("desk.cases.findButton"));
  onSubmit(form, status, async () => {
    const id = value(form, "caseId").toUpperCase();
    const data = await request<CaseReply>("/api/admin/cases/" + encodeURIComponent(id));
    results.replaceChildren(createCaseDetail(data.case, document, request));
    return "";
  });
  const section = document.createElement("section");
  addText(document, section, "h2", t("desk.cases.findTitle"));
  section.append(form, status);
  return section;
}

// A member's moderation: active points, every case, then the v3 history
// (bans and AutoMod actions from before cases) collapsed underneath.
export function createMemberModeration(data: MemberModeration, document: Document, request: CaseRequest = api): HTMLDivElement {
  const wrap = document.createElement("div");
  wrap.className = "member-moderation";
  addText(document, wrap, "p", t("desk.cases.points", { username: data.user.username, points: data.activePoints }));
  const cases = Array.isArray(data.cases) ? data.cases : [];
  if (!cases.length) addText(document, wrap, "p", t("modnotice.historyEmpty"), "empty-state");
  for (const item of cases) wrap.append(createCaseDetail(item, document, request));
  const archive: NonNullable<MemberModeration["archive"]> = data.archive || {};
  const bans = Array.isArray(archive.bans) ? archive.bans : [];
  const automod = Array.isArray(archive.automod) ? archive.automod : [];
  if (bans.length || automod.length) {
    const details = document.createElement("details");
    details.className = "v3-archive";
    addText(document, details, "summary", t("desk.cases.archive"));
    const list = document.createElement("ul");
    for (const ban of bans) {
      addText(document, list, "li", t("desk.cases.archiveLine", { when: when(ban.createdAt), action: outcomeLabel("ban"), reason: ban.reason || "" }));
    }
    for (const entry of automod) {
      addText(document, list, "li", t("desk.cases.archiveLine", { when: when(entry.createdAt), action: "AutoMod " + entry.action, reason: entry.reason || "" }));
    }
    details.append(list);
    wrap.append(details);
  }
  return wrap;
}

function createMemberLookup(document: Document, request: CaseRequest): HTMLElement {
  const status = statusLine(document);
  const results = document.createElement("div");
  const form = createForm(document, "case-member", [
    createInput(document, { id: nextId("case-member-name"), name: "username", label: t("desk.cases.username"), required: true, maxLength: 24 }),
  ], t("desk.cases.lookupButton"));
  onSubmit(form, status, async () => {
    const data = await request<MemberModeration>("/api/admin/moderation/member?username=" + encodeURIComponent(value(form, "username")));
    results.replaceChildren(createMemberModeration(data, document, request));
    return "";
  });
  const section = document.createElement("section");
  addText(document, section, "h2", t("desk.cases.lookupTitle"));
  section.append(form, status, results);
  return section;
}

function createPendingQueue(cases: readonly StaffCase[], document: Document, request: CaseRequest): HTMLElement {
  const section = document.createElement("section");
  section.className = "desk-cases-pending";
  addText(document, section, "h2", t("desk.cases.pendingTitle"));
  if (!cases.length) {
    addText(document, section, "p", t("desk.cases.pendingEmpty"), "empty-state");
    return section;
  }
  const list = document.createElement("div");
  for (const item of cases) {
    const row = document.createElement("div");
    row.className = "case-row";
    addText(document, row, "p", t("desk.cases.caseHead", {
      id: item.id, username: item.user?.username || "?", outcome: outcomeLabel(item.outcome), status: statusLabel(item.status),
    }));
    if (item.suggestedHours) addText(document, row, "p", t("desk.cases.suggested", { hours: item.suggestedHours }), "muted");
    const open = document.createElement("button");
    open.type = "button";
    open.className = "button";
    open.textContent = t("desk.cases.findButton");
    open.addEventListener("click", async () => {
      const data = await request<CaseReply>("/api/admin/cases/" + item.id);
      row.replaceChildren(createCaseDetail(data.case, document, request));
    });
    row.append(open);
    list.append(row);
  }
  section.append(list);
  return section;
}

function createModLog(events: readonly CaseEvent[], document: Document): HTMLElement {
  const section = document.createElement("section");
  section.className = "desk-cases-log";
  addText(document, section, "h2", t("desk.cases.logTitle"));
  if (!events.length) {
    addText(document, section, "p", t("desk.cases.logEmpty"), "empty-state");
    return section;
  }
  const list = document.createElement("ol");
  for (const event of events) {
    addText(document, list, "li", t("desk.cases.logLine", {
      when: when(event.createdAt), actor: event.actor || "?", action: event.action,
      id: event.caseId || "-", target: event.target || "-", reason: event.reason || "",
    }));
  }
  section.append(list);
  return section;
}

// createCasesPanel({ pending, events }, document, request, user) -> the page.
export function createCasesPanel(
  data: CasesData | null | undefined,
  document: Document,
  request: CaseRequest = api,
  user: CaseUser | null = null,
): HTMLDivElement {
  const panel = document.createElement("div");
  panel.className = "desk-cases";
  const found = document.createElement("div");
  found.className = "desk-cases-found";
  const showCase = (item: StaffCase): void => found.replaceChildren(createCaseDetail(item, document, request));
  panel.append(
    createPendingQueue(Array.isArray(data?.pending) ? data.pending : [], document, request),
    createOpenCaseForm(document, request, user, showCase),
    createCaseFinder(document, request, found),
    found,
    createMemberLookup(document, request),
    createModLog(Array.isArray(data?.events) ? data.events : [], document),
  );
  return panel;
}

// Restore (v4): the server answered 409 with the holds still in place.
// Case holds can't be released here (overturn the case); the others are
// ticked one by one and need a reason. Resolves with { release, reason }.
export function createReleaseHoldsForm(
  document: Document,
  stillHeld: readonly HeldEntry[],
  onRelease: (choice: ReleaseChoice) => unknown,
): HTMLDivElement {
  const status = statusLine(document);
  const boxes: [number | string, HTMLDivElement][] = [];
  const fields: HTMLElement[] = [];
  for (const entry of stillHeld) {
    for (const hold of entry.holds) {
      if (hold.holderKind === "case") {
        const line = document.createElement("p");
        line.className = "muted";
        line.textContent = t("desk.holds.caseHold", { id: hold.id });
        fields.push(line);
        continue;
      }
      const box = createCheckbox(document, {
        id: nextId("hold"), name: "hold-" + hold.id,
        label: t("desk.holds.hold", { kind: hold.holderKind, id: hold.id }),
      });
      boxes.push([hold.id, box]);
      fields.push(box);
    }
  }
  fields.push(createInput(document, { id: nextId("hold-reason"), name: "reason", label: t("desk.holds.reason"), required: true, maxLength: 500 }));
  const form = createForm(document, "release-holds", fields, t("desk.holds.release"));
  onSubmit(form, status, async () => {
    const release = boxes.filter(([, box]) => box.querySelector<HTMLInputElement>("input")?.checked).map(([id]) => id);
    await onRelease({ release, reason: value(form, "reason") });
    return "";
  });
  const wrap = document.createElement("div");
  wrap.className = "release-holds";
  addText(document, wrap, "p", t("desk.holds.title"));
  wrap.append(form, status);
  return wrap;
}
