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

// Member facts (2026-12-21, migration 0131): every member tells us their
// country, their U.S. state if they're in the U.S., and their age group.
// These exist ONLY so the forum can switch things on or off where a law asks
// (New York, Georgia, Australia and so on). They're never shown publicly,
// never sent to ChatGPT or any AI, and go with the account on delete/erase.
//
// COPPA: only an age GROUP is kept ('13-15', '16-17', '18+'). The birth
// month and year a member picks are used once, on this request, to work the
// group out (same neutral question and cut-offs as the sign-up screen in
// age-check.ts) and are never stored, logged or echoed back.
// An existing member whose answer is below the minimum age isn't deleted by
// code: posting locks ('under') and a profile report goes to the staff queue,
// so a person checks and, if it's true, uses the owner erase
// (docs/coppa.md, /mnt/project-files/coppa/README.md runbook).
//
// Answers only fill blanks: a member can't re-answer their age (or anything
// else) to get out of a lock. The owner can clear a lock after checking.
import { completedYears, minimumAgeFor, readBirthMonthYear } from "./age-check.ts";
import { forumDb, type ForumDb } from "./forum-db.ts";
import { HttpError } from "./http.ts";
import { nowSeconds } from "./crypto.ts";
import { normalizeCountry, visitorCountry } from "./signup-consent.ts";

// "9-12" is reserved for the kids-with-parent-consent plan (owner switch,
// off): bracketForYears never returns it, so sign-up can't pick it.
export type AgeBracket = "under" | "9-12" | "13-15" | "16-17" | "18+";
export type MissingFact = "country" | "region" | "age";

// 50 states + DC (USPS codes). Territories have their own ISO country codes
// (PR, GU, VI, AS, MP, UM), so they're picked as countries instead.
export const US_STATES: readonly string[] = Object.freeze([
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

type CountryRequest = { readonly cf?: unknown } | null | undefined;

export interface MemberFacts {
  readonly country: string;
  readonly region: string;
  readonly ageBracket: AgeBracket | "";
}

export interface FactsStatus extends MemberFacts {
  readonly missing: readonly MissingFact[];
  readonly held: boolean;
}

function asRecord(value: unknown): Readonly<Record<string, unknown>> {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

export function normalizeRegion(country: string, value: unknown): string {
  if (country !== "US" || typeof value !== "string") return "";
  const code = value.trim().toUpperCase();
  return US_STATES.includes(code) ? code : "";
}

export function bracketForYears(years: number, minimumAge: number): AgeBracket {
  if (years < minimumAge) return "under";
  if (years < 16) return "13-15";
  if (years < 18) return "16-17";
  return "18+";
}

// The age group for body.age = { birthYear, birthMonth }, using the strictest
// minimum among the countries given. 400 when the answer is missing/invalid.
export function ageBracketFromBody(body: unknown, countries: Iterable<string>, now: Date = new Date()): AgeBracket {
  return bracketForYears(completedYears(readBirthMonthYear(body, now), now), minimumAgeFor(countries));
}

export function missingFacts(facts: MemberFacts): MissingFact[] {
  const missing: MissingFact[] = [];
  if (!facts.country) missing.push("country");
  if (facts.country === "US" && !facts.region) missing.push("region");
  if (!facts.ageBracket) missing.push("age");
  return missing;
}

const AGE_BRACKETS: readonly string[] = ["under", "9-12", "13-15", "16-17", "18+"];

// Stored facts, with sign-up's consent country standing in for a blank one.
export async function readMemberFacts(db: ForumDb, userId: number | string): Promise<MemberFacts> {
  const row = await db.prepare(
    "SELECT (SELECT f.country FROM member_facts f WHERE f.user_id = u.id) AS country, " +
      "(SELECT f.region FROM member_facts f WHERE f.user_id = u.id) AS region, " +
      "(SELECT f.age_bracket FROM member_facts f WHERE f.user_id = u.id) AS age_bracket, " +
      "(SELECT c.country FROM signup_consents c WHERE c.user_id = u.id) AS consent_country " +
      "FROM users u WHERE u.id = ? LIMIT 1",
  ).bind(Number(userId)).first();
  const country = normalizeCountry(row?.country) || normalizeCountry(row?.consent_country);
  const bracket = String(row?.age_bracket ?? "");
  return {
    country,
    region: normalizeRegion(country, row?.region),
    ageBracket: AGE_BRACKETS.includes(bracket) ? (bracket as AgeBracket) : "",
  };
}

export async function readFactsStatus(db: ForumDb, userId: number | string): Promise<FactsStatus> {
  const facts = await readMemberFacts(db, userId);
  return { ...facts, missing: missingFacts(facts), held: facts.ageBracket === "under" };
}

// Owner view of a profile: is this member's posting locked by an under-age
// answer? One indexed lookup, so the profile route can ask it cheaply.
export async function isAgeHeld(db: ForumDb, userId: number | string): Promise<boolean> {
  const row = await db.prepare(
    "SELECT 1 AS held FROM member_facts WHERE user_id = ? AND age_bracket = 'under' LIMIT 1",
  ).bind(Number(userId)).first();
  return Boolean(row);
}

// The publishing gate's part (assertCanPublish): a held account stays locked;
// anything missing asks for the quick check first.
export async function assertFactsReady(env: Pick<Env, "FORUM_DB">, userId: number | string): Promise<void> {
  const status = await readFactsStatus(forumDb(env), userId);
  if (status.held) throw new HttpError(403, AGE_HOLD_MESSAGE);
  if (status.missing.length) throw new HttpError(403, FACTS_REQUIRED_MESSAGE, {}, { error: FACTS_REQUIRED_MESSAGE, code: "facts_required", missing: status.missing });
}

// Sign-up: country is the consent country (required), the state comes from
// body.region, and the age group from the same birth answer the age screen
// checked (assertOldEnough ran first, so it's never 'under' here).
export function readSignupFacts(body: unknown, country: string, detectedCountry: string, now: Date = new Date()): MemberFacts {
  if (!country) throw new HttpError(400, COUNTRY_REQUIRED_MESSAGE);
  const region = normalizeRegion(country, asRecord(body).region);
  if (country === "US" && !region) throw new HttpError(400, STATE_REQUIRED_MESSAGE);
  return { country, region, ageBracket: ageBracketFromBody(body, [country, detectedCountry], now) };
}

export async function storeMemberFacts(env: Pick<Env, "FORUM_DB">, userId: number | string, facts: MemberFacts): Promise<void> {
  await forumDb(env).prepare(
    "INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, ?, ?, ?, ?) " +
      "ON CONFLICT(user_id) DO UPDATE SET country = excluded.country, region = excluded.region, " +
      "age_bracket = excluded.age_bracket, updated_at = excluded.updated_at",
  ).bind(Number(userId), facts.country, facts.region, facts.ageBracket, nowSeconds()).run();
}

// The quick check for existing members: fills only what's missing. Fields
// already answered are kept even if the body sends something else.
export function mergeFactsAnswer(current: MemberFacts, body: unknown, request: CountryRequest, now: Date = new Date()): MemberFacts {
  const answer = asRecord(body);
  const country = current.country || normalizeCountry(answer.country);
  if (!country) throw new HttpError(400, COUNTRY_REQUIRED_MESSAGE);
  const region = current.region || normalizeRegion(country, answer.region);
  if (country === "US" && !region) throw new HttpError(400, STATE_REQUIRED_MESSAGE);
  const ageBracket = current.ageBracket || ageBracketFromBody(body, [country, visitorCountry(request)], now);
  return { country, region, ageBracket };
}

// What a member's data export holds (never anyone else's).
export async function readMemberFactsForExport(db: ForumDb, userId: number | string) {
  const row = await db.prepare(
    "SELECT country, region, age_bracket, updated_at FROM member_facts WHERE user_id = ? LIMIT 1",
  ).bind(Number(userId)).first();
  if (!row) return null;
  return {
    country: row.country || null,
    region: row.region || null,
    ageGroup: row.age_bracket || null,
    updatedAt: new Date(Number(row.updated_at) * 1000).toISOString(),
  };
}
