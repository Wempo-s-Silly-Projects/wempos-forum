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

// Sign-up age screen (2026-12-20, COPPA). The forum is for a general
// audience and doesn't run a parental-consent process, so anyone below the
// minimum age can't make an account. The FTC COPPA Rule (16 CFR 312, as
// amended at 90 FR 16918, in force 2025-06-23) asks that an age screen be
// neutral: it must not default to an age or nudge people to lie, so the form
// asks for a birth month and year with every year listed and no hint about
// the cutoff. https://www.ecfr.gov/current/title-16/chapter-I/subchapter-C/part-312
// (read 2026-12-20).
// Korea (PIPA art. 22-2) and China (PIPL art. 31) want a guardian's consent
// under 14, which the forum doesn't collect either, so the minimum there is 14.
//
// The answer is used once, for this request, and is NEVER stored, logged or
// echoed back. Nothing about an account that was refused is written anywhere.
// Since 2026-12-21 (0131) an accepted answer is also turned into an age GROUP
// (13-15, 16-17, 18+) that is kept; see member-facts.ts. Never the date.
import { HttpError } from "./http.ts";

export const MINIMUM_AGE = 13;
export const MINIMUM_AGE_BY_COUNTRY: Readonly<Record<string, number>> = Object.freeze({ CN: 14, KR: 14 });
// The oldest year the form lists, counted back from this year.
export const OLDEST_LISTED_YEARS = 120;
export const AGE_REQUIRED_MESSAGE = "tell us the month and year you were born to join.";
export const AGE_BLOCKED_MESSAGE = "sorry, you can't make an account on wempo's forum.";

export interface BirthMonthYear {
  readonly year: number;
  readonly month: number;
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

// The strictest minimum among the countries involved (the one picked on the
// form and the one the connection comes from), so picking "somewhere else"
// can't lower it.
export function minimumAgeFor(countries: Iterable<string>): number {
  let minimum = MINIMUM_AGE;
  for (const country of countries) {
    minimum = Math.max(minimum, MINIMUM_AGE_BY_COUNTRY[country] ?? MINIMUM_AGE);
  }
  return minimum;
}

// body.age = { birthYear, birthMonth } (month 1-12). Anything else, or a date
// in the future or before the listed range, is a 400.
export function readBirthMonthYear(body: unknown, now: Date): BirthMonthYear {
  const age = asRecord(asRecord(body).age);
  const year = Number(age.birthYear);
  const month = Number(age.birthMonth);
  const thisYear = now.getUTCFullYear();
  const thisMonth = now.getUTCMonth() + 1;
  const valid = Number.isInteger(year) && Number.isInteger(month) &&
    month >= 1 && month <= 12 &&
    year >= thisYear - OLDEST_LISTED_YEARS && year <= thisYear &&
    !(year === thisYear && month > thisMonth);
  if (!valid) throw new HttpError(400, AGE_REQUIRED_MESSAGE);
  return { year, month };
}

// Whole years, counted carefully: with only a month to go on, someone born in
// the current month is treated as not having had their birthday yet, so the
// check never lets anyone in early (at worst it makes someone wait a month).
export function completedYears({ year, month }: BirthMonthYear, now: Date): number {
  const thisMonth = now.getUTCMonth() + 1;
  return now.getUTCFullYear() - year - (month >= thisMonth ? 1 : 0);
}

// Throws before anything is counted or stored. The 403 is the same for every
// refused age, so the reply never says where the line is.
export function assertOldEnough(body: unknown, countries: Iterable<string>, now: Date = new Date()): void {
  const birth = readBirthMonthYear(body, now);
  if (completedYears(birth, now) < minimumAgeFor(countries)) {
    throw new HttpError(403, AGE_BLOCKED_MESSAGE);
  }
}

// Kids with a parent's consent (2026-12-21, owner switch kid_accounts_enabled,
// OFF by default; docs/kid-accounts.md). Only U.S. kids aged 9-12 qualify:
// every other place has its own rules a parent's consent doesn't settle. The
// caller checks the switch; this only answers "is this answer in range".
// Same rule as above: the answer is never stored, logged or echoed.
export const KID_MINIMUM_AGE = 9;
export const KID_COUNTRY = "US";
export const KID_CONSENT_MESSAGE = "you'll need a grown-up's ok to join. ask your parent or guardian to help you with the next step.";

export function kidConsentEligible(body: unknown, countries: Iterable<string>, now: Date = new Date()): boolean {
  const list = [...countries].filter((country) => country !== "");
  if (!list.length || list.some((country) => country !== KID_COUNTRY)) return false;
  const years = completedYears(readBirthMonthYear(body, now), now);
  return years >= KID_MINIMUM_AGE && years < MINIMUM_AGE;
}
