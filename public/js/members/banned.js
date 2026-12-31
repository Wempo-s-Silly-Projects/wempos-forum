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

// The page a banned account gets instead of the forum: why, until when, and
// the appeal. There's no session here, so the appeal proves who's asking with
// the name and password itself.
import { api } from "../core/api.js";
import { el, heading, main, setMessage } from "../core/dom.js";
import { form, inputField, textareaField } from "../core/forms.js";
import { t } from "../core/i18n.js";
import { durationText } from "../core/time.js";

const TICK_MS = 1000;
const APPEAL_CHARS = 1000;

export const banTimeLeft = (expiresAt, now = Date.now()) => durationText(expiresAt * 1000 - now);

function countdown(expiresAt) {
  if (!Number.isFinite(expiresAt)) return el("p", { class: "banned-countdown", text: t("banned.noReactivation") });
  const line = el("p", { class: "banned-countdown" });
  const paint = () => { line.textContent = t("banned.reactivates", { time: banTimeLeft(expiresAt) }); };
  const timer = setInterval(() => (line.isConnected ? paint() : clearInterval(timer)), TICK_MS);
  paint();
  return line;
}

const codeField = () => inputField({
  id: "ban-appeal-code", name: "code", label: t("twofa.codeOrBackup"), autocomplete: "one-time-code", required: true, minlength: 6, maxlength: 16,
});

/** What the refused sign-in said, plus the name and password that were typed, so the appeal has them. */
export function bannedPanel({ reason, expiresAt, caseId, username = "", password = "" }) {
  return el("section", { class: "panel banned-screen" },
    heading({ icon: "gavel", text: t("banned.heading") }),
    el("p", { class: "banned-reason", text: typeof reason === "string" && reason ? reason : t("banned.noReason") }),
    typeof caseId === "string" && caseId ? el("p", { class: "banned-case muted", text: t("banned.caseId", { id: caseId }) }) : null,
    countdown(typeof expiresAt === "number" ? expiresAt : NaN),
    form("ban-appeal", [
      inputField({ id: "ban-appeal-username", name: "username", label: t("banned.username"), required: true, minlength: 3, maxlength: 24, value: username }),
      inputField({
        id: "ban-appeal-password", name: "password", label: t("banned.password"), type: "password",
        autocomplete: "current-password", required: true, maxlength: 128, value: password,
      }),
      textareaField({ id: "ban-appeal-body", name: "body", label: t("banned.appealBody"), required: true, maxlength: APPEAL_CHARS, rows: 4 }),
    ], t("banned.appealButton")));
}

async function sendAppeal(sent, text) {
  const code = sent.querySelector("#ban-appeal-code");
  try {
    await api("/api/appeals", {
      method: "POST",
      body: { username: text("username"), password: text("password"), body: text("body"), ...(code ? { code: text("code") } : {}) },
    });
  } catch (error) {
    // An account with two-step sign-in has to give its code too: ask for it, and say why.
    if (error.totpRequired === true && !code) {
      const field = codeField();
      sent.querySelector("#ban-appeal-body").closest(".form-field").before(field);
      field.querySelector("input").focus();
    }
    throw error;
  }
  setMessage(t("appeals.filed"));
  sent.replaceChildren(el("p", { class: "empty-state", text: t("appeals.received") }));
}

export function showBanned(details) {
  const panel = bannedPanel(details);
  main().replaceChildren(panel);
  const title = panel.querySelector("h1");
  title.tabIndex = -1;
  title.focus();
}

export const PAGES = { banned: ({ route }) => showBanned(route) };
export const ACTIONS = {};
export const FORMS = { "ban-appeal": sendAppeal };
