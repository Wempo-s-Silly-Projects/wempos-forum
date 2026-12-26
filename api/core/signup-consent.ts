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

// Sign-up consent, split by country (2026-12-17). Most visitors tick one
// combined "i agree to the terms and the privacy policy" box. Where the law
// wants each item agreed to on its own, sign-up shows separate boxes instead:
// - KR: PIPA art. 22 (each matter presented and consented to separately) and
//   art. 28-8 (separate consent for overseas transfer),
//   https://www.law.go.kr/LSW/eng/engLsInfoR.do?lsiSeq=248613 (read 2026-12-17)
// - CN: PIPL art. 39 (separate consent before data leaves the country),
//   http://en.npc.gov.cn.cdurl.cn/2021-12/29/c_694559_2.htm (read 2026-12-17)
// The country is guessed from Cloudflare's request.cf.country; the form lets
// the person correct it, and the country they submit decides which boxes
// apply. No marketing box: the forum sends no ads, and the optional recovery
// email (api/recovery-email.ts) has its own consent box and is never marketed.
import { forumDb, type ForumDb } from "./forum-db.ts";
import { HttpError } from "./http.ts";
import { nowSeconds } from "./crypto.ts";

export const ITEMIZED_CONSENT_COUNTRIES: readonly string[] = Object.freeze(["CN", "KR"]);
export const ITEMIZED_CONSENT_ITEMS: readonly string[] = Object.freeze(["terms", "privacy", "overseas"]);
// Bump when the wording or the items change, so stored records say which
// version of the boxes someone agreed to.
// 2026-12-20: the linked terms now set a flat 14+ minimum in KR/CN (age screen).
// 2026-12-20b: the linked privacy policy adds the optional recovery email and
// Resend as a second overseas recipient.
// 2026-12-20c: the linked terms and privacy policy add TAKE IT DOWN requests,
// legal holds and the parental-controls note.
// 2026-12-21: the linked privacy policy adds country, U.S. state and age
// group (member facts, 0131).
export const CONSENT_NOTICE_VERSION = "2026-12-21";
export const CONSENT_REQUIRED_MESSAGE = "you need to tick everything marked required to join.";

const COUNTRY_PATTERN = /^[A-Z]{2}$/;
// Cloudflare's placeholders: XX = unknown, T1 = Tor. Neither is a country.
const NOT_A_COUNTRY = new Set(["XX", "T1"]);

type ConsentMode = "itemized" | "combined";
// cf is Cloudflare's per-request metadata; only its country is read here.
type CountryRequest = { readonly cf?: unknown } | null | undefined;
export interface SignupConsent {
  readonly country: string;
  readonly detectedCountry: string;
  readonly mode: ConsentMode;
}

// Parsed JSON body fields: an object's own keys, or nothing.
function asRecord(value: unknown): Readonly<Record<string, unknown>> {
  return value !== null && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

// Everyday codes that aren't the ISO ones the country rules compare with.
const COUNTRY_ALIASES: ReadonlyMap<string, string> = new Map([["UK", "GB"], ["EL", "GR"]]);

export function normalizeCountry(value: unknown): string {
  if (typeof value !== "string") return "";
  const typed = value.trim().toUpperCase();
  const code = COUNTRY_ALIASES.get(typed) ?? typed;
  return COUNTRY_PATTERN.test(code) && !NOT_A_COUNTRY.has(code) ? code : "";
}

export function visitorCountry(request: CountryRequest): string {
  const cf = request?.cf as { readonly country?: unknown } | null | undefined;
  return normalizeCountry(cf?.country);
}

export function consentModeFor(country: string): ConsentMode {
  return ITEMIZED_CONSENT_COUNTRIES.includes(country) ? "itemized" : "combined";
}

// Checks the body's consent block and returns the record to store. Throws
// one 400 for anything missing, so the reply never says which box was empty.
export function readSignupConsent(body: unknown, request: CountryRequest): SignupConsent {
  const consent = asRecord(asRecord(body).consent);
  const detected = visitorCountry(request);
  const chosen = typeof consent.country === "string" && consent.country !== ""
    ? normalizeCountry(consent.country)
    : detected;
  const mode = consentModeFor(chosen);
  const ticked = (key: string): boolean => consent[key] === true;
  const agreed = mode === "itemized"
    ? ITEMIZED_CONSENT_ITEMS.every(ticked)
    : ticked("agree");
  if (!agreed) throw new HttpError(400, CONSENT_REQUIRED_MESSAGE);
  return { country: chosen, detectedCountry: detected, mode };
}

export async function storeSignupConsent(env: Pick<Env, "FORUM_DB">, userId: number | string, record: SignupConsent): Promise<void> {
  await forumDb(env).prepare(
    "INSERT INTO signup_consents (user_id, country, detected_country, mode, items, notice_version, created_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).bind(
    Number(userId), record.country, record.detectedCountry, record.mode,
    record.mode === "itemized" ? ITEMIZED_CONSENT_ITEMS.join(",") : "agree",
    CONSENT_NOTICE_VERSION, nowSeconds(),
  ).run();
}

export async function readSignupConsentRecord(db: ForumDb, userId: number | string) {
  const row = await db.prepare(
    "SELECT country, detected_country, mode, items, notice_version, created_at FROM signup_consents WHERE user_id = ?",
  ).bind(Number(userId)).first();
  if (!row) return null;
  return {
    country: row.country || null,
    detectedCountry: row.detected_country || null,
    mode: row.mode,
    items: String(row.items || "").split(",").filter(Boolean),
    noticeVersion: row.notice_version,
    agreedAt: new Date(Number(row.created_at) * 1000).toISOString(),
  };
}

// GET /api/auth/consent: what the sign-up form needs to pick its boxes.
export function consentRegionReply(request: CountryRequest) {
  return { country: visitorCountry(request), itemizedCountries: ITEMIZED_CONSENT_COUNTRIES };
}
