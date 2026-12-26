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

// The box you write in: for a post, a reply, an edit or a message.
import { form, textareaField } from "../core/forms.js";
import { t } from "../core/i18n.js";

/** name: the form's name; fields go above the box. For now a plain box and its button. */
export const composer = ({ name, id, label, value = "", maxlength, submitLabel = t("common.save"), fields = [] }) =>
  form(name, [...fields, textareaField({ id, name: "body", label, value, maxlength, counter: true, shortcut: true })], submitLabel);
