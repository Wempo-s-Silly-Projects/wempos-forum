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

// Staff need a fresh code from their authenticator app to set a password
// (api/core/set-password.ts). The forms can't know that up front (a reset
// link doesn't say whose it is), so the code field appears the first time
// the server asks for one; the member fills it in and sends the form again.
import { fieldOf } from "./api.js";
import { createInput } from "./forms.js";
import { t } from "./i18n.js";

const FIELD = "totpCode";
const CODE_WANTED = "staff_password_code";

function askForCode(form                 )       {
  let input = form.querySelector                  (`input[name="${FIELD}"]`);
  if (!input) {
    const field = createInput(form.ownerDocument, {
      id: `${form.dataset.form ?? "password"}-totp`, name: FIELD, label: t("twofa.confirmCode"),
      autoComplete: "one-time-code", inputMode: "numeric", pattern: "[0-9]{6}", required: true, minLength: 6, maxLength: 6,
    });
    form.querySelector("button[type=submit]")?.before(field);
    input = form.querySelector                  (`input[name="${FIELD}"]`);
  }
  // A code works once, so a refused one never needs sending again.
  if (input) input.value = "";
  input?.focus();
}

/** Sends a password form, with the 2FA code once the form has that field.
 *  The refusal still reaches the caller, which shows it as usual. */
export async function sendWithStaffCode   (
  form                 , send                                             ,
)             {
  const code = form.querySelector                  (`input[name="${FIELD}"]`)?.value.trim();
  try {
    return await send(code ? { totpCode: code } : {});
  } catch (error) {
    if (fieldOf(error, "code") === CODE_WANTED) askForCode(form);
    throw error;
  }
}
