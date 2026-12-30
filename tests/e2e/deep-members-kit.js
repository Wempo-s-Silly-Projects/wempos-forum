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

// Shared steps for the deep-members specs (not a spec itself: no .e2e.js).
import assert from "node:assert/strict";
import { Person } from "./browser.js";
import { callAs, signIn } from "./people.js";

export const HOUR = 3600;
export const DAY = 24 * HOUR;
export const nowSeconds = () => Math.floor(Date.now() / 1000);

/** A call that must work; answers what came back. */
export async function does(person, method, path, body = {}, status = 200) {
  const answer = await callAs(person, method, path, body);
  assert.equal(answer.status, status, `${person.name}, ${method} ${path}: ${JSON.stringify(answer)}`);
  return answer.data;
}

export const reads = (person, path) => does(person, "GET", path);

/** A call the forum must say no to, with these words in the answer. */
export async function turnedDown(person, what, method, path, body, status, words = "") {
  person.allow({ method, path: new RegExp(`^${path.split("?")[0]}$`), status });
  const answer = await callAs(person, method, path, body);
  assert.equal(answer.status, status, `${what}: ${JSON.stringify(answer)}`);
  assert.ok(JSON.stringify(answer.data).includes(words), `${what} is told something else: ${JSON.stringify(answer.data)}`);
}

/** Everything this person's page asked for is in, and nothing went wrong. */
export async function allFine(person, step) {
  await person.settle();
  await person.expectClean(step);
}

/** The same member in a second browser, signed in there with their password. */
export async function secondBrowser(username) {
  const other = await Person.open(`${username}-elsewhere`);
  await signIn(other, username);
  return other;
}
