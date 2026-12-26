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

// Laws that set a minimum age for USING social networks, whatever the legal
// basis for the data (unlike eu-consent-ages.ts). Read by sign-up only, and
// only while the owner switch national_minimum_age_enforced is on (OFF by
// default; docs/site-settings.md). Members who already joined aren't checked.
//
// Whether these laws cover a forum this small, run from outside the EU, isn't
// known. That's for Wempo to decide, which is why it's a switch. Not legal
// advice.
import { AGE_BLOCKED_MESSAGE, readBirthMonthYear, type BirthMonthYear } from "./age-check.ts";
import { HttpError } from "./http.ts";

export interface NationalMinimumAge {
  readonly age: number;
  // The first day the law applies, UTC.
  readonly from: string;
  readonly law: string;
  readonly source: string;
  readonly note: string;
}

// Greece counts everyone born in a year as having their birthday on 1 January,
// so only the birth year matters: in 2027, people born in 2013 or later are
// barred. Every row here uses that rule; a law that counts differently needs
// its own field first.
export const NATIONAL_MINIMUM_AGES: Readonly<Record<string, NationalMinimumAge>> = Object.freeze({
  GR: Object.freeze({
    age: 15, from: "2027-01-01", law: "Law 5350/2026",
    source: "https://www.odigostoupoliti.eu/nomos-5350-2026-apagorefsi-chrisis-ton-koinonikon-diktyon-apo-anilikous/",
    note: "Read 2026-12-26 in a reproduction, not the official gazette. No parental-consent route. Whether it binds this forum is unknown.",
  }),
});

export function barredByNationalLaw(birth: BirthMonthYear, countries: Iterable<string>, now: Date): boolean {
  return [...countries].some((country) => {
    const rule = NATIONAL_MINIMUM_AGES[country];
    return rule !== undefined && now.getTime() >= Date.parse(rule.from) && now.getUTCFullYear() - birth.year < rule.age;
  });
}

// The same neutral 403 as the forum's own age screen, so the reply never says
// which rule it was or where the line is. Nothing is stored.
export function assertNationalMinimumAge(body: unknown, countries: Iterable<string>, now: Date = new Date()): void {
  if (barredByNationalLaw(readBirthMonthYear(body, now), countries, now)) throw new HttpError(403, AGE_BLOCKED_MESSAGE);
}
