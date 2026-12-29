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

// v4.0 plan 4 Task 7: the appeals concern — the desk's approve/deny submits
// and the session-less ban appeal from the ban screen (the /appeals route
// itself went away with the auto-mod removal in v4.2; ban appeals file from
// the ban screen, where there is no session). Bodies moved verbatim out of
// app.js; bare renderRoute calls inside moved bodies re-read the boot state
// (state.renderRoute).
import { api } from "../api.js";
import { setMessage } from "../dom.js";
import { addText, createInput } from "../forms.js";
import { state } from "../state.js";
import { t } from "../i18n.js";

                                          

async function submitAppealDecision(form                 )                {
  await api("/api/admin/appeals/" + encodeURIComponent(String(form.dataset.appealId)) + "/" + form.dataset.decision, { method: "POST" });
  await state.renderRoute?.(state.activeRoute);
  setMessage(form.dataset.decision === "approve" ? t("appeals.approved") : t("appeals.denied"));
}

async function submitBanAppealForm(form                 , text           )                {
  // The ban screen has no session, so there is no CSRF token — the same-origin
  // header is the guard, and the username + password (the identity proof)
  // travel in the body.
  const codeField = form.querySelector("#ban-appeal-code");
  try {
    await api("/api/appeals", {
      method: "POST",
      body: {
        username: text("username"), password: text("password"), body: text("body"),
        ...(codeField ? { code: text("code") } : {}),
      },
    });
  } catch (error) {
    // A 2FA account needs its code too: show the field, then the server's message.
    if (error && (error                              ).totpRequired === true && !codeField) {
      const input = createInput(document, {
        id: "ban-appeal-code", name: "code", label: t("twofa.codeOrBackup"),
        autoComplete: "one-time-code", required: true, minLength: 6, maxLength: 16,
      });
      const bodyField = form.querySelector("#ban-appeal-body");
      const anchor = bodyField?.closest?.(".form-field") || bodyField;
      if (anchor && anchor.parentNode === form) form.insertBefore(input, anchor);
      else form.prepend(input);
      input.querySelector?.("input")?.focus?.();
    }
    throw error;
  }
  setMessage(t("appeals.filed"));
  form.replaceChildren();
  addText(document, form, "p", t("appeals.received"), "empty-state");
}

export const FORM_HANDLERS = {
  "admin-appeal": (form                 ) => submitAppealDecision(form),
  "ban-appeal": (form                 , text           ) => submitBanAppealForm(form, text),
};
