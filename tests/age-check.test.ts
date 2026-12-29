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

// Sign-up age screen + owner full erase (COPPA, 2026-12-20). Pins: the age
// answer is checked before anything is stored and is never kept or echoed;
// under 13 (14 in KR/CN, by either the picked or the detected country) gets
// one 403 that doesn't say where the line is; the form is neutral (blank by
// default, every year listed); the owner erase also removes the member's
// private archive rows, and nobody else can run it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedPost, seedUser } from "./helpers/seed.ts";
import { asFake, makeFakeDocument, toDom } from "./helpers/fake-dom.ts";
import { assertOldEnough, completedYears, minimumAgeFor, readBirthMonthYear } from "../api/core/age-check.ts";
import { AGE_HOLD_KEY, AGE_HOLD_MS, birthDateField, readBirthDateForm, signupHoldActive, startSignupHold } from "#client/age-check.js";

const NOW = new Date(Date.UTC(2026, 5, 15)); // 15 June 2026
const THIS_YEAR = new Date().getUTCFullYear();
// Exactly `age` completed years today, whatever the month: born in December
// of (this year - age - 1) always counts as birthday-not-yet-this-year.
const bornAged = (age: number) => ({ birthYear: THIS_YEAR - age - 1, birthMonth: 12 });

test("completed years never round up: the birth month counts as not reached yet", () => {
  assert.equal(completedYears({ year: 2013, month: 5 }, NOW), 13);
  assert.equal(completedYears({ year: 2013, month: 6 }, NOW), 12);
  assert.equal(completedYears({ year: 2013, month: 7 }, NOW), 12);
});

test("minimum age: 13, or 14 when either country is KR or CN", () => {
  assert.equal(minimumAgeFor([]), 13);
  assert.equal(minimumAgeFor(["US", ""]), 13);
  assert.equal(minimumAgeFor(["US", "KR"]), 14);
  assert.equal(minimumAgeFor(["CN", "US"]), 14);
});

test("the answer must be a real month and year in the listed range", () => {
  for (const age of [undefined, {}, { birthYear: 2000 }, { birthYear: 2000, birthMonth: 13 }, { birthYear: 2000, birthMonth: 0 },
    { birthYear: 2026, birthMonth: 7 }, { birthYear: 1905, birthMonth: 1 }, { birthYear: "x", birthMonth: 1 }, { birthYear: 2000.5, birthMonth: 1 }]) {
    assert.throws(() => readBirthMonthYear({ age }, NOW), /month and year you were born/, JSON.stringify(age));
  }
  assert.deepEqual(readBirthMonthYear({ age: { birthYear: "2000", birthMonth: "3" } }, NOW), { year: 2000, month: 3 });
  assert.throws(() => assertOldEnough({ age: { birthYear: 2014, birthMonth: 1 } }, ["US"], NOW), /can't make an account/);
  assert.doesNotThrow(() => assertOldEnough({ age: { birthYear: 2013, birthMonth: 1 } }, ["US"], NOW));
  assert.throws(() => assertOldEnough({ age: { birthYear: 2013, birthMonth: 1 } }, ["US", "KR"], NOW), /can't make an account/);
});

function guest(env: TestEnv) {
  const token = randomBytes(33).toString("base64url");
  const csrf = randomBytes(24).toString("base64url");
  env.__sqlite.prepare("INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, NULL, ?, ?, ?)")
    .run(createHash("sha256").update(token).digest("hex"), csrf, now(), now() + 3600);
  return { cookie: "__Host-wempo_session=" + token, csrf };
}
let counter = 0;
function register(env: TestEnv, age: unknown, consent: unknown = { agree: true, country: "CA" }) {
  counter += 1;
  return call(env, "/api/auth/register", {
    method: "POST", session: guest(env), headers: { "CF-Connecting-IP": `198.51.100.${counter}` },
    body: { username: `agecheck${counter}`, password: "correct-horse-battery", consent, ...(age === undefined ? {} : { age }) },
  });
}
const count = (env: TestEnv, table: string) => Number(env.__sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n);

test("sign-up: no age is a 400, too young is one 403, and nothing is stored either way", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  await seedUser(env.__sqlite, { username: "forumowner", role: "admin" });
  const before = { users: count(env, "users"), consents: count(env, "signup_consents"), settings: count(env, "site_settings") };
  const missing = await register(env, undefined);
  assert.equal(missing.status, 400);
  assert.equal((await missing.json<{ code?: string }>()).code, "age_required");
  for (const age of [12, 5]) {
    const refused = await register(env, bornAged(age));
    assert.equal(refused.status, 403, String(age));
    const text = await refused.text();
    assert.equal(JSON.parse(text).code, "age_blocked");
    // The reply never echoes the answer or names the cutoff.
    assert.doesNotMatch(text, new RegExp(String(bornAged(age).birthYear)));
    assert.doesNotMatch(text, /13|14/);
  }
  assert.deepEqual({ users: count(env, "users"), consents: count(env, "signup_consents"), settings: count(env, "site_settings") }, before);
  const ok = await register(env, bornAged(13));
  assert.equal(ok.status, 201, await ok.clone().text());
  // Nothing about the age lands in the new account's rows.
  const user = env.__sqlite.prepare("SELECT * FROM users WHERE username = ?").get(`agecheck${counter}`) ?? assert.fail("no user");
  assert.doesNotMatch(JSON.stringify(user), new RegExp(`\\b${bornAged(13).birthYear}\\b`));
});

test("KR and CN: the minimum is 14, by the picked country", async () => {
  const env = makeEnv({ CAPTCHA: "off" });
  await seedUser(env.__sqlite, { username: "forumowner", role: "admin" });
  const ALL = { terms: true, privacy: true, overseas: true };
  for (const country of ["KR", "CN"]) {
    assert.equal((await register(env, bornAged(13), { country, ...ALL })).status, 403, country);
    assert.equal((await register(env, bornAged(14), { country, ...ALL })).status, 201, country);
  }
  assert.equal((await register(env, bornAged(13), { country: "JP", agree: true })).status, 201);
});

test("the form is neutral: blank by default, every year from this one back, required", () => {
  const document = makeFakeDocument();
  const field = asFake(birthDateField(toDom(document), NOW));
  const selects = field.querySelectorAll("select");
  const [month, year] = [...selects];
  assert.ok(month && year);
  for (const select of [month, year]) {
    assert.equal(select.required, true);
    assert.equal(select.children[0]?.value, "");
  }
  assert.equal(month.children.length, 13);
  assert.equal(year.children[1]?.value, "2026");
  assert.equal(year.children.length, 122);
  assert.deepEqual(readBirthDateForm(toDom(field)), { birthYear: 0, birthMonth: 0 });
});

test("a refused age holds this browser's sign-up form for one day, then lets go", () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
  };
  const start = 1_000_000;
  assert.equal(signupHoldActive(start, storage), false);
  startSignupHold(start, storage);
  assert.equal(store.get(AGE_HOLD_KEY), String(start + AGE_HOLD_MS));
  assert.equal(signupHoldActive(start + AGE_HOLD_MS - 1, storage), true);
  assert.equal(signupHoldActive(start + AGE_HOLD_MS, storage), false);
  assert.equal(signupHoldActive(start, null), false);
});

async function eraseSetup() {
  const env = makeEnv({ CAPTCHA: "off" });
  const ownerId = await seedUser(env.__sqlite, { username: "eraseowner", role: "admin" });
  const adminId = await seedUser(env.__sqlite, { username: "eraseadmin", role: "moderator" });
  const kidId = await seedUser(env.__sqlite, { username: "erasekid" });
  const otherId = await seedUser(env.__sqlite, { username: "eraseother" });
  const root = seedPost(env.__sqlite, { authorId: kidId, body: "my post" });
  seedPost(env.__sqlite, { authorId: otherId, body: "a reply from someone else", parentId: root });
  env.__sqlite.prepare(
    "INSERT INTO post_archive (original_post_id, author_id, author_name, body, created_at, deleted_at, deleted_because) " +
      "VALUES (9999, ?, 'erasekid', 'an older deleted post', ?, ?, 'post-delete')",
  ).run(kidId, now(), now());
  return { env, ownerId, adminId, kidId, otherId };
}
const erase = (env: TestEnv, actorId: number, targetId: number, confirm: unknown) =>
  call(env, `/api/admin/users/${targetId}/erase`, { method: "POST", session: forgeSession(env.__sqlite, actorId), body: { confirm } });

test("owner erase removes the account, its posts AND its older private copies; others' replies leave no copy", async () => {
  const { env, ownerId, kidId, otherId } = await eraseSetup();
  const res = await erase(env, ownerId, kidId, "erasekid");
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal(env.__sqlite.prepare("SELECT 1 FROM users WHERE id = ?").get(kidId), undefined);
  assert.equal(count(env, "posts"), 0);
  assert.equal(Number(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM post_archive WHERE author_id = ?").get(kidId)?.n), 0);
  assert.equal(Number(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM post_archive WHERE author_id = ?").get(otherId)?.n), 0);
  assert.equal(Number(env.__sqlite.prepare("SELECT COUNT(*) AS n FROM post_archive WHERE author_name = 'erasekid' OR body LIKE '%my post%'").get()?.n), 0);
});

test("owner erase works for a member who edited someone else's wiki post, and keeps that post's history", async () => {
  const { env, ownerId, kidId, otherId } = await eraseSetup();
  const wiki = seedPost(env.__sqlite, { authorId: otherId, body: "after the edit" });
  env.__sqlite.prepare("INSERT INTO post_edits (post_id, editor_id, body, edited_at) VALUES (?, ?, 'before the edit', ?)").run(wiki, kidId, now());
  const res = await erase(env, ownerId, kidId, "erasekid");
  assert.equal(res.status, 200, await res.clone().text());
  assert.equal(env.__sqlite.prepare("SELECT 1 FROM users WHERE id = ?").get(kidId), undefined);
  assert.deepEqual({ ...env.__sqlite.prepare("SELECT editor_id, body FROM post_edits WHERE post_id = ?").get(wiki) }, { editor_id: otherId, body: "before the edit" });
});

test("erase: only the owner, never an owner account, and only with the exact username", async () => {
  const { env, ownerId, adminId, kidId } = await eraseSetup();
  assert.equal((await erase(env, adminId, kidId, "erasekid")).status, 403);
  assert.equal((await erase(env, kidId, kidId, "erasekid")).status, 403);
  assert.equal((await erase(env, ownerId, kidId, "erasekidd")).status, 400);
  assert.equal((await erase(env, ownerId, kidId, undefined)).status, 400);
  assert.equal((await erase(env, ownerId, ownerId, "eraseowner")).status, 403);
  assert.equal((await erase(env, ownerId, 424242, "x")).status, 404);
  assert.ok(env.__sqlite.prepare("SELECT 1 FROM users WHERE id = ?").get(kidId));
  assert.equal(count(env, "post_archive"), 1);
});
