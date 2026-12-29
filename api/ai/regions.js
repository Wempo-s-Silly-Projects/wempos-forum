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

// Where the forum's AI bots don't answer: New York.
//
// Its General Business Law article 48 ("unsafe AI companion features for
// minors", S9051B, in force 2027-01-01) covers AI with a chat interface that
// gives ongoing, adaptive answers, which our helper bots likely are. What it
// bans (a human-like persona, opinions, remembering personal details) is only
// allowed after real age checks, and an age somebody types in isn't one. We
// don't check ages, so the bots stay quiet there. Not legal advice.
//
// It goes by the request that asked: the member who tagged the bot is who it
// would be talking to.
import { visitorCountry } from "../core/signup-consent.js";

// Country -> ISO 3166-2 region codes without the country, as in request.cf.regionCode.
const QUIET_REGIONS = Object.freeze({ US: Object.freeze(["NY"]) });

export function botsStayQuietFor(request) {
  const region = request?.cf?.regionCode;
  return typeof region === "string" && (QUIET_REGIONS[visitorCountry(request)] ?? []).includes(region.trim().toUpperCase());
}
