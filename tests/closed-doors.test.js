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

// Every address of the API, asked every way a write can come in, by people
// who may not write there. A new route is covered the day it's added.
import assert from "node:assert/strict";
import { test } from "node:test";
import { apiRoutes } from "../scripts/cost/routes.js";
import { moduleIds } from "../scripts/cost/seed-forum.js";
import { ANN, BOB, forum, OWNER } from "./helpers/forum.js";

const WRITES = ["POST", "PUT", "PATCH", "DELETE"];
const STAFF_ONLY = /^\/api\/(?:admin|staff|owner|mod)\//;
const TURNED_AWAY = new Set([401, 403, 404, 405]);
// What anybody may send: counters, signing in, joining, and the forms for
// people without an account. The relay has its own key.
const OPEN_TO_ALL = /^\/api\/(?:client-errors|vitals|setup|appeals|take-it-down|relay\/.+|auth\/.+|kids\/parent(?:\/.+)?)$/;
// These look at the post's id before they look at who's asking.
const ID_FIRST = /^\/api\/(?:policy(?:\/accept|\/bump)?|solved|wiki-posts)$/;

async function busyForum() {
  const site = await forum();
  for (const id of await moduleIds()) site.switchOn(id);
  site.post(1, ANN);
  const limits = site.run("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE '%rate%'").map(({ name }) => name);
  const forgetLimits = () => limits.forEach((name) => site.run(`DELETE FROM ${name}`));
  const routes = await apiRoutes((path) => site.owner(path.slice("/api/".length)));
  const paths = [...new Set(routes.map(({ sample }) => sample).filter(Boolean))];
  return { ...site, forgetLimits, paths };
}

/** Asks every path in every way. Answers the ones `isFine` doesn't like. */
async function askAll({ paths, forgetLimits }, methods, ask, isFine) {
  const wrong = [];
  for (const path of paths) {
    for (const method of methods) {
      forgetLimits();
      const { status } = await ask(path.slice("/api/".length), method);
      if (!isFine(status, path)) wrong.push(`${method} ${path} answered ${status}`);
    }
  }
  return wrong;
}

const isRefused = (status, path) => TURNED_AWAY.has(status) || OPEN_TO_ALL.test(path) || (status === 400 && ID_FIRST.test(path));

test("no write gets in without a member, their token and our own page", async (t) => {
  t.mock.method(console, "error", () => {});
  const site = await busyForum();
  assert.ok(site.paths.length > 200, `only ${site.paths.length} addresses found`);
  const [bob, owner] = [await site.as(BOB), await site.as(OWNER)];
  const elsewhere = { Origin: "https://elsewhere.test", "Sec-Fetch-Site": "cross-site" };
  const askers = {
    "a guest": (path, method) => site.guest(path, method, {}),
    "a member without the token": (path, method) => bob(path, method, {}, { "X-CSRF-Token": "" }),
    "the owner from another site": (path, method) => owner(path, method, {}, elsewhere),
  };
  for (const [who, ask] of Object.entries(askers)) assert.deepEqual(await askAll(site, WRITES, ask, isRefused), [], who);
});

test("staff addresses are closed to guests and members, reading too", async (t) => {
  t.mock.method(console, "error", () => {});
  const site = await busyForum();
  const staffPaths = site.paths.filter((path) => STAFF_ONLY.test(path));
  assert.ok(staffPaths.length > 50, `only ${staffPaths.length} staff addresses found`);
  const bob = await site.as(BOB);
  for (const [who, ask] of Object.entries({ "a guest": site.guest, "a member": bob })) {
    const wrong = await askAll({ ...site, paths: staffPaths }, ["GET", ...WRITES],
      (path, method) => ask(path, method, method === "GET" ? undefined : {}), (status) => TURNED_AWAY.has(status));
    assert.deepEqual(wrong, [], who);
  }
});
