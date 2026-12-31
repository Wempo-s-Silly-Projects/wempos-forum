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

// The door for forms sent without scripts. The app proves where a request
// comes from with a header no other site can send. A plain form can't, so
// before anything is passed on to the API this checks:
//   - whatever the browser says about where the form was (Sec-Fetch-Site,
//     Origin, Referer) has to be this forum. Lynx and w3m say little or
//     nothing, so saying nothing is fine, and saying another site never is;
//   - the form carries the session's own token, always. Another site can send
//     a form here, but it can't read the token that belongs to the visitor.
import { equalConstantTime } from "../core/crypto.js";
import { HttpError, parseContentType, readLimitedBody } from "../core/http.js";

// The longest post there is (staff's), with every character written as %XX.
const MAX_FORM_BYTES = 1024 * 1024;
// What our own forms send (api/post-replay.js takes no other).
const ONCE = /^[A-Za-z0-9_-]{16,128}$/;
const FORM_TYPE = "application/x-www-form-urlencoded";

const originOf = (address) => (URL.canParse(address) ? new URL(address).origin : null);

/** False as soon as the browser names any other place than this forum. */
export function isOwnForm(request) {
  const { origin } = new URL(request.url);
  const [site, from, referer] = ["Sec-Fetch-Site", "Origin", "Referer"].map((name) => request.headers.get(name));
  if (site !== null && site.trim().toLowerCase() !== "same-origin") return false;
  if (from !== null && from !== origin) return false;
  return !referer || originOf(referer) === origin;
}

/** The form's token is the session's. */
export const hasToken = (typed, session) => Boolean(session?.csrfToken) && equalConstantTime(typed.get("csrf") ?? "", session.csrfToken);

/** What was sent, as URLSearchParams, with the line ends the app sends. */
export async function readForm(request) {
  if (parseContentType(request.headers.get("Content-Type"))?.type !== FORM_TYPE) throw new HttpError(415, "send this as an ordinary form.");
  const bytes = await readLimitedBody(request, MAX_FORM_BYTES);
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new HttpError(400, "that form couldn't be read. go back and try again.");
  }
  const typed = new URLSearchParams();
  for (const [name, value] of new URLSearchParams(text)) typed.append(name, value.replace(/\r\n?/g, "\n"));
  if (typed.has("once") && !ONCE.test(typed.get("once"))) throw new HttpError(400, "that form couldn't be read. go back and try again.");
  return typed;
}
