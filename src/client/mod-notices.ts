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

// Moderation v4, member side: the warning notice (with "I understand"), the
// removal notice, and "My moderation history" in account settings. Loaded
// lazily by app.js once a member is signed in, and by the settings route.
// Everything is painted with textContent; requests go through api().
import { api, type ApiOptions } from "./api.ts";
import { addText, createForm, createTextarea } from "./forms.ts";
import { currentLocale, t } from "./i18n.ts";

const MOUNT_ID = "mod-notices";
const APPEAL_MAX = 1000;

interface Infraction { reason?: unknown; snapshot?: string | null }

// One case of GET /api/me/cases (api/cases.ts).
export interface ModCase {
  id: number | string;
  outcome?: string;
  status?: string;
  createdAt?: string | null;
  moderatorNote?: string | null;
  infractions?: Infraction[] | null;
  effects?: { skipped?: unknown }[] | null;
  appeal?: { status?: unknown } | null;
}

export interface CasesReply {
  cases?: ModCase[] | null;
  blockingWarning?: unknown;
  notices?: unknown[] | null;
}

type CaseRequest = <T = unknown>(path: string, options?: ApiOptions) => Promise<T>;

const when = (iso: string | null | undefined): string => (iso ? new Date(iso).toLocaleString(currentLocale()) : "");
// Locale keys are camelCase; the API's codes are snake_case.
const camel = (code: unknown): string => String(code).replace(/_([a-z])/g, (_whole: string, next: string) => next.toUpperCase());

export const reasonLabel = (reason: unknown): string => t("modnotice.reason." + camel(reason));
export const outcomeLabel = (outcome: unknown): string => t("modnotice.outcome." + camel(outcome));
export const statusLabel = (status: unknown): string => t("modnotice.status." + camel(status));
export const reasonList = (infractions: readonly Infraction[] | null | undefined): string =>
  [...new Set((infractions || []).map((inf) => reasonLabel(inf.reason)))].join(", ");

function button(document: Document, label: string, className = "button"): HTMLButtonElement {
  const node = document.createElement("button");
  node.type = "button";
  node.className = className;
  node.textContent = label;
  return node;
}

// One appeal form per case (warnings may be appealed before "I understand").
function appealForm(
  document: Document,
  item: ModCase,
  request: CaseRequest,
  onDone: (message: string) => void,
): HTMLFormElement {
  const form = createForm(document, "case-appeal", [
    createTextarea(document, {
      id: "case-appeal-" + item.id,
      name: "body",
      label: t("modnotice.appealLabel"),
      required: true,
      maxLength: APPEAL_MAX,
      rows: 3,
    }),
  ], t("modnotice.appeal"));
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const body = form.querySelector("textarea")?.value.trim() ?? "";
    if (!body) return;
    await request("/api/me/cases/" + item.id + "/appeal", { method: "POST", body: { body } });
    onDone(t("modnotice.appealSent"));
  });
  return form;
}

function appealState(document: Document, item: ModCase): HTMLParagraphElement | null {
  if (!item.appeal) return null;
  const key = item.appeal.status === "pending"
    ? "modnotice.appealPending"
    : item.appeal.status === "approved" ? "appeals.approved" : "appeals.denied";
  const line = document.createElement("p");
  line.className = "muted";
  line.textContent = t(key);
  return line;
}

// Body shared by the notices and the history: reasons, the note the mods
// left, what was removed (or that it can't come back), the appeal state.
function caseBody(document: Document, item: ModCase): HTMLElement[] {
  const parts: HTMLElement[] = [];
  const reasons = reasonList(item.infractions);
  if (reasons) parts.push(Object.assign(document.createElement("p"), { textContent: t("modnotice.reasons", { list: reasons }) }));
  if (item.moderatorNote) {
    parts.push(Object.assign(document.createElement("p"), { textContent: t("modnotice.note", { note: item.moderatorNote }) }));
  }
  for (const inf of item.infractions || []) {
    if (!inf.snapshot) continue;
    const quote = document.createElement("blockquote");
    quote.className = "mod-case-snapshot";
    quote.textContent = inf.snapshot;
    parts.push(quote);
  }
  if ((item.effects || []).some((effect) => effect.skipped === "not_restorable")) {
    parts.push(Object.assign(document.createElement("p"), { className: "muted", textContent: t("modnotice.notRestorable") }));
  }
  const appeal = appealState(document, item);
  if (appeal) parts.push(appeal);
  return parts;
}

function noticeCard(
  document: Document,
  item: ModCase,
  request: CaseRequest,
  refresh: () => Promise<void>,
): HTMLElement {
  const card = document.createElement("section");
  card.className = "panel mod-notice";
  card.dataset.caseId = String(item.id);
  const warning = item.outcome === "warning";
  card.setAttribute("role", warning ? "alert" : "status");
  addText(document, card, "h2", t(warning ? "modnotice.warningTitle" : "modnotice.removalTitle"));
  if (warning) addText(document, card, "p", t("modnotice.warningBody"));
  card.append(...caseBody(document, item));
  addText(document, card, "p", t("modnotice.caseLine", { id: item.id, when: when(item.createdAt) }), "muted");
  const actions = document.createElement("div");
  actions.className = "form-actions";
  const done = button(document, t(warning ? "modnotice.understand" : "modnotice.gotIt"), "button button-primary");
  done.addEventListener("click", async () => {
    done.disabled = true;
    try {
      await request("/api/me/cases/" + item.id + (warning ? "/acknowledge" : "/seen"), { method: "POST", body: {} });
      await refresh();
    } finally {
      done.disabled = false;
    }
  });
  actions.append(done);
  card.append(actions);
  // After an appeal the refresh repaints this card with "waiting for a mod".
  if (!item.appeal) card.append(appealForm(document, item, request, () => refresh()));
  return card;
}

// createModerationNotices(data, document, request, refresh) -> the notices
// for GET /api/me/cases: the unread warning first, then unseen removals.
export function createModerationNotices(
  data: CasesReply | null | undefined,
  document: Document,
  request: CaseRequest = api,
  refresh: () => Promise<void> = async () => {},
): HTMLDivElement {
  const wrap = document.createElement("div");
  wrap.className = "mod-notices";
  const cases = Array.isArray(data?.cases) ? data.cases : [];
  const ids = [...(data?.blockingWarning ? [data.blockingWarning] : []), ...(Array.isArray(data?.notices) ? data.notices : [])];
  for (const id of ids) {
    const item = cases.find((entry) => entry.id === id);
    if (item) wrap.append(noticeCard(document, item, request, refresh));
  }
  return wrap;
}

// Paint (or repaint) the notices above the page. Safe to call often.
export async function showModerationNotices(document: Document, request: CaseRequest = api): Promise<void> {
  const main = document.getElementById("main-content");
  if (!main) return;
  let mount = document.getElementById(MOUNT_ID);
  if (!mount) {
    mount = document.createElement("div");
    mount.id = MOUNT_ID;
    main.before(mount);
  }
  const refresh = () => showModerationNotices(document, request);
  const data = await request<CasesReply | null>("/api/me/cases");
  mount.replaceChildren(createModerationNotices(data, document, request, refresh));
}

// "My moderation history" for the settings hub: every case, newest first.
export function createModerationHistory(
  data: CasesReply | null | undefined,
  document: Document,
  request: CaseRequest = api,
): HTMLElement {
  const section = document.createElement("section");
  section.className = "panel mod-history";
  section.id = "moderation-history";
  addText(document, section, "h2", t("modnotice.historyTitle"));
  const cases = Array.isArray(data?.cases) ? data.cases : [];
  if (!cases.length) {
    addText(document, section, "p", t("modnotice.historyEmpty"), "empty-state");
    return section;
  }
  const list = document.createElement("ul");
  list.className = "mod-history-list";
  for (const item of cases) {
    const row = document.createElement("li");
    row.className = "mod-history-item";
    addText(document, row, "h3", outcomeLabel(item.outcome));
    addText(document, row, "p", t("modnotice.caseLine", { id: item.id, when: when(item.createdAt) }), "muted");
    if (item.status !== "active") addText(document, row, "p", statusLabel(item.status), "muted");
    row.append(...caseBody(document, item));
    if (item.status === "active" && !item.appeal && item.outcome !== "ban" && item.outcome !== "permanent_ban") {
      row.append(appealForm(document, item, request, (message: string) => {
        row.querySelector("form")?.remove();
        addText(document, row, "p", message, "muted");
      }));
    }
    list.append(row);
  }
  section.append(list);
  return section;
}

// Statements of reasons (GET /api/me/statements, api/statements.ts): every
// decision that restricted this member, with what happened and why.
export interface Statement {
  id: string;
  status?: string;
  target?: { kind?: string; id?: string };
  restriction?: string;
  startsAt?: string | null;
  endsAt?: string | null;
  facts?: string;
  origin?: string;
  automatedDetection?: boolean;
  automatedDecision?: boolean;
  ground?: { kind?: string; reference?: string };
  explanation?: string;
  redress?: { kind?: string; caseId?: string | null; contact?: string };
  reversedAt?: string | null;
}
export interface StatementsReply { statements?: Statement[] | null; nextBefore?: string | null }

function restrictionLabel(restriction: string | undefined): string {
  switch (restriction) {
    case "visibility": return t("modnotice.restriction.visibility");
    case "feature_limit": return t("modnotice.restriction.featureLimit");
    case "account_suspension": return t("modnotice.outcome.ban");
    case "account_termination": return t("modnotice.outcome.permanentBan");
    default: return t("modnotice.outcome.removal");
  }
}

function statementRow(document: Document, item: Statement): HTMLLIElement {
  const row = document.createElement("li");
  row.className = "mod-history-item";
  const post = item.target?.kind === "post" || item.target?.kind === "reply" ? ` · #${item.target.id}` : "";
  addText(document, row, "h4", restrictionLabel(item.restriction) + post);
  if (item.reversedAt) addText(document, row, "p", t("modnotice.reversed", { when: when(item.reversedAt) }), "muted");
  addText(document, row, "p", item.endsAt
    ? t("modnotice.scope", { start: when(item.startsAt), end: when(item.endsAt) })
    : t("modnotice.scopeOpen", { start: when(item.startsAt) }), "muted");
  addText(document, row, "p", item.facts ?? "");
  addText(document, row, "p", t("modnotice.reasons", {
    list: [item.ground?.reference, item.explanation].filter(Boolean).join(" · "),
  }));
  const how = [t(item.origin === "notice" ? "modnotice.origin.notice" : "modnotice.origin.own")];
  if (item.automatedDetection) how.push(t("modnotice.auto.detected"));
  how.push(t(item.automatedDecision ? "modnotice.auto.decided" : "modnotice.auto.person"));
  addText(document, row, "p", how.join(" · "), "muted");
  if (item.status !== "reversed") addText(document, row, "p", t("modnotice.redress", { contact: item.redress?.contact ?? "" }), "muted");
  return row;
}

// Adds the list under the cases; nothing at all when there are none.
export async function appendStatements(section: HTMLElement, document: Document, request: CaseRequest = api): Promise<void> {
  const load = (before = "") => request<StatementsReply | null>("/api/me/statements" + (before ? "?before=" + encodeURIComponent(before) : ""));
  const first = await load().catch(() => null);
  if (!first?.statements?.length) return;
  section.querySelector(".empty-state")?.remove();
  addText(document, section, "h3", t("modnotice.statementsTitle"));
  const list = document.createElement("ul");
  list.className = "mod-history-list";
  const more = button(document, t("nav.more"));
  let next: string | null = null;
  const paint = (reply: StatementsReply | null): void => {
    for (const item of reply?.statements ?? []) list.append(statementRow(document, item));
    next = reply?.nextBefore ?? null;
    if (!next) more.remove();
  };
  section.append(list, more);
  more.addEventListener("click", async () => {
    if (!next) return;
    more.disabled = true;
    try {
      paint(await load(next));
    } finally {
      more.disabled = false;
    }
  });
  paint(first);
}

// 2026-12-16: the panel goes in straight away (a loading line) and fills in
// when the cases arrive, so the settings hub can file it under its own
// "moderation" tab; appended late, it used to land outside every tab.
export function renderModerationHistory(
  parent: HTMLElement,
  request: CaseRequest = api,
): { section: HTMLElement; done: Promise<void> } {
  const document = parent.ownerDocument;
  const section = document.createElement("section");
  section.className = "panel mod-history";
  section.id = "moderation-history";
  addText(document, section, "h2", t("modnotice.historyTitle"));
  addText(document, section, "p", t("common.loading"), "muted");
  parent.append(section);
  const fill = (data: CasesReply | null | undefined): void => {
    const fresh = createModerationHistory(data, document, request);
    const heading = section.querySelector("h2");
    section.replaceChildren(...(heading ? [heading] : []), ...Array.from(fresh.childNodes).slice(1));
  };
  // Offline or signed out: say so instead of a stuck loading line (an empty
  // history would read as "no cases"); the rest of the settings still render.
  const fail = () => {
    section.querySelector("p")?.remove();
    addText(document, section, "p", t("common.unknownError"), "muted");
  };
  const done = request<CasesReply | null>("/api/me/cases").then(fill, fail)
    .then(() => appendStatements(section, document, request));
  return { section, done };
}
