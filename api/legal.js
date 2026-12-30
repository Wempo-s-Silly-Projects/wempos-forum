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

// The legal pages' text: GET /api/legal/{terms,privacy,copyright,take-it-down}
// answers { body, updated }, body in markdown. They're what the footer and the
// sign-up boxes link to unless the owner sets tos_url or privacy_policy_url.
import { fail, json } from "./core/http.js";
import { COPYRIGHT } from "./legal/copyright.js";
import { PRIVACY } from "./legal/privacy.js";
import { TAKE_IT_DOWN } from "./legal/take-it-down.js";
import { TERMS } from "./legal/terms.js";

const PREFIX = "/api/legal/";
/** The date on the pages. Change it with any of the texts. */
export const LEGAL_UPDATED = "2026-12-30";
export const LEGAL_PAGES = Object.freeze({ terms: TERMS, privacy: PRIVACY, copyright: COPYRIGHT, "take-it-down": TAKE_IT_DOWN });

export function handleLegalRoutes(request, env, url, path, method) {
  if (!path.startsWith(PREFIX)) return null;
  const name = path.slice(PREFIX.length);
  if (!Object.hasOwn(LEGAL_PAGES, name)) fail(404, "not_found");
  if (method !== "GET") return null;
  return json({ body: LEGAL_PAGES[name], updated: LEGAL_UPDATED });
}
