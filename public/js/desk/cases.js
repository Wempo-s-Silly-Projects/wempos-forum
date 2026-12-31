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

// Moderation cases: what waits for a look, opening one, finding one, a
// member's whole history, and the log. Forms here send themselves.
import { api } from "../core/api.js";
import { el } from "../core/dom.js";
import { checkboxField, form, inputField, selectField, textareaField } from "../core/forms.js";
import { t } from "../core/i18n.js";
import { state } from "../core/state.js";
import { button, caseStatusLabel, dateTime, empty, errorText, list, muted, outcomeLabel, reasonLabel, statusLine, uniqueId, whileBusy } from "./parts.js";

const OUTCOMES = ["removal", "warning", "ban", "permanent_ban"];
const REASONS = ["spam", "advertising", "harassment", "hate", "nsfw", "personal_info", "ban_evasion", "impersonation", "other"];
const SEVERITIES = ["light", "moderate", "severe"];
const CONTENT = /^(post|reply|lobby|dm|group_dm|wall|profile):(\d{1,15})(?::(bio|status|custom_css))?$/;
const CONTENT_EXAMPLE = "post:42";
const MOST_REASONS = 10;
const [REASON_LENGTH, NOTE_LENGTH, NAME_LENGTH] = [500, 1000, 24];

const choices = (values, label) => values.map((value) => ({ value, label: label(value) }));
const field = (make, name, label, more = {}) => make({ id: uniqueId(`case-${name}`), name, label: t(`desk.cases.${label}`), ...more });
const outcomeField = (value) => field(selectField, "outcome", "outcome", { options: choices(OUTCOMES, outcomeLabel), value });
const hoursField = () => field(inputField, "hours", "hours", { type: "number" });
const whyField = () => field(inputField, "reason", "actionReason", { required: true, maxlength: REASON_LENGTH });
const noteFields = ({ moderatorNote = "", staffNote = "" } = {}) => [
  field(textareaField, "moderatorNote", "moderatorNote", { maxlength: NOTE_LENGTH, rows: 2, value: moderatorNote ?? "" }),
  field(textareaField, "staffNote", "staffNote", { maxlength: NOTE_LENGTH, rows: 2, value: staffNote ?? "" }),
];

// An admin doesn't undo a case they made, or one about themselves; the server says so too.
const mayOverturn = ({ createdBy, user }) => state.user?.role === "owner" || ![createdBy, user.id].includes(state.user?.id);

/** A form that sends itself: run(text) with text("name"); what it gives back is shown. */
function ownForm(name, fields, label, status, run) {
  const made = form(name, fields, t(label));
  made.addEventListener("submit", async (event) => {
    event.preventDefault();
    const values = new FormData(made);
    try {
      status.textContent = await whileBusy(made.querySelector("[type=submit]"), () => run((key) => String(values.get(key) ?? "").trim())) ?? "";
    } catch (error) {
      status.textContent = errorText(error);
    }
  });
  return made;
}

const reasonFields = () => el("fieldset", { class: "case-infraction" },
  field(selectField, "infReason", "reason", { options: choices(REASONS, reasonLabel) }),
  field(selectField, "infSeverity", "severity", { options: choices(SEVERITIES, (level) => t(`desk.cases.severity.${level}`)) }),
  field(inputField, "infDetails", "details", { maxlength: REASON_LENGTH }),
  inputField({ id: uniqueId("case-content"), name: "infContent", label: t("desk.cases.content", { example: CONTENT_EXAMPLE }), maxlength: 40 }));

/** "profile:7:bio" -> what the server wants; null when it's no such thing. */
export function readContent(text) {
  const [, contentKind, id, part] = CONTENT.exec(text) ?? [];
  return contentKind ? { contentKind, contentId: Number(id), ...(part && { field: part }) } : null;
}

function readReason(box) {
  const text = (name) => box.querySelector(`[name=${name}]`).value.trim();
  const [details, content] = [text("infDetails"), text("infContent")];
  const about = content && readContent(content);
  if (about === null) throw new Error(t("desk.cases.contentInvalid", { example: CONTENT_EXAMPLE }));
  return { reason: text("infReason"), severity: text("infSeverity"), ...(details && { details }), ...(about || {}) };
}

function openCase(viewer, show) {
  const status = statusLine("desk-cases-status");
  const more = button(t("desk.cases.addReason"), "plus", () => {
    if (made.querySelectorAll(".case-infraction").length < MOST_REASONS) more.before(reasonFields());
  });
  const made = ownForm("case-open", [
    field(inputField, "username", "username", { required: true, maxlength: NAME_LENGTH }), outcomeField(), hoursField(), reasonFields(), more, ...noteFields(),
    field(checkboxField, "removeContent", "removeContent"),
    ...(viewer.role === "owner" ? [field(checkboxField, "ipBan", "ipBan")] : []),
  ], "desk.cases.openButton", status, async (text) => {
    const outcome = text("outcome");
    const { case: opened } = await api("/api/admin/cases", { method: "POST", body: {
      username: text("username"), outcome, infractions: [...made.querySelectorAll(".case-infraction")].map(readReason),
      moderatorNote: text("moderatorNote") || null, staffNote: text("staffNote") || null,
      removeContent: text("removeContent") === "on", ipBan: text("ipBan") === "on",
      ...(outcome === "ban" && { hours: Number(text("hours")) }),
    } });
    show(opened);
    return t("desk.cases.opened", { id: opened.id });
  });
  return el("section", { class: "desk-cases-open" }, el("h2", { icon: "plus", text: t("desk.cases.openTitle") }), made, status);
}

const caseHead = (item) => t("desk.cases.caseHead", {
  id: item.id, username: item.user?.username || "?", outcome: outcomeLabel(item.outcome), status: caseStatusLabel(item.status),
});
const suggested = (item) => item.suggestedHours > 0 && muted(t("desk.cases.suggested", { hours: item.suggestedHours }));
const line = (text) => el("p", { text });

function caseFacts(item) {
  const reasons = [...new Set(list(item.infractions).map(({ reason }) => reasonLabel(reason)))].join(", ");
  return [
    el("h3", { text: caseHead(item) }),
    reasons && line(t("modnotice.reasons", { list: reasons })),
    item.moderatorNote && line(t("modnotice.note", { note: item.moderatorNote })),
    item.staffNote && muted(t("desk.cases.staffNoteLine", { note: item.staffNote })),
    item.status === "pending_review" && suggested(item),
    list(item.infractions).filter(({ snapshot }) => snapshot).map(({ snapshot }) => el("blockquote", { class: "mod-case-snapshot", text: snapshot })),
    list(item.effects).some(({ skipped }) => skipped === "not_restorable") && muted(t("modnotice.notRestorable")),
    list(item.events).length > 0 && el("ol", { class: "case-events" }, item.events.map((event) => el("li", { text: t("desk.cases.eventLine", {
      when: dateTime(event.createdAt), actor: event.actor || "?", action: event.action, reason: event.reason || "",
    }) }))),
  ];
}

const boxesOf = (card) => new Map([...card.querySelectorAll("form [name]")].map((box) => [`${box.form.dataset.form} ${box.name}`, box]));

/**
 * What somebody typed in the other forms of a card comes along to the one that
 * takes its place. Answers the box they're still typing in, if there is one.
 */
function carryOver(card, next, untouched, sentForm) {
  const boxes = boxesOf(next);
  let typingIn = null;
  for (const [key, box] of boxesOf(card)) {
    const twin = box.form.dataset.form !== sentForm && boxes.get(key);
    if (!twin) continue;
    if (box.value !== untouched.get(key)) twin.value = box.value;
    if (box === document.activeElement) typingIn = twin;
  }
  return typingIn;
}

/** Everything about one case, and the forms that change it. */
export function caseCard(item) {
  const status = statusLine("desk-cases-status");
  const change = (action, body, method = "POST") => async (text) => {
    const { case: now } = await api(`/api/admin/cases/${item.id}/${action}`, { method, body: body(text) });
    const next = caseCard(now);
    const typingIn = carryOver(card, next, untouched, `case-${action}`);
    card.replaceWith(next);
    next.querySelector(".desk-cases-status").textContent = t("desk.cases.saved");
    (typingIn ?? next).focus({ preventScroll: true });
  };
  const hours = (text) => (text("hours") ? { hours: Number(text("hours")) } : {});
  const overturn = () => {
    const made = ownForm("case-overturn", [whyField()], "desk.cases.overturnButton", status, change("overturn", (text) => ({ reason: text("reason") })));
    made.querySelector("[type=submit]").className = "button button-danger";
    return made;
  };
  const card = el("article", { class: "case-card", tabindex: "-1", data: { caseId: item.id } }, caseFacts(item),
    item.status === "pending_review" && ownForm("case-confirm", [hoursField(), whyField()], "desk.cases.confirmButton", status,
      change("confirm", (text) => ({ reason: text("reason"), ...hours(text) }))),
    item.status !== "overturned" && [
      ownForm("case-amend", [outcomeField(item.outcome), hoursField(), whyField()], "desk.cases.amendButton", status,
        change("amend", (text) => ({ outcome: text("outcome"), reason: text("reason"), ...hours(text) }))),
      mayOverturn(item) && overturn(),
    ],
    ownForm("case-notes", noteFields(item), "desk.cases.notesButton", status,
      change("notes", (text) => ({ moderatorNote: text("moderatorNote"), staffNote: text("staffNote") }), "PATCH")),
    status);
  const untouched = new Map([...boxesOf(card)].map(([key, box]) => [key, box.value]));
  return card;
}

function finder({ name, title, label, input, run }) {
  const status = statusLine("desk-cases-status");
  return [el("h2", { text: t(title) }), ownForm(name, [input], label, status, run), status];
}

const findCase = (show) => el("section", {}, finder({
  name: "case-find", title: "desk.cases.findTitle", label: "desk.cases.findButton",
  input: field(inputField, "caseId", "caseId", { required: true, maxlength: 10 }),
  run: async (text) => show((await api(`/api/admin/cases/${encodeURIComponent(text("caseId").toUpperCase())}`)).case),
}));

// What happened before there were cases is folded away at the end.
function oldHistory({ bans, automod }) {
  const entry = (action) => ({ createdAt, reason, action: did }) => el("li", { text: t("desk.cases.archiveLine", {
    when: dateTime(createdAt), action: action ?? `AutoMod ${did}`, reason: reason || "" }) });
  const lines = [...list(bans).map(entry(outcomeLabel("ban"))), ...list(automod).map(entry())];
  return lines.length > 0 && el("details", { class: "v3-archive" }, el("summary", { text: t("desk.cases.archive") }), el("ul", {}, lines));
}

const memberHistory = ({ user, activePoints, cases: all, archive }) => el("div", { class: "member-moderation" },
  line(t("desk.cases.points", { username: user.username, points: activePoints })),
  list(all).length ? all.map(caseCard) : empty("modnotice.historyEmpty"),
  oldHistory(archive ?? {}));

function findMember() {
  const results = el("div");
  return el("section", {}, finder({
    name: "case-member", title: "desk.cases.lookupTitle", label: "desk.cases.lookupButton",
    input: field(inputField, "username", "username", { required: true, maxlength: NAME_LENGTH }),
    run: async (text) => results.replaceChildren(memberHistory(await api(`/api/admin/moderation/member?username=${encodeURIComponent(text("username"))}`))),
  }), results);
}

function waitingCase(item) {
  const row = el("div", { class: "case-row" }, line(caseHead(item)), suggested(item),
    button(t("desk.cases.findButton"), "magnifier", async ({ currentTarget }) => {
      try {
        const { case: found } = await whileBusy(currentTarget, () => api(`/api/admin/cases/${item.id}`));
        row.replaceChildren(caseCard(found));
        row.firstChild.focus({ preventScroll: true });
      } catch (error) {
        status.textContent = errorText(error);
      }
    }));
  const status = statusLine("desk-cases-status");
  row.append(status);
  return row;
}

const waitingCases = (pending) => el("section", { class: "desk-cases-pending" }, el("h2", { icon: "hourglass", text: t("desk.cases.pendingTitle") }),
  pending.length ? el("div", {}, pending.map(waitingCase)) : empty("desk.cases.pendingEmpty"));

const caseLog = (events) => el("section", { class: "desk-cases-log" }, el("h2", { icon: "history", text: t("desk.cases.logTitle") }),
  events.length ? el("ol", {}, events.map((event) => el("li", { text: t("desk.cases.logLine", {
    when: dateTime(event.createdAt), actor: event.actor || "?", action: event.action, id: event.caseId || "-", target: event.target || "-", reason: event.reason || "",
  }) }))) : empty("desk.cases.logEmpty"));

export const cases = {
  load: async (ask) => {
    const [waiting, log] = await Promise.all([ask("/api/admin/cases?status=pending_review"), ask("/api/admin/case-events")]);
    return { pending: list(waiting.cases), events: list(log.events) };
  },
  build: ({ pending, events }, viewer) => {
    const found = el("div", { class: "desk-cases-found" });
    const show = (item) => { found.replaceChildren(caseCard(item)); };
    return el("div", { class: "desk-cases" }, waitingCases(pending), openCase(viewer, show), findCase(show), found, findMember(), caseLog(events));
  },
};

/**
 * Something else still keeps this post hidden. Tick what to let go of and say
 * why; a case's own hold only goes away with the case, and the owner's only
 * with the owner. Null when there's nothing here this person can do.
 */
export function releaseHolds(stillHeld, release) {
  const status = statusLine("desk-cases-status");
  const holds = stillHeld.flatMap((entry) => entry.holds);
  const loose = holds.filter(({ mayRelease }) => mayRelease);
  const fromCases = holds.filter(({ holderKind }) => holderKind === "case").map(({ id }) => muted(t("desk.holds.caseHold", { id })));
  if (!loose.length) return fromCases.length ? el("div", { class: "release-holds" }, fromCases) : null;
  const made = ownForm("release-holds", [
    ...fromCases,
    ...loose.map(({ id, holderKind }) => checkboxField({ id: uniqueId("hold"), name: `hold-${id}`, label: t("desk.holds.hold", { kind: holderKind, id }) })),
    inputField({ id: uniqueId("hold-reason"), name: "reason", label: t("desk.holds.reason"), required: true, maxlength: REASON_LENGTH }),
  ], "desk.holds.release", status, async (text) => {
    await release({ release: loose.filter(({ id }) => text(`hold-${id}`) === "on").map(({ id }) => id), reason: text("reason") });
  });
  return el("div", { class: "release-holds" }, line(t("desk.holds.title")), made, status);
}
