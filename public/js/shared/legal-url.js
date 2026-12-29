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

// Links the owner can set (terms, privacy, FAQ): an https:// URL without
// credentials, or a same-site path like "/terms". Never javascript:, data:,
// protocol-relative "//host" or backslash tricks. The server checks before
// saving and the footer checks again before drawing.

// eslint-disable-next-line no-control-regex -- control characters are what it looks for
const URL_CONTROL = /[\u0000-\u0020\u007f\\]/;

/** The link to use, or "" when it isn't a safe one. */
export function safeLegalUrl(raw) {
  if (typeof raw !== "string") return "";
  const text = raw.trim();
  if (!text || URL_CONTROL.test(text)) return "";
  if (text.startsWith("/")) return text.startsWith("//") ? "" : text;
  try {
    const url = new URL(text);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : "";
  } catch {
    return "";
  }
}
