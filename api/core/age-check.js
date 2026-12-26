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

// The sign-up age screen (COPPA). The forum is for a general audience and
// runs no parental-consent process (outside the off-by-default kid accounts),
// so anyone below the minimum age can't make an account. The FTC COPPA Rule
// (16 CFR 312, amended at 90 FR 16918, in force 2025-06-23) wants a neutral
// screen: no default age, no nudge to lie, so the form asks for a birth month
// and year with every year listed and no hint about the cut-off.
// https://www.ecfr.gov/current/title-16/chapter-I/subchapter-C/part-312
// (read 2026-12-20). Korea (PIPA art. 22-2) and China (PIPL art. 31) want a
// guardian's consent under 14, which the forum doesn't collect, so the
// minimum there is 14.
//
// The answer is used once, for this request, and is NEVER stored, logged or
// echoed back. An accepted answer becomes an age GROUP (member-facts.js).
import { HttpError } from "./errors.js";

export const MINIMUM_AGE = 13;
export const MINIMUM_AGE_BY_COUNTRY = Object.freeze({ CN: 14, KR: 14 });
// The oldest year the form lists, counted back from this year.
export const OLDEST_LISTED_YEARS = 120;
export const AGE_REQUIRED_MESSAGE = "tell us the month and year you were born to join.";
export const AGE_BLOCKED_MESSAGE = "sorry, you can't make an account on wempo's forum.";

export const asRecord = (value) => (value !== null && typeof value === "object" ? value : {});

// The strictest minimum among the countries involved (picked and detected),
// so picking "somewhere else" can't lower it.
export function minimumAgeFor(countries) {
  let minimum = MINIMUM_AGE;
  for (const country of countries) minimum = Math.max(minimum, MINIMUM_AGE_BY_COUNTRY[country] ?? MINIMUM_AGE);
  return minimum;
}

/** body.age = { birthYear, birthMonth } (month 1-12). Anything else, or a future date, is a 400. */
export function readBirthMonthYear(body, now) {
  const age = asRecord(asRecord(body).age);
  const year = Number(age.birthYear);
  const month = Number(age.birthMonth);
  const thisYear = now.getUTCFullYear();
  const thisMonth = now.getUTCMonth() + 1;
  const valid = Number.isInteger(year) && Number.isInteger(month) && month >= 1 && month <= 12 &&
    year >= thisYear - OLDEST_LISTED_YEARS && year <= thisYear && !(year === thisYear && month > thisMonth);
  if (!valid) throw new HttpError(400, AGE_REQUIRED_MESSAGE);
  return { year, month };
}

// Whole years. With only a month to go on, someone born this month counts as
// not having had their birthday yet, so nobody gets in early.
export function completedYears({ year, month }, now) {
  return now.getUTCFullYear() - year - (month >= now.getUTCMonth() + 1 ? 1 : 0);
}

// The same 403 for every refused age, so the reply never says where the line is.
export function assertOldEnough(body, countries, now = new Date()) {
  if (completedYears(readBirthMonthYear(body, now), now) < minimumAgeFor(countries)) {
    throw new HttpError(403, AGE_BLOCKED_MESSAGE);
  }
}

// Kids with a parent's consent (owner switch kid_accounts_enabled, off by
// default): only U.S. kids aged 9-12. The caller checks the switch.
export const KID_MINIMUM_AGE = 9;
export const KID_COUNTRY = "US";
export const KID_CONSENT_MESSAGE = "you'll need a grown-up's ok to join. ask your parent or guardian to help you with the next step.";

export function kidConsentEligible(body, countries, now = new Date()) {
  const list = [...countries].filter((country) => country !== "");
  if (!list.length || list.some((country) => country !== KID_COUNTRY)) return false;
  const years = completedYears(readBirthMonthYear(body, now), now);
  return years >= KID_MINIMUM_AGE && years < MINIMUM_AGE;
}
