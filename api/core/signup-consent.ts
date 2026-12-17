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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck.json (docs/typescript.md)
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
// apply. No marketing box: the forum collects no email and sends no ads.
import { HttpError } from "./http.ts";
import { nowSeconds } from "./crypto.ts";

export const ITEMIZED_CONSENT_COUNTRIES = Object.freeze(["CN", "KR"]);
export const ITEMIZED_CONSENT_ITEMS = Object.freeze(["terms", "privacy", "overseas"]);
// Bump when the wording or the items change, so stored records say which
// version of the boxes someone agreed to.
export const CONSENT_NOTICE_VERSION = "2026-12-17";
export const CONSENT_REQUIRED_MESSAGE = "you need to tick everything marked required to join.";

const COUNTRY_PATTERN = /^[A-Z]{2}$/;
// Cloudflare's placeholders: XX = unknown, T1 = Tor. Neither is a country.
const NOT_A_COUNTRY = new Set(["XX", "T1"]);

export function normalizeCountry(value) {
  if (typeof value !== "string") return "";
  const code = value.trim().toUpperCase();
  return COUNTRY_PATTERN.test(code) && !NOT_A_COUNTRY.has(code) ? code : "";
}

export function visitorCountry(request) {
  return normalizeCountry(request?.cf?.country);
}

export function consentModeFor(country) {
  return ITEMIZED_CONSENT_COUNTRIES.includes(country) ? "itemized" : "combined";
}

// Checks the body's consent block and returns the record to store. Throws
// one 400 for anything missing, so the reply never says which box was empty.
export function readSignupConsent(body, request) {
  const consent = body && typeof body.consent === "object" && body.consent !== null ? body.consent : {};
  const detected = visitorCountry(request);
  const chosen = typeof consent.country === "string" && consent.country !== ""
    ? normalizeCountry(consent.country)
    : detected;
  const mode = consentModeFor(chosen);
  const ticked = (key) => consent[key] === true;
  const agreed = mode === "itemized"
    ? ITEMIZED_CONSENT_ITEMS.every(ticked)
    : ticked("agree");
  if (!agreed) throw new HttpError(400, CONSENT_REQUIRED_MESSAGE);
  return { country: chosen, detectedCountry: detected, mode };
}

export async function storeSignupConsent(env, userId, record) {
  await env.FORUM_DB.prepare(
    "INSERT INTO signup_consents (user_id, country, detected_country, mode, items, notice_version, created_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).bind(
    Number(userId), record.country, record.detectedCountry, record.mode,
    record.mode === "itemized" ? ITEMIZED_CONSENT_ITEMS.join(",") : "agree",
    CONSENT_NOTICE_VERSION, nowSeconds(),
  ).run();
}

export async function readSignupConsentRecord(db, userId) {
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
export function consentRegionReply(request) {
  return { country: visitorCountry(request), itemizedCountries: ITEMIZED_CONSENT_COUNTRIES };
}
