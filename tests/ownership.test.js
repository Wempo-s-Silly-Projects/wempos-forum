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

// One owner, always: handing the forum over, getting a lost owner account
// back, and the log of what staff did.
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { accountDeletionStatements } from "../api/core/account-deletion.js";
import { hashPassword } from "../api/core/passwords.js";
import { pruneStaffActions } from "../api/core/staff-log.js";
import { ADMIN, ANN, BOB, NOW, OWNER, forum, justBefore } from "./helpers/forum.js";

const PASSWORD = "correct horse battery";
const NEW_PASSWORD = "another long password";

async function setup() {
  const f = await forum();
  f.env.PASSWORD_PEPPER = "p".repeat(40);
  const { salt, hash, version } = await hashPassword(PASSWORD, f.env.PASSWORD_PEPPER);
  f.run("UPDATE users SET password_salt = ?, password_hash = ?, password_version = ?", salt, hash, version);
  const owners = () => f.run("SELECT id FROM users WHERE role = 'admin'").map(({ id }) => id);
  const role = (id) => f.run("SELECT role FROM users WHERE id = ?", id)[0].role;
  const offer = (username = "Mia", more = {}) => f.owner("ownership/offer", "POST", { username, currentPassword: PASSWORD, ...more });
  const accept = (asker = f.admin, currentPassword = PASSWORD) => asker("ownership/accept", "POST", { currentPassword });
  return { ...f, owners, role, offer, accept };
}

test("the owner hands the forum to an admin, who says yes", async () => {
  const { owner, admin, ann, offer, accept, owners, role, run } = await setup();
  assert.equal((await accept()).status, 404);
  assert.equal((await offer("Mia", { currentPassword: "wrong" })).status, 401);
  for (const name of ["Ann", "Olu", "nobody", null]) assert.equal((await offer(name)).status, 400, String(name));
  assert.equal((await admin("ownership/offer", "POST", { username: "Mia", currentPassword: PASSWORD })).status, 403);
  assert.equal((await offer(" mia ")).status, 201);

  assert.equal((await ann("ownership")).status, 403);
  for (const asker of [owner, admin]) assert.deepEqual((await asker("ownership")).body.offer.to, { id: ADMIN, username: "Mia" });
  assert.match(run("SELECT label FROM notifications WHERE user_id = ?", ADMIN)[0].label, /hand the forum over/);
  assert.equal((await accept(owner)).status, 404, "you can't accept your own offer");
  assert.equal((await accept(admin, "wrong")).status, 401);
  assert.deepEqual(owners(), [OWNER]);

  assert.deepEqual((await accept()).body, { role: "owner" });
  assert.deepEqual([owners(), role(OWNER)], [[ADMIN], "moderator"]);
  assert.match(run("SELECT label FROM notifications WHERE user_id = ?", OWNER)[0].label, /you're an admin/);
  assert.equal((await owner("admin/actions")).status, 403, "the old owner lost it at once");
  assert.equal((await admin("ownership")).body.offer, null);

  // And back again, so both orders of the two accounts are covered.
  assert.equal((await admin("ownership/offer", "POST", { username: "Olu", currentPassword: PASSWORD })).status, 201);
  assert.equal((await accept(owner)).status, 200);
  assert.deepEqual([owners(), role(ADMIN)], [[OWNER], "moderator"]);
});

test("an offer can be taken back, turned down, or run out", async () => {
  const { owner, admin, offer, accept, owners, run } = await setup();
  const cancel = (asker) => asker("ownership/cancel", "POST", {});
  for (const asker of [owner, admin]) {
    await offer();
    assert.equal((await cancel(asker)).status, 200);
    assert.equal((await cancel(asker)).status, 404);
    assert.equal((await accept()).status, 404);
  }
  await offer();
  run("UPDATE ownership_offers SET expires_at = ?", NOW - 1);
  assert.equal((await accept()).status, 404);
  assert.deepEqual(owners(), [OWNER]);
});

test("an offer ends when the owner secures their account or the admin steps down", async () => {
  const { run, owner, offer, accept, owners } = await setup();
  const endings = [
    () => owner("me/sessions/sign-out-others", "POST", {}),
    () => owner(`admin/users/${ADMIN}/demote`, "POST", {}),
    () => owner("me/password", "PATCH", { currentPassword: PASSWORD, newPassword: NEW_PASSWORD }),
  ];
  for (const end of endings) {
    assert.equal((await offer()).status, 201);
    assert.equal((await end()).status, 200);
    run("UPDATE users SET role = 'moderator' WHERE id = ?", ADMIN);
    assert.equal((await accept()).status, 404);
  }
  assert.deepEqual(owners(), [OWNER]);
});

test("the owner can't delete their account before handing the forum over", async () => {
  const { owner, admin, offer, accept, owners, run } = await setup();
  const refused = await owner("me/delete", "POST", { currentPassword: PASSWORD });
  assert.deepEqual([refused.status, refused.body.code, owners()], [409, "owner_must_stay", [OWNER]]);
  assert.equal(run("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?", OWNER)[0].n, 1, "nothing was erased");
  await offer();
  await accept();
  assert.equal((await owner("me/delete", "POST", { currentPassword: PASSWORD })).status, 200);
  assert.equal((await admin("ownership")).status, 200);
});

// Beta ran 0260, which made the same tables and had the database refuse as well.
test("a database that already had 0260 takes 0261 too, and the owner still stays", async () => {
  const { env, owner, owners, run } = await setup();
  env.FORUM_DB.database.exec(`CREATE TRIGGER owner_must_stay BEFORE DELETE ON users WHEN OLD.role = 'admin'
    BEGIN SELECT RAISE(ABORT, 'owner_must_stay'); END`);
  env.FORUM_DB.database.exec(readFileSync(new URL("../migrations/0261_owner_tools.sql", import.meta.url), "utf8"));
  const refused = await owner("me/delete", "POST", { currentPassword: PASSWORD });
  assert.deepEqual([refused.status, refused.body.code, owners()], [409, "owner_must_stay", [OWNER]]);
  await env.FORUM_DB.batch(accountDeletionStatements(env.FORUM_DB, ANN, { at: NOW }));
  assert.equal(run("SELECT COUNT(*) AS n FROM users WHERE id = ?", ANN)[0].n, 0);
});

test("every way to erase an account refuses the owner's, and undoes what came before it", async () => {
  const { env, owners, run } = await setup();
  const before = run("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?", OWNER)[0].n;
  const erase = env.FORUM_DB.batch([
    env.FORUM_DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(OWNER),
    ...accountDeletionStatements(env.FORUM_DB, OWNER, { at: NOW, mark: { reason: "account-delete", byId: OWNER } }),
  ]);
  await assert.rejects(erase, /owner_must_stay/);
  assert.deepEqual(owners(), [OWNER]);
  assert.equal(run("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?", OWNER)[0].n, before);
});

test("whatever changes while someone accepts, there is still one owner", async () => {
  const changes = [
    "UPDATE users SET totp_enabled = 0 WHERE id = 2", "UPDATE users SET role = 'member' WHERE id = 2",
    "INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (2, 'x', 1, 1)", "DELETE FROM ownership_offers",
  ];
  for (const change of changes) {
    const { env, offer, accept, owners, run } = await setup();
    await offer();
    justBefore(env, "ownership_offers", async () => run(change));
    assert.equal((await accept()).status, 409, change);
    assert.deepEqual(owners(), [OWNER], change);
    assert.equal(run("SELECT COUNT(*) AS n FROM notifications WHERE user_id = 1")[0].n, 0);
  }
});

// ---- getting back in -------------------------------------------------------------

async function lost() {
  const f = await setup();
  const key = randomBytes(24).toString("hex");
  const recover = (more = {}) => f.guest("auth/owner-recovery", "POST", { key, username: "Olu", password: NEW_PASSWORD, ...more });
  const logIn = (password) => f.guest("auth/login", "POST", { username: "Olu", password });
  return { ...f, key, recover, logIn };
}

test("owner recovery doesn't exist without a key on the server", async () => {
  const { env, recover } = await lost();
  assert.equal((await recover()).status, 404);
  env.OWNER_RECOVERY_KEY = "too short";
  assert.equal((await recover({ key: "too short" })).status, 404);
});

test("owner recovery sets a new password, closes every other way in, and works once", async () => {
  const { env, key, recover, logIn, owner, owners, role, run } = await lost();
  env.OWNER_RECOVERY_KEY = key;
  assert.equal((await recover({ key: key + "x" })).status, 403);
  assert.equal((await recover({ password: "short" })).status, 400);
  assert.equal((await recover({ username: "nobody" })).status, 404);
  assert.equal(run("SELECT COUNT(*) AS n FROM used_recovery_keys")[0].n, 0, "a mistake doesn't spend the key");

  // Somebody took the account over: made Bob the owner, banned Olu, left keys behind.
  run("UPDATE users SET role = 'member', totp_enabled = 1, totp_secret = 'theirs' WHERE id = ?", OWNER);
  run("UPDATE users SET role = 'admin' WHERE id = ?", BOB);
  run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', ?, 1)", OWNER, BOB);
  run("INSERT INTO account_emails VALUES (?, 'them@example.com', 'v', 1, 1)", OWNER);
  run("INSERT INTO api_keys (user_id, name, token_hash, token_prefix, scopes, created_at) VALUES (?, 'n', 'h', 'p', '', 1), (?, 'n', 'h2', 'p', '', 1)", OWNER, ANN);

  assert.deepEqual((await recover()).body, { recovered: true, username: "Olu" });
  assert.deepEqual([owners(), role(BOB), role(ADMIN)], [[OWNER], "member", "moderator"]);
  assert.equal((await owner("me/security")).status, 401, "old sessions are gone");
  assert.equal(run("SELECT COUNT(*) AS n FROM account_emails")[0].n, 0);
  assert.deepEqual(run("SELECT user_id FROM api_keys").map((row) => row.user_id), [ANN]);
  assert.equal((await recover({ password: "yet another password" })).status, 409);
  assert.equal((await logIn(PASSWORD)).status, 401);
  assert.equal((await logIn(NEW_PASSWORD)).body.user.role, "owner");
});

test("two recoveries at once: one wins, and its password is the one", async () => {
  const { env, key, recover, logIn } = await lost();
  env.OWNER_RECOVERY_KEY = key;
  justBefore(env, "used_recovery_keys", () => recover({ password: "the first password" }));
  assert.equal((await recover()).status, 409);
  assert.equal((await logIn("the first password")).status, 200);
});

// ---- the log ---------------------------------------------------------------------

test("what staff change is logged, what they type and what fails isn't", async () => {
  const { owner, admin, ann, post, run, switchOn } = await setup();
  switchOn("discourse-solved");
  post(10, BOB, { board: "help" });
  post(11, ADMIN);
  const log = () => run("SELECT actor_id, method, path FROM staff_actions ORDER BY id").map((row) => Object.values(row));
  await admin(`admin/members/${BOB}/notes`, "POST", { body: "private words" });
  await admin(`admin/members/${BOB}/notes`, "POST", { body: "" });
  await admin(`admin/members/${BOB}/notes`);
  await admin(`admin/users/${BOB}/promote`, "POST", {});
  await ann(`admin/members/${BOB}/notes`, "POST", { body: "hi" });
  await ann("posts", "POST", { body: "hi" });
  await owner(`admin/users/${BOB}/promote?why=x`, "POST", { reason: "helpful" });
  assert.deepEqual(log(), [[ADMIN, "POST", `/api/admin/members/${BOB}/notes`], [OWNER, "POST", `/api/admin/users/${BOB}/promote`]]);

  // Somebody else's post through a member route: 2FA first, and the log says which post.
  run("UPDATE users SET totp_enabled = 0 WHERE id = ?", ADMIN);
  assert.equal((await admin("solved?post=10", "PUT", { replyId: 11 })).body.code, "staff_2fa_required");
  run("UPDATE users SET totp_enabled = 1 WHERE id = ?", ADMIN);
  run("UPDATE posts SET parent_id = 10 WHERE id = 11");
  assert.equal((await admin("solved?post=10&note=x", "PUT", { replyId: 11 })).status, 200);
  assert.deepEqual(log().at(-1), [ADMIN, "PUT", "/api/solved?post=10"]);
  run("DELETE FROM staff_actions WHERE path LIKE '%post=%'");

  assert.equal((await admin("admin/actions")).status, 403);
  assert.equal((await owner("admin/actions?before=x")).status, 400);
  const { actions, nextBefore } = (await owner("admin/actions")).body;
  assert.deepEqual([actions.map(({ actor }) => actor.username), actions[1].actor.role, nextBefore], [["Olu", "Mia"], "admin", null]);
  assert.doesNotMatch(JSON.stringify(actions), /private words|helpful/);

  run("DROP TABLE staff_actions");
  assert.equal((await admin(`admin/members/${BOB}/notes`, "POST", { body: "still works" })).status, 201, "a log that can't be written doesn't stop anyone");
});

test("the log goes back a page at a time and forgets after a year", async () => {
  const { env, owner, run } = await setup();
  for (let id = 1; id <= 101; id++) run("INSERT INTO staff_actions (actor_id, method, path, created_at) VALUES (?, 'POST', '/x', ?)", id === 101 ? null : ADMIN, id === 1 ? 1 : NOW);
  const first = (await owner("admin/actions")).body;
  assert.deepEqual([first.actions.length, first.actions[0].actor, first.nextBefore], [100, null, 2]);
  assert.deepEqual((await owner("admin/actions?before=2")).body.actions.map(({ id }) => id), [1]);
  await pruneStaffActions(env);
  assert.equal(run("SELECT COUNT(*) AS n FROM staff_actions")[0].n, 100);
});
