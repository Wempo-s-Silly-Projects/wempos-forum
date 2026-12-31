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

// The first two boxes of the sign-up form, with their rules said up front. The
// server paints them too (api/first-screen.js), so typing can start right away.
import { inputField } from "../core/forms.js";
import { t } from "../core/i18n.js";
import { setting } from "../core/site.js";

export const MAX_PASSWORD = 128;

export const newPassword = (id, label, minlength, description) => inputField({
  id, name: "password", label, type: "password", autocomplete: "new-password", required: true, minlength, maxlength: MAX_PASSWORD, description,
});

export function signUpFields() {
  const least = setting("min_username_length");
  const most = Math.max(least, setting("max_username_length"));
  const shortest = setting("min_password_length");
  return [
    inputField({
      id: "signup-username", name: "username", label: t("auth.username"), autocomplete: "username", required: true, minlength: least, maxlength: most,
      pattern: "[A-Za-z0-9_]+", autocapitalize: "none", spellcheck: "false", description: t("auth.usernameRule", { min: least, max: most }),
    }),
    newPassword("signup-password", t("auth.password"), shortest, t("auth.passwordRule", { min: shortest })),
  ];
}
