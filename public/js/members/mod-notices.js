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

// What a moderator decided about somebody's posts, for the member: the notice
// above the page, the history in the settings, and the appeal.
import { api } from "../core/api.js";
import { el, main, panel, setMessage } from "../core/dom.js";
import { form, textareaField } from "../core/forms.js";
import { currentLocale, t } from "../core/i18n.js";
import { state } from "../core/state.js";

const CASES = "/api/me/cases";
const APPEAL_CHARS = 1000;
const NO_APPEAL_HERE = ["ban", "permanent_ban"];

// The server writes snake_case, the texts have camelCase names.
const words = (kind, code) => t(`modnotice.${kind}.${String(code).replace(/_([a-z])/g, (_, letter) => letter.toUpperCase())}`);
const line = (text, name) => el("p", { class: name, text });
const caseLine = ({ id, createdAt }) => line(t("modnotice.caseLine", { id, when: createdAt ? new Date(createdAt).toLocaleString(currentLocale()) : "" }), "muted");

const APPEAL_STATES = Object.freeze({ pending: "modnotice.appealPending", approved: "appeals.approved" });

function caseBody({ infractions, moderatorNote, effects, appeal }) {
  const reasons = [...new Set((infractions ?? []).map(({ reason }) => words("reason", reason)))].join(", ");
  return [
    reasons && line(t("modnotice.reasons", { list: reasons })),
    moderatorNote && line(t("modnotice.note", { note: moderatorNote })),
    (infractions ?? []).filter(({ snapshot }) => snapshot).map(({ snapshot }) => el("blockquote", { class: "mod-case-snapshot", text: snapshot })),
    (effects ?? []).some(({ skipped }) => skipped === "not_restorable") && line(t("modnotice.notRestorable"), "muted"),
    appeal && line(t(APPEAL_STATES[appeal.status] ?? "appeals.denied"), "muted"),
  ];
}

function appealForm(id) {
  const box = form("case-appeal", [
    textareaField({ id: `case-appeal-${id}`, name: "body", label: t("modnotice.appealLabel"), rows: 3, maxlength: APPEAL_CHARS, required: true }),
  ], t("modnotice.appeal"));
  box.dataset.caseId = id;
  return box;
}

async function sendAppeal(sent, text) {
  const body = text("body").trim();
  if (!body) {
    setMessage();
    return;
  }
  await api(`${CASES}/${sent.dataset.caseId}/appeal`, { method: "POST", body: { body } });
  setMessage(t("modnotice.appealSent"));
  // A notice is read again, and then says it waits for a mod.
  if (sent.closest(".mod-notices")) await showNotices();
  else sent.replaceWith(line(t("modnotice.appealSent"), "muted"));
}

// ---- above the page ---------------------------------------------------------------------

function notice(one) {
  const warning = one.outcome === "warning";
  const done = el("button", { type: "button", class: "button button-primary", icon: "check", text: t(warning ? "modnotice.understand" : "modnotice.gotIt") });
  done.addEventListener("click", async () => {
    done.disabled = true;
    try {
      await api(`${CASES}/${one.id}/${warning ? "acknowledge" : "seen"}`, { method: "POST", body: {} });
      await showNotices();
    } catch (error) {
      setMessage(error.message, true);
    } finally {
      done.disabled = false;
    }
  });
  return el("section", { class: "panel mod-notice", role: warning ? "alert" : "status", data: { caseId: one.id } },
    el("h2", { text: t(warning ? "modnotice.warningTitle" : "modnotice.removalTitle") }),
    warning && line(t("modnotice.warningBody")),
    caseBody(one),
    caseLine(one),
    el("div", { class: "form-actions" }, done),
    !one.appeal && appealForm(one.id));
}

/** The warning nobody has read yet first, then what was removed. */
export async function showNotices() {
  const { cases = [], blockingWarning, notices } = await api(CASES) ?? {};
  if (!state.user) return;
  const waiting = [blockingWarning, ...(notices ?? [])].map((id) => id && cases.find((one) => one.id === id)).filter(Boolean);
  let place = document.querySelector("#mod-notices");
  if (!place) {
    place = el("div", { id: "mod-notices" });
    main().before(place);
  }
  place.replaceChildren(el("div", { class: "mod-notices" }, waiting.map(notice)));
}

export const clearNotices = () => document.querySelector("#mod-notices")?.remove();

// ---- the history in the settings --------------------------------------------------------------

const historyItem = (one) => el("li", { class: "mod-history-item" },
  el("h3", { text: words("outcome", one.outcome) }),
  caseLine(one),
  one.status !== "active" && line(words("status", one.status), "muted"),
  caseBody(one),
  one.status === "active" && !one.appeal && !NO_APPEAL_HERE.includes(one.outcome) && appealForm(one.id));

export function historyPanel() {
  const loading = line(t("common.loading"), "muted");
  const box = panel({ icon: "gavel", text: t("modnotice.historyTitle") }, "", loading);
  box.classList.add("mod-history");
  api(CASES).then((answer) => {
    const cases = answer?.cases ?? [];
    loading.replaceWith(cases.length ? el("ul", { class: "mod-history-list" }, cases.map(historyItem)) : line(t("modnotice.historyEmpty"), "empty-state"));
  }, () => { loading.textContent = t("common.unknownError"); });
  return box;
}

export const FORMS = { "case-appeal": sendAppeal };
