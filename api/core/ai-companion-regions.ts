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

// AI bot replies off for visitors in New York (2026-12-21).
//
// New York's General Business Law article 48 ("unsafe AI companion features
// for minors", S9051B, in force 2027-01-01) covers any generative AI with a
// chat interface that gives ongoing, adaptive replies. Our helper bots
// (WemposClaude and WempoGPT mention replies) likely count. The law bans
// "unsafe features" (a human-like persona, opinions, flattery, emotional
// prompts, remembering personal details) for New York users unless the operator
// has done real age assurance first, and a self-declared age isn't enough. We
// don't verify ages, so for requests whose Cloudflare location is New York
// the bots simply don't answer. Everyone else sees no change. This is the same
// idea as the Australian feedback-count rule in feedback-counts.ts.
// Not legal advice.
//
// The check reads the request that triggered the reply (the member who
// tagged the bot), because that's the person the bot would be talking to.

import { visitorCountry } from "./signup-consent.ts";

type CountryRequest = Parameters<typeof visitorCountry>[0];

// Cloudflare's request.cf.regionCode is the ISO 3166-2 subdivision code
// without the country prefix ("NY" for New York in the US).
export const AI_REPLIES_OFF_REGIONS: Readonly<Record<string, readonly string[]>> = Object.freeze({
  US: Object.freeze(["NY"]),
});

export const AI_REGION_OFF_STATUS = "region-off";

function visitorRegion(request: CountryRequest): string {
  const cf = request?.cf as { readonly regionCode?: unknown } | null | undefined;
  return typeof cf?.regionCode === "string" ? cf.regionCode.trim().toUpperCase() : "";
}

export function aiRepliesOffFor(request: CountryRequest): boolean {
  const regions = Object.hasOwn(AI_REPLIES_OFF_REGIONS, visitorCountry(request))
    ? AI_REPLIES_OFF_REGIONS[visitorCountry(request)]
    : undefined;
  return regions?.includes(visitorRegion(request)) ?? false;
}

