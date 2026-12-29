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

// Letting new members in by hand (module "must-approve-users"), over HTTP.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ANN, BOB, NOW, forum, justBefore } from "./helpers/forum.js";

const joining = (username) => ({
  username, password: crypto.randomUUID() + "-Aa1", age: { birthYear: 1990, birthMonth: 1 }, consent: { country: "CA", agree: true },
});

async function setup() {
  const f = await forum();
  f.env.PASSWORD_PEPPER = crypto.randomUUID().repeat(2);
  f.switchOn("must-approve-users");
  const wait = (id, status = "pending", at = NOW) => f.run("INSERT INTO user_approvals (user_id, status, created_at) VALUES (?, ?, ?)", id, status, at);
  const decide = (id, what, who = f.admin) => who(`admin/member-approvals/${id}/${what}`, "POST", {});
  return { ...f, wait, decide };
}

test("with the module off, the queue isn't there", async () => {
  const { admin } = await forum();
  assert.equal((await admin("admin/member-approvals")).status, 404);
});

test("a new member waits, then gets in once approved", async () => {
  const f = await setup();
  const body = joining("Newbie");
  const held = await f.guest("auth/register", "POST", body);
  assert.deepEqual([held.status, held.body.approval, held.headers.get("Set-Cookie")], [202, "pending", null], JSON.stringify(held.body));
  const signIn = () => f.guest("auth/login", "POST", { username: "Newbie", password: body.password });
  assert.equal((await signIn()).status, 403);
  const { pending, rejected } = (await f.admin("admin/member-approvals")).body;
  assert.deepEqual([pending.map((row) => row.username), pending[0].decidedAt, rejected], [["Newbie"], null, []]);
  assert.deepEqual((await f.decide(pending[0].id, "approve")).body, { ok: true, id: pending[0].id, status: "approved" });
  assert.equal((await signIn()).status, 200);
  assert.deepEqual((await f.admin("admin/member-approvals")).body.pending, []);
});

test("rejecting signs them out and can be taken back", async () => {
  const f = await setup();
  f.wait(ANN);
  assert.equal((await f.decide(ANN, "reject")).status, 200);
  assert.equal((await f.ann("me/export")).status, 401);
  assert.equal(f.run("SELECT id FROM users WHERE id = ?", ANN).length, 1);
  assert.deepEqual((await f.admin("admin/member-approvals")).body.rejected.map((row) => row.id), [ANN]);
  assert.equal((await f.decide(ANN, "reject")).status, 404);
  assert.equal((await f.decide(ANN, "approve")).status, 200);
});

test("approved first, rejected a moment later: they stay in", async () => {
  const f = await setup();
  f.wait(ANN);
  justBefore(f.env, "UPDATE user_approvals", () => f.decide(ANN, "approve", f.owner));
  assert.equal((await f.decide(ANN, "reject")).status, 404);
  assert.equal((await f.ann("me/export")).status, 200);
});

test("the queue is oldest first and for staff only", async () => {
  const f = await setup();
  f.wait(ANN, "pending", NOW);
  f.wait(BOB, "pending", NOW - 60);
  assert.deepEqual((await f.owner("admin/member-approvals")).body.pending.map((row) => row.id), [BOB, ANN]);
  assert.equal((await f.bob("admin/member-approvals")).status, 403);
  assert.equal((await f.decide(ANN, "approve", f.bob)).status, 403);
});

test("addresses and methods that aren't there", async () => {
  const { admin } = await setup();
  const status = async (path, method = "POST") => (await admin("admin/member-approvals" + path, method, method === "POST" ? {} : undefined)).status;
  assert.deepEqual([await status(""), await status("/3/approve", "GET"), await status("/3/promote"), await status("/0/approve"), await status("/99/approve")], [405, 405, 404, 404, 404]);
});
