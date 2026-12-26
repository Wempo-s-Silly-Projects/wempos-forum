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

// Member facts (migration 0131): every member tells us their country, their
// U.S. state if they're in the U.S., and their age group. These exist ONLY
// so the forum can switch things on or off where a law asks. They're never
// shown publicly, never sent to any AI, and go with the account on delete.
//
// COPPA: only an age GROUP is kept ('13-15', '16-17', '18+'). The birth month
// and year are used once to work it out and are never stored, logged or
// echoed. A member whose answer is below the minimum isn't deleted by code:
// posting locks ('under') and a person on staff checks (docs/coppa.md).
//
// Answers only fill blanks: nobody can re-answer their age to get out of a
// lock. The owner can clear a lock after checking.
import { asRecord, completedYears, minimumAgeFor, readBirthMonthYear } from "./age-check.js";
import { db, nowSeconds } from "./db.js";
import { HttpError } from "./errors.js";
import { normalizeCountry, visitorCountry } from "./signup-consent.js";

// 50 states + DC. Territories have their own country codes.
export const US_STATES = Object.freeze([
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL", "GA", "HI", "ID", "IL", "IN", "IA", "KS",
  "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ", "NM", "NY", "NC",
  "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA", "WV", "WI", "WY",
]);

export const COUNTRY_REQUIRED_MESSAGE = "pick the country you live in.";
export const STATE_REQUIRED_MESSAGE = "pick the U.S. state you live in.";
export const FACTS_REQUIRED_MESSAGE = "finish the quick check at the top of the page before you post.";
export const AGE_HOLD_MESSAGE = "an admin needs to check your account before you can post. you can still read.";
// The staff queue line. Neutral on purpose: it doesn't repeat the answer.
export const AGE_HOLD_REPORT_REASON = "age check: this member's answer was below the minimum age, so posting is locked. please check before clearing or erasing.";

// "9-12" is reserved for kid accounts: bracketForYears never returns it.
const AGE_BRACKETS = Object.freeze(["under", "9-12", "13-15", "16-17", "18+"]);

export function normalizeRegion(country, value) {
  if (country !== "US" || typeof value !== "string") return "";
  const code = value.trim().toUpperCase();
  return US_STATES.includes(code) ? code : "";
}

export function bracketForYears(years, minimumAge) {
  if (years < minimumAge) return "under";
  if (years < 16) return "13-15";
  if (years < 18) return "16-17";
  return "18+";
}

/** The age group for body.age, using the strictest minimum among the countries. */
export function ageBracketFromBody(body, countries, now = new Date()) {
  return bracketForYears(completedYears(readBirthMonthYear(body, now), now), minimumAgeFor(countries));
}

export function missingFacts(facts) {
  const missing = [];
  if (!facts.country) missing.push("country");
  if (facts.country === "US" && !facts.region) missing.push("region");
  if (!facts.ageBracket) missing.push("age");
  return missing;
}

// Stored facts, with sign-up's consent country standing in for a blank one.
export async function readMemberFacts(database, userId) {
  const row = await database.prepare(
    "SELECT (SELECT f.country FROM member_facts f WHERE f.user_id = u.id) AS country, " +
      "(SELECT f.region FROM member_facts f WHERE f.user_id = u.id) AS region, " +
      "(SELECT f.age_bracket FROM member_facts f WHERE f.user_id = u.id) AS age_bracket, " +
      "(SELECT c.country FROM signup_consents c WHERE c.user_id = u.id) AS consent_country " +
      "FROM users u WHERE u.id = ? LIMIT 1",
  ).bind(Number(userId)).first();
  const country = normalizeCountry(row?.country) || normalizeCountry(row?.consent_country);
  const bracket = String(row?.age_bracket ?? "");
  return { country, region: normalizeRegion(country, row?.region), ageBracket: AGE_BRACKETS.includes(bracket) ? bracket : "" };
}

export async function readFactsStatus(database, userId) {
  const facts = await readMemberFacts(database, userId);
  return { ...facts, missing: missingFacts(facts), held: facts.ageBracket === "under" };
}

/** Is this member's posting locked by an under-age answer? One indexed lookup. */
export async function isAgeHeld(database, userId) {
  return Boolean(await database.prepare("SELECT 1 AS held FROM member_facts WHERE user_id = ? AND age_bracket = 'under' LIMIT 1")
    .bind(Number(userId)).first());
}

// The publishing gate's part: a held account stays locked; anything missing
// asks for the quick check first.
export async function assertFactsReady(env, userId) {
  const status = await readFactsStatus(db(env), userId);
  if (status.held) throw new HttpError(403, AGE_HOLD_MESSAGE);
  if (status.missing.length) {
    throw new HttpError(403, FACTS_REQUIRED_MESSAGE, {
      payload: { error: FACTS_REQUIRED_MESSAGE, code: "facts_required", missing: status.missing },
    });
  }
}

// Sign-up: the consent country (required), the state from body.region, the
// age group from the answer the age screen already checked.
export function readSignupFacts(body, country, detectedCountry, now = new Date()) {
  if (!country) throw new HttpError(400, COUNTRY_REQUIRED_MESSAGE);
  const region = normalizeRegion(country, asRecord(body).region);
  if (country === "US" && !region) throw new HttpError(400, STATE_REQUIRED_MESSAGE);
  return { country, region, ageBracket: ageBracketFromBody(body, [country, detectedCountry], now) };
}

const UPSERT_SQL =
  "INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, ?, ?, ?, ?) " +
  "ON CONFLICT(user_id) DO UPDATE SET country = excluded.country, region = excluded.region, " +
  "age_bracket = excluded.age_bracket, updated_at = excluded.updated_at";

export async function storeMemberFacts(env, userId, facts) {
  await db(env).prepare(UPSERT_SQL).bind(Number(userId), facts.country, facts.region, facts.ageBracket, nowSeconds()).run();
}

/** Stores an answer, unless the age group isn't what it was any more: of two answers at once, the first one counts. */
export const fillFactsStatement = (database, userId, facts, ageBracketBefore) =>
  database.prepare(`${UPSERT_SQL} WHERE member_facts.age_bracket = ?`)
    .bind(Number(userId), facts.country, facts.region, facts.ageBracket, nowSeconds(), ageBracketBefore);

// The quick check for existing members: fills only what's missing.
export function mergeFactsAnswer(current, body, request, now = new Date()) {
  const answer = asRecord(body);
  const country = current.country || normalizeCountry(answer.country);
  if (!country) throw new HttpError(400, COUNTRY_REQUIRED_MESSAGE);
  const region = current.region || normalizeRegion(country, answer.region);
  if (country === "US" && !region) throw new HttpError(400, STATE_REQUIRED_MESSAGE);
  const ageBracket = current.ageBracket || ageBracketFromBody(body, [country, visitorCountry(request)], now);
  return { country, region, ageBracket };
}

/** What a member's own data export holds. */
export async function readMemberFactsForExport(database, userId) {
  const row = await database.prepare("SELECT country, region, age_bracket, updated_at FROM member_facts WHERE user_id = ? LIMIT 1")
    .bind(Number(userId)).first();
  if (!row) return null;
  return {
    country: row.country || null,
    region: row.region || null,
    ageGroup: row.age_bracket || null,
    updatedAt: new Date(Number(row.updated_at) * 1000).toISOString(),
  };
}
