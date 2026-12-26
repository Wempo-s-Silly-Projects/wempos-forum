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

// Member facts (2026-12-21, 0131): country, U.S. state and age group. Pins:
// sign-up needs a country (and a state for the U.S.) and stores only an age
// GROUP, never the birth answer; an existing member can't post until the quick
// check is done and only fills blanks; an answer under the minimum locks
// posting, files one staff report and can't be re-answered; only the owner
// clears a lock, by naming the checked group; the session reply carries only
// what's missing; the export holds the member's own facts.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser } from "./helpers/seed.ts";
import { asFake, makeFakeDocument, toDom } from "./helpers/fake-dom.ts";
import { COUNTRY_REQUIRED_MESSAGE, STATE_REQUIRED_MESSAGE, bracketForYears, missingFacts } from "../api/core/member-facts.ts";
import { createFactsPrompt } from "#client/member-facts.js";

const THIS_YEAR = new Date().getUTCFullYear();
const bornAged = (age: number) => ({ birthYear: THIS_YEAR - age - 1, birthMonth: 12 });
let counter = 0;

function register(env: TestEnv, extra: Record<string, unknown>) {
  counter += 1;
  return call(env, "/api/auth/register", {
    method: "POST", session: forgeSession(env.__sqlite, null), headers: { "CF-Connecting-IP": `198.51.100.${counter}` },
    body: { username: `facts${counter}`, password: "correct-horse-battery", age: bornAged(20), ...extra },
  });
}
const factsRow = (env: TestEnv, userId: number) => env.__sqlite.prepare(
  "SELECT * FROM member_facts WHERE user_id = ?").get(userId) as Record<string, unknown> | undefined;
const post = (env: TestEnv, session: ReturnType<typeof forgeSession>) =>
  call(env, "/api/posts", { method: "POST", session, body: { body: "hello there" } });
const answer = (env: TestEnv, session: ReturnType<typeof forgeSession>, body: Record<string, unknown>) =>
  call(env, "/api/me/facts", { method: "POST", session, body });

test("age groups: under the minimum, 13-15, 16-17, 18+; 9-12 is never picked", () => {
  assert.equal(bracketForYears(12, 13), "under");
  assert.equal(bracketForYears(13, 14), "under");
  assert.equal(bracketForYears(13, 13), "13-15");
  assert.equal(bracketForYears(15, 13), "13-15");
  assert.equal(bracketForYears(16, 13), "16-17");
  assert.equal(bracketForYears(17, 13), "16-17");
  assert.equal(bracketForYears(18, 13), "18+");
  for (let years = 0; years < 120; years += 1) assert.notEqual(bracketForYears(years, 13), "9-12");
  assert.deepEqual(missingFacts({ country: "", region: "", ageBracket: "" }), ["country", "age"]);
  assert.deepEqual(missingFacts({ country: "US", region: "", ageBracket: "18+" }), ["region"]);
  assert.deepEqual(missingFacts({ country: "CA", region: "", ageBracket: "16-17" }), []);
});

test("sign-up: a country is required, the U.S. needs a state, only the age group is kept", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  await seedUser(env.__sqlite, { username: "forumowner", role: "admin" });
  const noCountry = await register(env, { consent: { agree: true } });
  assert.equal(noCountry.status, 400);
  assert.equal((await noCountry.json<{ code?: string }>()).code, "country_required");
  const noState = await register(env, { consent: { agree: true, country: "US" } });
  assert.equal(noState.status, 400);
  assert.equal((await noState.json<{ code?: string }>()).code, "state_required");
  assert.equal((await register(env, { consent: { agree: true, country: "US" }, region: "ZZ" })).status, 400);
  const ok = await register(env, { consent: { agree: true, country: "US" }, region: "ny", age: bornAged(16) });
  assert.equal(ok.status, 201);
  const { user } = await ok.json<{ user: { id: number } }>();
  const row = factsRow(env, user.id) ?? assert.fail("no facts row");
  assert.equal(row.country, "US");
  assert.equal(row.region, "NY");
  assert.equal(row.age_bracket, "16-17");
  // The birth year is never kept anywhere in the row.
  assert.doesNotMatch(JSON.stringify(row), new RegExp(String(bornAged(16).birthYear)));
  // Outside the U.S. a stray state is dropped.
  const ca = await register(env, { consent: { agree: true, country: "CA" }, region: "NY" });
  const caUser = (await ca.json<{ user: { id: number } }>()).user;
  assert.equal(factsRow(env, caUser.id)?.region, "");
});

test("an existing member without facts can read but not post until the quick check is done", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  const id = await seedUser(env.__sqlite, { username: "oldtimer", facts: false });
  const session = forgeSession(env.__sqlite, id);
  const me = await (await call(env, "/api/session", { session })).json<{ user: { facts: unknown } }>();
  assert.deepEqual(me.user.facts, { missing: ["country", "age"], held: false });
  const blocked = await post(env, session);
  assert.equal(blocked.status, 403);
  const reply = await blocked.json<{ code?: string; missing?: string[] }>();
  assert.equal(reply.code, "facts_required");
  assert.deepEqual(reply.missing, ["country", "age"]);
  assert.equal((await call(env, "/api/posts", { session })).status, 200);
  // A U.S. answer without a state is refused; with one it goes through.
  assert.equal((await answer(env, session, { country: "US", age: bornAged(30) })).status, 400);
  const done = await answer(env, session, { country: "US", region: "TX", age: bornAged(30) });
  assert.equal(done.status, 200);
  assert.deepEqual(await done.json(), { missing: [], held: false });
  assert.equal((await post(env, session)).status, 201);
  // Answers only fill blanks: a second answer changes nothing.
  await answer(env, session, { country: "GB", region: "", age: bornAged(14) });
  assert.deepEqual([factsRow(env, id)?.country, factsRow(env, id)?.region, factsRow(env, id)?.age_bracket], ["US", "TX", "18+"]);
});

test("a refused quick check names the fields it needs, with the same message and code", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  const id = await seedUser(env.__sqlite, { username: "apiuser", facts: false });
  const session = forgeSession(env.__sqlite, id);
  const refusal = async (body: Record<string, unknown>) => {
    const response = await answer(env, session, body);
    assert.equal(response.status, 400);
    return response.json<{ error: string; code?: string; fields?: string[] }>();
  };
  assert.deepEqual(await refusal({}), { error: COUNTRY_REQUIRED_MESSAGE, code: "country_required", fields: ["country"] });
  assert.deepEqual(await refusal({ country: "US" }), { error: STATE_REQUIRED_MESSAGE, code: "state_required", fields: ["region"] });
  assert.deepEqual((await refusal({ country: "CA", age: 30 })).fields, ["age.birthYear", "age.birthMonth"]);
});

test("the sign-up consent country counts as answered; only the missing age is asked", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  const id = await seedUser(env.__sqlite, { username: "consented", facts: false });
  env.__sqlite.prepare("INSERT INTO signup_consents (user_id, country, detected_country, mode, items, notice_version, created_at) VALUES (?, 'DE', 'DE', 'combined', 'agree', 'x', 1)").run(id);
  const session = forgeSession(env.__sqlite, id);
  const me = await (await call(env, "/api/session", { session })).json<{ user: { facts: unknown } }>();
  assert.deepEqual(me.user.facts, { missing: ["age"], held: false });
  assert.equal((await answer(env, session, { age: bornAged(40) })).status, 200);
  assert.equal(factsRow(env, id)?.country, "DE");
  assert.equal((await post(env, session)).status, 201);
});

test("an answer under the minimum locks posting, files one staff report, and can't be re-answered", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await seedUser(env.__sqlite, { username: "boss", role: "admin" });
  const admin = await seedUser(env.__sqlite, { username: "helper", role: "moderator" });
  const id = await seedUser(env.__sqlite, { username: "youngster", facts: false });
  const session = forgeSession(env.__sqlite, id);
  const held = await answer(env, session, { country: "GB", age: bornAged(11) });
  assert.equal(held.status, 200);
  assert.deepEqual(await held.json(), { missing: [], held: true });
  assert.equal(factsRow(env, id)?.age_bracket, "under");
  const reports = env.__sqlite.prepare("SELECT reason, status FROM profile_reports WHERE profile_user_id = ?").all(id);
  assert.equal(reports.length, 1);
  assert.match(String(reports[0]?.reason), /^age check:/);
  assert.doesNotMatch(String(reports[0]?.reason), /\b11\b/);
  const blocked = await post(env, session);
  assert.equal(blocked.status, 403);
  assert.equal((await blocked.json<{ code?: string }>()).code, "age_hold");
  assert.equal((await answer(env, session, { age: bornAged(30) })).status, 403);
  // Nothing was deleted: the account is still there for a person to check.
  assert.ok(env.__sqlite.prepare("SELECT id FROM users WHERE id = ?").get(id));
  // Only the owner clears it, and only by naming the checked group.
  const clear = (who: number, body: unknown) => call(env, `/api/admin/users/${id}/age-hold`, { method: "POST", session: forgeSession(env.__sqlite, who), body });
  // The profile tells only the owner, so only the owner gets the unlock box.
  const profileFlag = async (who: number) =>
    (await (await call(env, "/api/users/youngster", { session: forgeSession(env.__sqlite, who) })).json<{ ageHold?: boolean }>()).ageHold;
  assert.equal(await profileFlag(owner), true);
  assert.equal(await profileFlag(admin), undefined);
  assert.equal(await profileFlag(id), undefined);
  assert.equal((await clear(admin, { ageGroup: "18+" })).status, 403);
  assert.equal((await clear(owner, {})).status, 400);
  assert.equal((await clear(owner, { ageGroup: "9-12" })).status, 400);
  assert.equal((await clear(owner, { ageGroup: "16-17" })).status, 200);
  assert.equal(factsRow(env, id)?.age_bracket, "16-17");
  assert.equal(env.__sqlite.prepare("SELECT status FROM profile_reports WHERE profile_user_id = ?").get(id)?.status, "resolved");
  assert.equal((await post(env, session)).status, 201);
  assert.equal((await clear(owner, { ageGroup: "18+" })).status, 404);
  assert.equal(await profileFlag(owner), undefined);
});

test("the data export holds the member's own facts; the account delete takes them", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  const id = await seedUser(env.__sqlite, { username: "exporter" });
  const res = await call(env, "/api/me/export", { session: forgeSession(env.__sqlite, id) });
  assert.equal(res.status, 200);
  const data = await res.json<{ memberFacts?: { country: string; region: string; ageGroup: string } }>();
  assert.equal(data.memberFacts?.country, "US");
  assert.equal(data.memberFacts?.region, "FL");
  assert.equal(data.memberFacts?.ageGroup, "18+");
  env.__sqlite.prepare("DELETE FROM users WHERE id = ?").run(id);
  assert.equal(factsRow(env, id), undefined);
});

test("the quick check bar asks only for what's missing, and a held account just sees the note", () => {
  const document = makeFakeDocument();
  assert.equal(createFactsPrompt(toDom(document), { missing: [], held: false }), null);
  const full = asFake(createFactsPrompt(toDom(document), { missing: ["country", "age"], held: false }) ?? assert.fail("no bar"));
  const names = [...full.querySelectorAll("select")].map((select) => select.name);
  assert.deepEqual(names, ["country", "region", "birthMonth", "birthYear"]);
  const stateOnly = asFake(createFactsPrompt(toDom(document), { missing: ["region"], held: false }) ?? assert.fail("no bar"));
  assert.deepEqual([...stateOnly.querySelectorAll("select")].map((select) => select.name), ["region"]);
  const held = asFake(createFactsPrompt(toDom(document), { missing: [], held: true }) ?? assert.fail("no bar"));
  assert.equal(held.querySelectorAll("select").length, 0);
  assert.equal(held.querySelectorAll("form").length, 0);
});

// The state picker hides itself with the hidden attribute, but .form-field sets
// display: grid, which wins over the browser's own rule. One rule covers
// every element (tests/e2e/signup-state.e2e.ts tries it in a browser).
test("anything hidden stays hidden, so only people in the U.S. are asked for a state", () => {
  const css = readFileSync(new URL("../public/styles.css", import.meta.url), "utf8");
  assert.match(css, /^\[hidden\]:where\(:not\(\[hidden="until-found"\]\)\) \{\n {2}display: none !important;\n\}$/m);
});
