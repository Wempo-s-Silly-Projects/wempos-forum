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

// Sign-up consent split by visitor country (migration 0107,
// api/core/signup-consent.ts, public/js/signup-consent.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import worker from "../worker.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { forgeSession, makeRequest, seedUser, type RequestOptions } from "./helpers/seed.ts";
import {
  CONSENT_NOTICE_VERSION, consentModeFor, normalizeCountry, readSignupConsent, visitorCountry,
} from "../api/core/signup-consent.ts";
import { consentModeFor as clientModeFor } from "#client/signup-consent.js";

let counter = 0;
function fetchWithCountry(env: TestEnv, path: string, options: RequestOptions, country?: string) {
  const request = makeRequest(path, options);
  if (country !== undefined) Object.defineProperty(request, "cf", { value: { country } });
  return worker.fetch(request, env, { waitUntil() {} } as unknown as ExecutionContext);
}
function register(env: TestEnv, consent?: unknown, country?: string) {
  counter += 1;
  // region: a U.S. state for the member facts check (0131); ignored elsewhere.
  const body: { username: string; password: string; consent?: unknown; age: unknown; region: string } = { username: `consent${counter}`, password: "correct-horse-battery", age: { birthYear: 1990, birthMonth: 1 }, region: "FL" };
  if (consent !== undefined) body.consent = consent;
  return fetchWithCountry(env, "/api/auth/register", {
    method: "POST", session: forgeSession(env.__sqlite, null),
    headers: { "CF-Connecting-IP": `198.51.100.${counter}` }, body,
  }, country);
}
const consentRow = (env: TestEnv) => env.__sqlite.prepare(
  "SELECT c.* FROM signup_consents c JOIN users u ON u.id = c.user_id WHERE u.username = ?",
).get(`consent${counter}`) ?? assert.fail("no consent row");
const ALL = { terms: true, privacy: true, overseas: true };

test("country helpers: cf.country normalized, XX and T1 aren't countries, KR and CN are itemized", () => {
  assert.equal(normalizeCountry(" kr "), "KR");
  assert.equal(normalizeCountry("XX"), "");
  assert.equal(normalizeCountry("T1"), "");
  assert.equal(normalizeCountry("KOR"), "");
  assert.equal(visitorCountry({ cf: { country: "CN" } }), "CN");
  assert.equal(visitorCountry({}), "");
  assert.equal(consentModeFor("KR"), "itemized");
  assert.equal(consentModeFor("CN"), "itemized");
  assert.equal(consentModeFor("US"), "combined");
  assert.equal(consentModeFor(""), "combined");
  assert.equal(clientModeFor("KR"), "itemized");
  assert.equal(clientModeFor("DE"), "combined");
});

test("readSignupConsent: the submitted country wins over the guess, and the guess is kept", () => {
  assert.deepEqual(readSignupConsent({ consent: { country: "US", agree: true } }, { cf: { country: "KR" } }),
    { country: "US", detectedCountry: "KR", mode: "combined" });
  assert.deepEqual(readSignupConsent({ consent: { country: "KR", ...ALL } }, { cf: { country: "US" } }),
    { country: "KR", detectedCountry: "US", mode: "itemized" });
  // No country sent: the guess decides.
  assert.throws(() => readSignupConsent({ consent: { agree: true } }, { cf: { country: "KR" } }), /tick everything/);
  // Truthy-but-not-true values don't count as a tick.
  assert.throws(() => readSignupConsent({ consent: { agree: "yes" } }, {}), /tick everything/);
});

test("GET /api/auth/consent answers the guessed country and the itemized list, never cached", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  const res = await fetchWithCountry(env, "/api/auth/consent", {}, "KR");
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Cache-Control") || "", /no-store/);
  assert.deepEqual(await res.json(), { country: "KR", itemizedCountries: ["CN", "KR"] });
  const unknown = await (await fetchWithCountry(env, "/api/auth/consent", {}, "XX")).json<{ country?: string }>();
  assert.equal(unknown.country, "");
});

test("combined countries: one box is enough, and no box means no account", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  await seedUser(env.__sqlite, { username: "forumowner", role: "admin" });
  const missing = await register(env, undefined, "US");
  assert.equal(missing.status, 400);
  assert.equal((await missing.json<{ code?: string }>()).code, "consent_required");
  assert.equal((await register(env, { agree: false }, "US")).status, 400);
  const ok = await register(env, { country: "US", agree: true }, "US");
  assert.equal(ok.status, 201);
  const row = consentRow(env);
  assert.equal(row.mode, "combined");
  assert.equal(row.country, "US");
  assert.equal(row.detected_country, "US");
  assert.equal(row.items, "agree");
  assert.equal(row.notice_version, CONSENT_NOTICE_VERSION);
});

test("KR and CN: every item has to be ticked separately; one combined box isn't enough", async () => {
  for (const country of ["KR", "CN"]) {
    const env = makeEnv({ CAPTCHA: "off" });
    await seedUser(env.__sqlite, { username: "forumowner", role: "admin" });
    assert.equal((await register(env, { country, agree: true }, country)).status, 400, country);
    assert.equal((await register(env, { country, terms: true, privacy: true }, country)).status, 400, country);
    assert.equal(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM signup_consents").get()?.n, 0);
    assert.equal((await register(env, { country, ...ALL }, country)).status, 201, country);
    const row = consentRow(env);
    assert.equal(row.mode, "itemized");
    assert.equal(row.items, "terms,privacy,overseas");
  }
});

test("the person can correct the guess either way, and the record keeps both", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  await seedUser(env.__sqlite, { username: "forumowner", role: "admin" });
  assert.equal((await register(env, { country: "JP", agree: true }, "KR")).status, 201);
  assert.deepEqual([consentRow(env).country, consentRow(env).detected_country, consentRow(env).mode], ["JP", "KR", "combined"]);
  assert.equal((await register(env, { country: "KR", agree: true }, "US")).status, 400);
  assert.equal((await register(env, { country: "KR", ...ALL }, "US")).status, 201);
  assert.deepEqual([consentRow(env).country, consentRow(env).detected_country], ["KR", "US"]);
});

test("Download my data carries the sign-up consent record", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  await seedUser(env.__sqlite, { username: "forumowner", role: "admin" });
  assert.equal((await register(env, { country: "KR", ...ALL }, "KR")).status, 201);
  const userId = env.__sqlite.prepare("SELECT id FROM users WHERE username = ?").get(`consent${counter}`)?.id;
  const res = await fetchWithCountry(env, "/api/me/export", { session: forgeSession(env.__sqlite, Number(userId)) });
  assert.equal(res.status, 200);
  const data = await res.json<{ signupConsent: { country: string; mode: string; items: string[]; noticeVersion: unknown; agreedAt: string } }>();
  assert.equal(data.signupConsent.country, "KR");
  assert.equal(data.signupConsent.mode, "itemized");
  assert.deepEqual(data.signupConsent.items, ["terms", "privacy", "overseas"]);
  assert.equal(data.signupConsent.noticeVersion, CONSENT_NOTICE_VERSION);
  assert.match(data.signupConsent.agreedAt, /^\d{4}-\d\d-\d\dT/);
});

test("every locale has the consent strings, and the required label keeps its {item} slot", () => {
  const dir = new URL("../public/locales/", import.meta.url);
  const keys = ["consent.title", "consent.country", "consent.countryHelp", "consent.countryUnknown",
    "consent.agreeCombined", "consent.agreeAll", "consent.required", "consent.terms", "consent.privacy",
    "consent.overseas", "consent.readTerms", "consent.readPolicy", "errors.consentRequired"];
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".json"))) {
    const table = JSON.parse(readFileSync(new URL(file, dir), "utf8"));
    for (const key of keys) assert.ok(typeof table[key] === "string" && table[key].trim(), `${file} ${key}`);
    assert.match(table["consent.required"], /\{item\}/, file);
  }
});
