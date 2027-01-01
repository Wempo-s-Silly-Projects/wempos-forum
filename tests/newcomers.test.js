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

// Signing up: every refusal has words in the reader's language and is counted
// as a total, never as a person. And what staff see about newcomers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { HttpError } from "../api/core/errors.js";
import { flushCounts } from "../api/core/write-behind.js";
import { refusalReason } from "../api/newcomers.js";
import { tidyName } from "../public/js/members/sign-up.js";
import { DEVICES, LANGUAGES, crowd, firstSet } from "./e2e/newcomers-people.js";
import { NOW, forum } from "./helpers/forum.js";
import worker from "../worker.js";
import { LOCALES } from "../public/js/shared/locales.js";

const DAY = 86_400;
const english = JSON.parse(readFileSync(new URL("../public/locales/en.json", import.meta.url), "utf8"));
const year = new Date().getUTCFullYear();
const joining = (more = {}) => ({
  username: "Newbie", password: crypto.randomUUID() + "-Aa1", age: { birthYear: 1990, birthMonth: 1 }, consent: { country: "CA", agree: true }, ...more,
});

async function door() {
  const site = await forum();
  site.env.PASSWORD_PEPPER = crypto.randomUUID().repeat(2);
  const join = async (more) => (await site.as(null))("auth/register", "POST", joining(more));
  return { ...site, join };
}

test("every refused sign-up has a code, and that code has words to show", async () => {
  const { join, setting, run } = await door();
  const refused = async (more, code) => {
    const { status, body } = await join(more);
    assert.ok(status >= 400, `${code} should be refused`);
    assert.equal(body.code, code, JSON.stringify(body));
    const key = `errors.${code.replace(/_([a-z])/g, (_, letter) => letter.toUpperCase())}`;
    assert.ok(english[key], `${key} has no words`);
  };
  await refused({ username: "José Peña" }, "username_shape");
  await refused({ username: "ann" }, "username_taken");
  await refused({ password: "short" }, "password_length");
  await refused({ age: {} }, "age_required");
  await refused({ consent: { country: "CA", agree: false } }, "consent_required");
  await refused({ consent: { country: "US", agree: true } }, "state_required");
  await refused({ age: { birthYear: year - 9, birthMonth: 1 } }, "age_blocked");
  await refused({ age: { birthYear: year - 14, birthMonth: 12 }, consent: { country: "KR", terms: true, privacy: true, overseas: true } }, "age_blocked");
  setting("setting.min_username_length", 8);
  await refused({}, "username_length");
  setting("setting.min_username_length", 3);
  setting("setting.min_password_length", 60);
  await refused({}, "password_short");
  setting("setting.min_password_length", 12);
  setting("setting.password_unique_characters", 6);
  await refused({ password: "abababababababab" }, "password_variety");
  setting("setting.password_unique_characters", 0);
  setting("setting.invite_only", "true");
  await refused({}, "invite_needed");
  assert.equal(run("SELECT COUNT(*) AS n FROM users")[0].n, 6, "nobody got in");
});

test("refusals are counted as totals per day, with no trace of who it was", async () => {
  const { env, join, run, admin } = await door();
  for (let times = 0; times < 6; times += 1) await join({ password: "short" });
  await join({ age: { birthYear: year - 9, birthMonth: 1 } });
  assert.equal((await join()).status, 201);
  await flushCounts(env);
  const kept = run("SELECT * FROM signup_refusals ORDER BY reason");
  assert.deepEqual(kept.map(({ reason, times }) => [reason, times]), [["not_allowed", 1], ["password", 6]]);
  assert.deepEqual(Object.keys(kept[0]).sort(), ["day", "reason", "times"]);
  const { refusals } = (await admin("admin/newcomers")).body;
  assert.deepEqual(refusals, [{ reason: "password", times: 6 }, { reason: "not_allowed", times: null }], "one refused person stays hidden");
});

test("a page that was open too long only counts when the second try fails too", async () => {
  const { env, run } = await door();
  const late = (path) => worker.fetch(new Request(`https://forum.test${path}`, {
    method: "POST", headers: { origin: "https://forum.test", "content-type": "application/json" }, body: JSON.stringify(joining()),
  }), env, { waitUntil() {} });
  assert.ok((await late("/api/auth/register")).status >= 400);
  await flushCounts(env);
  assert.deepEqual(run("SELECT * FROM signup_refusals"), []);
  assert.ok((await late("/api/auth/register?again=1")).status >= 400);
  await flushCounts(env);
  assert.deepEqual(run("SELECT reason, times FROM signup_refusals").map(({ reason, times }) => [reason, times]), [["stale_page", 1]]);
});

test("too young, a banned network and a banned account are one pile", () => {
  const about = (code) => refusalReason(new HttpError(403, "x", { code }));
  assert.deepEqual(["age_blocked", "network_banned", "account_banned"].map(about), ["not_allowed", "not_allowed", "not_allowed"]);
  assert.equal(about("something_new"), "other");
  assert.equal(refusalReason(new Error("the database is gone")), "broke");
});

test("staff see per week who joined, posted and came back, and never a small number", async () => {
  const { admin, ann, guest, run, post } = await forum();
  run("UPDATE users SET created_at = ?", NOW - 300 * DAY);
  const add = (id, daysAgo) => run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at) VALUES (?, ?, ?, 's', 'h', ?)",
    id, `n${id}`, `n${id}`, NOW - daysAgo * DAY);
  for (let id = 100; id < 107; id += 1) add(id, 3);
  for (let id = 100; id < 105; id += 1) post(id, id, { at: NOW - 3 * DAY + 60 });
  run("INSERT INTO presence (user_id, last_seen) VALUES (100, ?)", NOW);
  for (let id = 200; id < 203; id += 1) add(id, 10);
  post(200, 200, { at: NOW - 10 * DAY + 60 });
  const { body } = await admin("admin/newcomers");
  assert.equal(body.weeks.length, 8);
  assert.deepEqual(body.weeks.slice(0, 3).map(({ joined, posted, cameBack }) => [joined, posted, cameBack]), [[7, 5, null], [null, null, null], [0, 0, 0]]);
  assert.equal((await ann("admin/newcomers")).status, 403);
  assert.equal((await guest("admin/newcomers")).status, 401);
});

test("a name is tidied while it's typed, and other alphabets are left alone", () => {
  const tidied = { "José Peña": "Jose_Pena", "Jürgen Groß": "Jurgen_Gross", "Søren.Ågård": "Soren_Agard", "Łukasz-Żak": "Lukasz_Zak", "d'Uesca": "dUesca", already_fine: "already_fine", "Nguyễn Ánh": "Nguyen_Anh" };
  for (const [typed, tidy] of Object.entries(tidied)) assert.equal(tidyName(typed), tidy);
  for (const other of ["さくら", "민준", "Їжачок", "प्रिया", "ガンダム"]) assert.equal(tidyName(other), other);
});

test("the made-up newcomers are the same for a seed and speak every language", () => {
  const now = new Date("2026-12-31T12:00:00Z");
  assert.deepEqual(crowd(300, 7, now), crowd(300, 7, now));
  assert.notDeepEqual(crowd(300, 7, now), crowd(300, 8, now));
  const shipped = LOCALES.map(({ code }) => code).sort();
  assert.deepEqual([...LANGUAGES].sort(), shipped);
  assert.deepEqual([...new Set(crowd(300, 7, now).map(({ language }) => language))].sort(), shipped);
  const ids = firstSet(now).map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(firstSet(now).every(({ device }) => Object.hasOwn(DEVICES, device)));
});
