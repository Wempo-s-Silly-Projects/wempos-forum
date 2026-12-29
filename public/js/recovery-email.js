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

// Recovery email, settings side (2026-12-20; api/recovery-email.ts). A panel
// in Settings > Security right after "change password": the confirmed
// address (if any), an address waiting for its link, and a form to add or
// change it (email + current password + the 2FA code when it's on + an
// unchecked "we'll only use it for..." box), plus a remove form. Only the
// member themself ever sees the address. All text via textContent.
import { api, fieldOf } from "./api.js";
import { createCheckbox, createForm, createInput } from "./forms.js";
import { setMessage } from "./dom.js";
import { t } from "./i18n.js";

                          
                      
                      
                  
                    
 

const passwordField = (document          , id        ) => createInput(document, {
  id, name: "currentPassword", label: t("feed.currentPassword"),
  type: "password", autoComplete: "current-password", required: true, maxLength: 128,
});

const codeField = (document          , id        ) => createInput(document, {
  id, name: "code", label: t("twofa.codeOrBackup"),
  autoComplete: "one-time-code", required: true, minLength: 6, maxLength: 16,
});

function statusLine(document          , data                )              {
  const line = document.createElement("p");
  line.className = "recovery-email-status";
  line.setAttribute("role", "status");
  const email = typeof data.email === "string" ? data.email : "";
  const pending = fieldOf(data.pending, "email");
  const parts = [email ? t("recoveryEmail.current", { email }) : t("recoveryEmail.none")];
  if (typeof pending === "string" && pending) parts.push(t("recoveryEmail.pending", { email: pending }));
  line.textContent = parts.join(" ");
  return line;
}

export function fillRecoveryEmailPanel(panel             , data                , document           = globalThis.document)       {
  for (const stale of [...panel.querySelectorAll(".recovery-email-body")]) stale.remove();
  const body = document.createElement("div");
  body.className = "recovery-email-body";
  if (data.available !== true) {
    const off = document.createElement("p");
    off.className = "muted";
    off.textContent = t("errors.emailUnavailable");
    body.append(off);
    panel.append(body);
    return;
  }
  const twoFactor = data.twoFactor === true;
  body.append(statusLine(document, data));
  const addForm = createForm(document, "recovery-email", [
    createInput(document, {
      id: "recovery-email-address", name: "email", label: t("recoveryEmail.email"),
      type: "email", autoComplete: "email", required: true, maxLength: 254,
    }),
    passwordField(document, "recovery-email-password"),
    ...(twoFactor ? [codeField(document, "recovery-email-code")] : []),
    createCheckbox(document, { id: "recovery-email-consent", name: "consent", label: t("recoveryEmail.consent") }),
  ], t("recoveryEmail.save"));
  body.append(addForm);
  if (typeof data.email === "string" && data.email) {
    const removeForm = createForm(document, "recovery-email-remove", [
      passwordField(document, "recovery-email-remove-password"),
      ...(twoFactor ? [codeField(document, "recovery-email-remove-code")] : []),
    ], t("recoveryEmail.remove"));
    removeForm.classList.add("recovery-email-remove");
    const submit = removeForm.querySelector("button[type=\"submit\"]");
    submit?.classList.replace("button-primary", "button-secondary");
    body.append(removeForm);
  }
  panel.append(body);
}

export function createRecoveryEmailPanel(document           = globalThis.document)              {
  const panel = document.createElement("section");
  panel.className = "panel recovery-email-panel";
  const heading = document.createElement("h2");
  heading.textContent = t("recoveryEmail.title");
  const note = document.createElement("p");
  note.className = "muted";
  note.textContent = t("recoveryEmail.note");
  panel.append(heading, note);
  return panel;
}

function reload(panel             , document          )                {
  return api                ("/api/me/email").then((data) => fillRecoveryEmailPanel(panel, data, document));
}

// Mounted by the settings renderer right after the change-password panel. A
// failed read leaves just the heading and the note.
export function renderRecoveryEmailSettings(account         , document           = globalThis.document)              {
  const panel = createRecoveryEmailPanel(document);
  account.append(panel);
  reload(panel, document).catch(() => {});
  return panel;
}

const ticked = (form                 , name        )          =>
  form.querySelector                  (`input[name="${name}"]`)?.checked === true;

async function submitAdd(form                 , text                          )                {
  const result = await api("/api/me/email", {
    method: "POST",
    body: {
      email: text("email"), currentPassword: text("currentPassword"), consent: ticked(form, "consent"),
      ...(text("code") ? { code: text("code") } : {}),
    },
  });
  const pending = fieldOf(fieldOf(result, "pending"), "email");
  const panel = form.closest             (".recovery-email-panel");
  if (panel) await reload(panel, form.ownerDocument);
  setMessage(t("recoveryEmail.sent", { email: typeof pending === "string" ? pending : text("email") }));
}

async function submitRemove(form                 , text                          )                {
  await api("/api/me/email", {
    method: "DELETE",
    body: { currentPassword: text("currentPassword"), ...(text("code") ? { code: text("code") } : {}) },
  });
  const panel = form.closest             (".recovery-email-panel");
  if (panel) await reload(panel, form.ownerDocument);
  setMessage(t("recoveryEmail.removed"));
}

export const FORM_HANDLERS = {
  "recovery-email": (form                 , text                          ) => submitAdd(form, text),
  "recovery-email-remove": (form                 , text                          ) => submitRemove(form, text),
};
