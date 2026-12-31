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

// A screen's JavaScript and CSS in, source code for another language out.
import { FIELDS, readCss } from "./css.js";
import { emitModule } from "./emit.js";
import { LANGUAGES } from "./languages.js";

export { Untranslatable } from "./fault.js";
export { LANGUAGES } from "./languages.js";

/**
 * translate({ name: "posts", js, css, language: "rust" }) -> { file, code }.
 * Throws Untranslatable, with the file and line, for anything it doesn't know.
 */
export function translate({ name, js, css = "", language }) {
  if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`"${name}" can't be a screen's name: small letters, numbers and - only`);
  if (!Object.hasOwn(LANGUAGES, language)) throw new Error(`"${language}" isn't one of ${Object.keys(LANGUAGES).join(", ")}`);
  const lang = LANGUAGES[language];
  const body = emitModule(js, `${name}.js`, lang);
  const listed = (style) => Object.entries(FIELDS).filter(([field]) => style[field] !== undefined).map(([field, kind]) => [field, kind, style[field]]);
  const rules = readCss(css, `${name}.css`).map(({ name: rule, when, style, strong }) => ({ name: rule, when, style: listed(style), strong: listed(strong) }));
  return { file: lang.file(name), code: `${lang.module({ name, body, rules })}\n` };
}
