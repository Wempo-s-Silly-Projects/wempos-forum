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

// The rules, about and legal pages' data, over HTTP.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ANN, BANNED, BOB, NOW, forum } from "./helpers/forum.js";

const DAY = 24 * 60 * 60;

// ---- rules -----------------------------------------------------------------

test("everyone reads the rules and staff write them, in any of three shapes", async () => {
  const { guest, ann, admin, setting } = await forum();
  setting("filter_words", "[]");
  assert.deepEqual((await guest("rules")).body, { rules: "", updatedAt: null });
  assert.equal((await ann("rules", "POST", { rules: "mine" })).status, 403);
  const bytes = (text) => new TextEncoder().encode(text);
  for (const [sent, extra] of [[{ rules: " be nice " }], ["be nice"], [bytes("be nice\n"), { "Content-Type": "text/markdown" }], [bytes('"be nice"'), { "Content-Type": "text/plain" }]]) {
    assert.deepEqual((await admin("rules", "POST", sent, extra)).body, { saved: true, rules: "be nice" });
  }
  const { rules, updatedAt } = (await guest("rules")).body;
  assert.equal(rules, "be nice");
  assert.ok(Date.parse(updatedAt) >= NOW * 1000);
});

test("text that only looks like JSON stays as typed", async () => {
  const { admin } = await forum();
  const typed = '"quoted" and "quoted"';
  const reply = await admin("rules", "POST", new TextEncoder().encode(typed), { "Content-Type": "text/plain" });
  assert.equal(reply.body.rules, typed);
});

test("rules are 20 KiB at most", async () => {
  const { admin } = await forum();
  assert.equal((await admin("rules", "POST", { rules: "x".repeat(20 * 1024) })).status, 200);
  const long = await admin("rules", "POST", { rules: "x".repeat(20 * 1024 + 1) });
  assert.deepEqual([long.status, long.body.error], [413, "the rules have to be 20 KiB or smaller."]);
});

// ---- about -----------------------------------------------------------------

async function aboutForum() {
  const f = await forum();
  f.switchOn("about");
  const about = async (asker = f.guest) => (await asker("about")).body;
  return { ...f, about };
}

test("with the module off there's no about page", async () => {
  const { guest } = await forum();
  assert.equal((await guest("about")).status, 404);
});

test("about: the owner first, then admins, without anyone banned", async () => {
  const { about, run, setting } = await aboutForum();
  setting("setting.site_description", "a small place");
  run("UPDATE users SET role = 'moderator' WHERE id = ?", BANNED);
  const { name, description, staff } = await about();
  assert.ok(name);
  assert.equal(description, "a small place");
  assert.deepEqual(staff, [{ id: 1, username: "Olu", role: "owner" }, { id: 2, username: "Mia", role: "admin" }]);
});

test("about counts what a guest could read, whoever asks", async () => {
  const f = await aboutForum();
  const old = NOW - 8 * DAY;
  f.post(10, ANN);
  f.post(11, ANN, { at: old });
  f.post(12, ANN, { visibility: "hidden" });
  f.post(13, BANNED);
  f.post(14, ANN);
  f.post(20, BOB, { parent: 10 });
  f.post(21, BOB, { parent: 20, at: old });
  f.post(22, BOB, { parent: 12 });
  f.post(23, BOB, { parent: 14 });
  f.post(24, BANNED, { parent: 10 });
  f.setting("unlisted.14", "1");
  f.switchOn("unlist");
  const stats = { topics: 2, topicsWeek: 1, replies: 2, repliesWeek: 1, members: 5 };
  assert.deepEqual((await f.about()).stats, stats);
  assert.deepEqual((await f.about(f.owner)).stats, stats);
});

// ---- legal -----------------------------------------------------------------

test("the four legal pages are there for everyone, even when the forum needs a sign-in", async () => {
  const { guest, setting } = await forum();
  setting("setting.login_required", true);
  for (const name of ["terms", "privacy", "copyright", "take-it-down"]) {
    const { status, body } = await guest(`legal/${name}`);
    assert.equal(status, 200, name);
    assert.match(body.updated, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(body.body.includes("itswempo@wempos-forum.com"), name);
    assert.doesNotMatch(body.body, /<[a-z]|undefined|\$\{/i, name);
  }
  for (const name of ["nope", "constructor", ""]) assert.equal((await guest(`legal/${name}`)).status, 404);
});

test("the copyright page says the agent isn't registered while the details are missing", async () => {
  const { guest } = await forum();
  const { body } = (await guest("legal/copyright")).body;
  assert.equal(body.includes("not filled in yet"), body.includes("isn't registered with the US Copyright Office yet"));
});
