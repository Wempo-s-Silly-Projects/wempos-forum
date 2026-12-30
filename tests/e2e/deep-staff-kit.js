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

// Shared steps for the deep-staff specs (not a spec itself: no .e2e.js):
// members made without the form, calls whose answer is looked at, and the
// rows a check reads or ages.
import assert from "node:assert/strict";
import { PASSWORD, Person } from "./browser.js";
import { unique } from "./kit.js";
import { callAs } from "./people.js";
import { changeRows } from "./rows.js";

export { unique };
export const HOUR = 3600;
export const DAY = 24 * HOUR;
export const now = () => Math.floor(Date.now() / 1000);

/** Calls the forum as this person, wants this status, and gives back the answer. */
export async function asks(person, method, path, body, status = 200) {
  if (status >= 400) person.allow({ method, path: new RegExp(`^${path.split("?")[0]}$`), status });
  const answer = await callAs(person, method, path, body);
  assert.equal(answer.status, status, `${person.name}: ${method} ${path} answered ${JSON.stringify(answer)}`);
  return answer.data;
}

/** The same for a no: these words have to be in it. */
export async function isTold(person, status, words, method, path, body) {
  const answer = await asks(person, method, path, body, status);
  assert.ok(String(answer.error).includes(words), `${method} ${path} says "${answer.error}", not "${words}"`);
  return answer;
}

/** A new member without going through the form, which has its own specs. */
export async function newMember(prefix) {
  const username = unique(prefix);
  const person = await Person.open(username);
  const { user } = await asks(person, "POST", "/api/auth/register", {
    username, password: PASSWORD, age: { birthYear: 1990, birthMonth: 5 }, consent: { country: "CA", agree: true },
  }, 201);
  return { person, username, id: Number(user.id) };
}

export const openOwner = () => Person.open("owner", "owner");
export const openAdmin = () => Person.open("admin_c", "admin_c");

/** Runs a check with these people and closes them all, whatever happens. */
export async function withPeople(label, people, body) {
  try {
    await body();
    for (const person of people) {
      if (person.closed) continue;
      await person.settle();
      await person.expectClean(label);
    }
  } catch (error) {
    for (const person of people) await person.snapshot(label);
    throw error;
  } finally {
    for (const person of people) await person.close();
  }
}

/** The rows of one SELECT. */
export async function look(sql, ...binds) {
  const [{ rows }] = await changeRows([sql, ...binds]);
  return rows;
}

/** How often somebody's bell got a line like this one. */
export async function bells(userId, label) {
  const [{ times }] = await look("SELECT COUNT(*) AS times FROM notifications WHERE user_id = ? AND label LIKE ?", userId, label);
  return Number(times);
}

/** A list keeps this order: every id is there, each one after the one before it. */
export function inOrder(list, ids, what) {
  const places = ids.map((id) => list.indexOf(id));
  assert.ok(!places.includes(-1), `${what}: not all of ${ids} in ${list}`);
  assert.deepEqual(places, [...places].sort((a, b) => a - b), `${what}: ${ids} stand at ${places}`);
}
