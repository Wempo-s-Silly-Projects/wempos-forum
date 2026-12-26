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

// Cookies through cookie-es: the first of duplicate names wins, lookups use
// a null-prototype map, and values that aren't valid cookie octets are
// refused when writing.

import { parse, serialize } from "cookie-es";

/** The named cookie's value, or null. */
export function cookieValue(request, name) {
  const header = request.headers.get("Cookie");
  if (!header) return null;
  const jar = parse(header);
  return Object.hasOwn(jar, name) ? jar[name] ?? null : null;
}

/**
 * One Set-Cookie value for a session-style cookie: Path=/, HttpOnly,
 * SameSite=Lax, Secure, Max-Age and never Domain (the __Host- contract).
 * maxAge 0 clears it. Values go in as they are (tokens are base64url), so a
 * bad character throws instead of being quietly encoded.
 */
export function sessionCookie(name, value, maxAge) {
  return serialize(name, value, {
    path: "/", httpOnly: true, sameSite: "lax", secure: true, maxAge, encode: (raw) => raw,
  });
}
