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

// Two different age rules, two owner switches, both OFF by default.
// eu_consent_age_enforced (GDPR article 8, api/core/eu-consent-ages.ts) only
// gates what rests on consent: adding a recovery email. It never touches a
// sign-up or an account. national_minimum_age_enforced (a law's minimum age to
// use a service, api/core/national-minimum-ages.ts) gates new sign-ups only.
import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import worker from "../worker.ts";
import { AGE_BLOCKED_MESSAGE } from "../api/core/age-check.ts";
import { ERROR_CODES } from "../api/core/error-codes.ts";
import { canConsentAlone, EU_CONSENT_AGES } from "../api/core/eu-consent-ages.ts";
import { barredByNationalLaw, NATIONAL_MINIMUM_AGES } from "../api/core/national-minimum-ages.ts";
import { forgetConfigCache } from "../api/core/config-cache.ts";
import { getSetting, SETTINGS } from "../api/core/site-settings.ts";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, makeRequest, seedFacts, seedUser, type ForgedSession, type RequestOptions } from "./helpers/seed.ts";

const EU_27 = ["AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU", "MT", "NL",
  "PL", "PT", "RO", "SK", "SI", "ES", "SE"];
const PASSWORD = "correct-horse-battery";
const turnOn = (env: TestEnv, key: string) => {
  env.__sqlite.prepare("INSERT INTO site_settings (key, value, updated_at) VALUES (?, 'true', 0)").run("setting." + key);
  forgetConfigCache(); // the desk's write does this
};

function fetchFrom(env: TestEnv, path: string, country: string | undefined, options: RequestOptions) {
  const request = makeRequest(path, options);
  if (country !== undefined) Object.defineProperty(request, "cf", { value: { country } });
  return worker.fetch(request, env, { waitUntil() {} } as unknown as ExecutionContext);
}

let counter = 0;
function register(env: TestEnv, birthYear: number, picked: string, detected?: string) {
  counter += 1;
  return fetchFrom(env, "/api/auth/register", detected, {
    method: "POST", session: forgeSession(env.__sqlite, null), headers: { "CF-Connecting-IP": `198.51.100.${counter}` },
    body: { username: `euage${counter}`, password: PASSWORD, age: { birthYear, birthMonth: 1 }, consent: { country: picked, agree: true } },
  });
}

// --- the consent table -----------------------------------------------------------

test("the consent table covers all 27 EU states, Iceland, Liechtenstein, Norway, the UK and Switzerland, each with a law and a source", () => {
  assert.deepEqual(Object.keys(EU_CONSENT_AGES).sort(), [...EU_27, "GB", "IS", "LI", "NO", "CH"].sort());
  for (const [country, entry] of Object.entries(EU_CONSENT_AGES)) {
    if (entry.age !== null) assert.ok(Number.isInteger(entry.age) && entry.age >= 13 && entry.age <= 16, country);
    assert.ok(entry.law.length > 5, country);
    assert.match(entry.source, /^https:\/\//, country);
    if (!entry.verified) assert.ok(entry.note, country + " needs a note");
  }
  assert.equal(EU_CONSENT_AGES.DK?.age, 15);
  assert.equal(EU_CONSENT_AGES.GB?.age, 13);
  assert.equal(EU_CONSENT_AGES.CH?.age, null);
  assert.deepEqual(Object.keys(EU_CONSENT_AGES).filter((country) => EU_CONSENT_AGES[country]?.verified === false).sort(), ["CH", "HU", "LU", "PL", "RO"]);
});

test("who can agree alone: the strictest country counts, the group's youngest age counts, and no fixed age asks for nothing", () => {
  assert.equal(canConsentAlone(["BE", "BE"], "13-15"), true);
  assert.equal(canConsentAlone(["DK", ""], "13-15"), false);
  assert.equal(canConsentAlone(["DE"], "16-17"), true);
  assert.equal(canConsentAlone(["BE", "DE"], "13-15"), false);
  assert.equal(canConsentAlone(["DE"], ""), false);
  for (const country of ["CH", "US", "", "constructor"]) {
    assert.equal(canConsentAlone([country], "13-15"), true, country);
    assert.equal(canConsentAlone([country], ""), true, country);
  }
  // Switzerland's missing age neither adds a rule nor cancels another one.
  assert.equal(canConsentAlone(["CH", "DE"], "13-15"), false);
});

test("both switches are off by default and never public", async () => {
  const env = makeEnv();
  for (const key of ["eu_consent_age_enforced", "national_minimum_age_enforced"]) {
    assert.equal(await getSetting(env, key), false, key);
    assert.equal(SETTINGS.find((entry) => entry.key === key)?.public, false, key);
  }
});

test("the EU consent switch never blocks a sign-up or an account", async () => {
  const env = makeEnv();
  // A new forum takes no sign-ups before its owner.
  await seedUser(env.__sqlite, { username: "forumowner", role: "admin" });
  turnOn(env, "eu_consent_age_enforced");
  const fourteen = new Date().getUTCFullYear() - 14;
  for (const country of ["DE", "DK", "FR", "CH"]) {
    // Born last January or earlier, so 13 for sure whatever today's date is.
    assert.equal((await register(env, fourteen, country, country)).status, 201, country);
  }
  const id = await seedUser(env.__sqlite, { username: "eualready" });
  seedFacts(env.__sqlite, id, { country: "DE", region: "", ageBracket: "13-15" });
  const session = forgeSession(env.__sqlite, id);
  assert.equal((await call(env, "/api/posts", { method: "POST", session, body: { body: "still here" } })).status, 201);
});

test("the EU consent switch gates adding a recovery email, and nothing about the reply hints at an age", async () => {
  let sent = 0;
  const mail = (async () => { sent += 1; return new Response("{\"id\":\"x\"}"); }) as unknown as typeof fetch;
  const env = makeEnv({ RESEND_API_KEY: "re_test", MAIL_FROM: "Forum <no-reply@mail.example>", MAIL_FETCH: mail });
  const db = env.__sqlite;
  const member = async (country: string, ageBracket: string) => {
    counter += 1;
    const id = await seedUser(db, { username: `mail${counter}`, password: PASSWORD });
    seedFacts(db, id, { country, region: "", ageBracket });
    return { id, session: forgeSession(db, id) };
  };
  const add = (session: ForgedSession, from?: string) => fetchFrom(env, "/api/me/email", from, {
    method: "POST", session, body: { email: "me@example.com", currentPassword: PASSWORD, consent: true },
  });
  const available = async (session: ForgedSession) =>
    (await (await fetchFrom(env, "/api/me/email", undefined, { session })).json<{ available: boolean }>()).available;
  const young = await member("DE", "13-15");
  assert.equal(await available(young.session), true);
  assert.equal((await add(young.session)).status, 200, "off: anyone can add one");
  db.prepare("DELETE FROM email_tokens").run();
  turnOn(env, "eu_consent_age_enforced");
  sent = 0;
  const refused = await add(young.session);
  assert.equal(refused.status, 403);
  assert.deepEqual(await refused.json(), { error: ERROR_CODES.email_unavailable, code: "email_unavailable" });
  assert.equal(await available(young.session), false);
  assert.equal(sent, 0);
  assert.equal((await add((await member("BE", "13-15")).session, "DE")).status, 403, "the connection's country counts too");
  for (const [country, bracket] of [["DE", "16-17"], ["BE", "13-15"], ["CH", "13-15"], ["CA", "13-15"]] as const) {
    assert.equal((await add((await member(country, bracket)).session)).status, 200, `${country} ${bracket}`);
  }
  // An address from before stays, and the form to remove it stays too.
  db.prepare("INSERT INTO account_emails (user_id, email, consent_version, verified_at, created_at) VALUES (?, 'old@example.com', '1', 1, 1)").run(young.id);
  assert.equal(await available(young.session), true);
  const removed = await fetchFrom(env, "/api/me/email", undefined, { method: "DELETE", session: young.session, body: { currentPassword: PASSWORD } });
  assert.equal(removed.status, 200);
});

// --- a minimum age to use the service ----------------------------------------------

const IN_2026 = new Date("2026-12-31T23:59:59Z");
const IN_2027 = new Date("2027-01-01T00:00:00Z");

test("Greece: under 15 by birth year alone, from 1 January 2027 and not a second before", () => {
  assert.deepEqual(Object.keys(NATIONAL_MINIMUM_AGES), ["GR"]);
  assert.equal(barredByNationalLaw({ year: 2013, month: 1 }, ["GR"], IN_2026), false);
  assert.equal(barredByNationalLaw({ year: 2013, month: 1 }, ["GR"], IN_2027), true);
  assert.equal(barredByNationalLaw({ year: 2012, month: 12 }, ["GR"], IN_2027), false);
  assert.equal(barredByNationalLaw({ year: 2013, month: 1 }, ["GR"], new Date("2028-01-01T00:00:00Z")), false);
  assert.equal(barredByNationalLaw({ year: 2013, month: 1 }, ["US", "GR"], IN_2027), true);
  assert.equal(barredByNationalLaw({ year: 2013, month: 1 }, ["CY", ""], IN_2027), false);
});

test("the national minimum age switch: refuses a new Greek sign-up with the neutral message, stores nothing, and only when on", async (t: TestContext) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-06-15T12:00:00Z") });
  const env = makeEnv();
  // A new forum takes no sign-ups before its owner.
  await seedUser(env.__sqlite, { username: "forumowner", role: "admin" });
  const users = () => Number(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM users").get()?.n);
  assert.equal((await register(env, 2013, "GR", "GR")).status, 201, "off");
  turnOn(env, "national_minimum_age_enforced");
  const before = users();
  for (const [picked, detected] of [["GR", "GR"], ["GR", "CA"], ["CA", "GR"]] as const) {
    const refused = await register(env, 2013, picked, detected);
    assert.equal(refused.status, 403, `${picked} from ${detected}`);
    assert.deepEqual(await refused.json(), { error: AGE_BLOCKED_MESSAGE, code: "age_blocked" });
  }
  assert.equal(users(), before);
  assert.equal((await register(env, 2012, "GR", "GR")).status, 201);
  assert.equal((await register(env, 2013, "CY", "CY")).status, 201);
});

test("the national minimum age switch never touches a member who already joined", async (t: TestContext) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-06-15T12:00:00Z") });
  const env = makeEnv();
  turnOn(env, "national_minimum_age_enforced");
  const id = await seedUser(env.__sqlite, { username: "gralready", facts: false });
  const session = forgeSession(env.__sqlite, id);
  const answer = await call(env, "/api/me/facts", { method: "POST", session, body: { country: "GR", age: { birthYear: 2013, birthMonth: 1 } } });
  assert.deepEqual(await answer.json(), { missing: [], held: false });
  assert.equal((await call(env, "/api/posts", { method: "POST", session, body: { body: "still here" } })).status, 201);
});
