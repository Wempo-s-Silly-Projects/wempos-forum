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

// Reports, moderation cases, appeals and bans, over HTTP.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hashPassword } from "../api/core/passwords.js";
import { ANN, BANNED, BOB, NOW, OWNER, forum, justBefore } from "./helpers/forum.js";

const WHY = { reason: "it was spam" };
const spam = (contentKind, contentId, more = {}) => ({ reason: "spam", severity: "light", ...(contentKind ? { contentKind, contentId } : {}), ...more });
const caseAgainst = (username, outcome, infractions, more = {}) => ({ username, outcome, infractions, staffNote: "why not", ...more });

async function opened(asker, body) {
  const reply = await asker("admin/cases", "POST", body);
  assert.equal(reply.status, 201, JSON.stringify(reply.body));
  return reply.body.case;
}

async function setup() {
  const f = await forum();
  f.run("UPDATE users SET created_at = created_at - 200000");
  f.post(10, BOB);
  f.post(11, ANN);
  f.post(12, BOB, { parent: 11, at: NOW - 50 });
  const one = (sql, ...binds) => Object.values(f.run(sql, ...binds)[0] ?? {})[0];
  return { ...f, one, visibility: (id) => one("SELECT visibility FROM posts WHERE id = ?", id) };
}

// ---- reports --------------------------------------------------------------------

test("a report lands in the queue once per member, and not for your own post", async () => {
  const { ann, bob, admin, guest } = await setup();
  assert.equal((await ann("posts/10/reports", "POST", WHY)).status, 201);
  assert.equal((await ann("posts/10/reports", "POST", WHY)).body.code, "report_duplicate");
  assert.equal((await bob("posts/10/reports", "POST", WHY)).body.code, "report_own_post");
  assert.equal((await guest("posts/10/reports", "POST", WHY)).status, 401);
  assert.equal((await ann("posts/99/reports", "POST", WHY)).status, 404);
  assert.equal((await ann("admin/reports")).status, 403);
  const { reports } = (await admin("admin/reports")).body;
  assert.equal(reports.length, 1);
  assert.deepEqual([reports[0].reason, reports[0].reporter.username, reports[0].post.author.username, reports[0].claim], ["it was spam", "Ann", "Bob", null]);
});

test("hiding a reported reply takes its thread back to where it was, and the hold is the admin's", async () => {
  const { ann, admin, run, one, visibility } = await setup();
  run("UPDATE posts SET last_activity_at = ? WHERE id = 11", NOW - 50);
  await ann("posts/12/reports", "POST", WHY);
  assert.equal((await admin("admin/reports/1/resolve", "POST", { action: "explode" })).status, 400);
  assert.equal((await admin("admin/reports/1/resolve", "POST", { action: "hide_post" })).status, 200);
  assert.equal(visibility(12), "hidden");
  assert.equal(one("SELECT last_activity_at FROM posts WHERE id = 11"), NOW - 1000 + 11);
  assert.deepEqual(run("SELECT holder_kind, holder_id FROM mod_holds").map((row) => ({ ...row })), [{ holder_kind: "staff", holder_id: 2 }]);
  assert.equal((await admin("admin/reports/1/resolve", "POST", { action: "dismiss" })).status, 404);
});

test("two admins who decide a report at once: one wins, and the other changes nothing", async () => {
  const { ann, admin, owner, one, visibility } = await setup();
  await ann("posts/10/reports", "POST", WHY);
  const replies = await Promise.all([admin("admin/reports/1/resolve", "POST", { action: "dismiss" }), owner("admin/reports/1/resolve", "POST", { action: "hide_post" })]);
  assert.equal(replies.filter(({ status }) => status === 200).length, 1);
  const status = one("SELECT status FROM reports");
  assert.equal(visibility(10), status === "dismissed" ? "public" : "hidden");
  assert.equal(one("SELECT COUNT(*) FROM mod_holds"), status === "dismissed" ? 0 : 1);
});

test("claims: one admin at a time, and the setting can make them a must or switch them off", async () => {
  const { ann, admin, owner, setting } = await setup();
  await ann("posts/10/reports", "POST", WHY);
  setting("setting.reviewable_claiming", "required");
  assert.equal((await admin("admin/reports/1/resolve", "POST", { action: "dismiss" })).status, 409);
  assert.equal((await admin("admin/reports/1/claim", "POST")).status, 200);
  assert.equal((await admin("admin/reports/1/claim", "POST")).status, 200, "claiming twice is fine");
  assert.equal((await owner("admin/reports/1/claim", "POST")).status, 409);
  assert.equal((await owner("admin/reports/1/claim", "PUT")).status, 405);
  assert.equal((await admin("admin/reports")).body.reports[0].claim.username, "Mia");
  setting("setting.reviewable_claiming", "disabled");
  assert.equal((await owner("admin/reports/1/claim", "DELETE")).status, 200);
  assert.equal((await owner("admin/reports/1/claim", "DELETE")).status, 409);
  assert.equal((await owner("admin/reports/1/claim", "POST")).status, 409);
  assert.equal((await owner("admin/reports/1/resolve", "POST", { action: "dismiss" })).status, 200);
});

test("enough reports hide a post by themselves until the last one is dismissed", async () => {
  const { ann, admin, blocked, switchOn, setting, run, one, visibility } = await setup();
  switchOn("hide-post-sensitivity");
  setting("setting.hide_post_sensitivity", "high");
  await ann("posts/10/reports", "POST", WHY);
  assert.equal(visibility(10), "public");
  run("UPDATE users SET created_at = ? WHERE id = 6", NOW);
  await blocked("posts/10/reports", "POST", WHY);
  assert.equal(visibility(10), "public", "a brand new account doesn't count");
  run("UPDATE users SET created_at = 1 WHERE id = 6");
  run("DELETE FROM reports WHERE reporter_id = 6");
  await blocked("posts/10/reports", "POST", WHY);
  assert.equal(visibility(10), "hidden");
  assert.equal(one("SELECT label FROM notifications WHERE user_id = ?", BOB), "flags:hidden");
  const ids = run("SELECT id FROM reports ORDER BY id").map(({ id }) => id);
  await admin(`admin/reports/${ids[0]}/resolve`, "POST", { action: "dismiss" });
  assert.equal(visibility(10), "hidden");
  await admin(`admin/reports/${ids[1]}/resolve`, "POST", { action: "dismiss" });
  assert.equal(visibility(10), "public");
});

test("illegal-content reports come first, and both sides hear what was decided", async () => {
  const { ann, blocked, bob, admin, switchOn, run } = await setup();
  switchOn("dsa-reporting");
  await blocked("posts/10/reports", "POST", WHY);
  assert.equal((await ann("posts/10/reports", "POST", { ...WHY, illegal: { law: "UK" } })).status, 400);
  assert.equal((await ann("posts/10/reports", "POST", { ...WHY, illegal: { law: " UK \n law ", goodFaith: true } })).status, 201);
  const [first] = (await admin("admin/reports")).body.reports;
  assert.deepEqual(first.illegal, { law: "UK law" });
  await admin(`admin/reports/${first.id}/resolve`, "POST", { action: "hide_post" });
  assert.deepEqual(run("SELECT user_id, label FROM notifications ORDER BY id").map(({ user_id: id, label }) => [id, label]),
    [[ANN, "dsa:received"], [ANN, "dsa:actioned"], [BOB, "dsa:hidden:10:"]]);
  // A row saved with more behind it reads the same.
  run("UPDATE notifications SET label = 'dsa:hidden:10:UK law' WHERE user_id = ?", BOB);
  assert.deepEqual((await bob("me/notifications")).body.notifications.map(({ label }) => label), ["dsa:hidden:10:"]);
  const [listed] = (await admin("admin/dsa-reports")).body.reports;
  assert.deepEqual([listed.postId, listed.decision, listed.decidedBy], [10, "action_taken", "Mia"]);
});

// ---- cases ----------------------------------------------------------------------

test("a removal hides the post, and overturning it brings back just that", async () => {
  const { ann, admin, owner, bob, one, visibility } = await setup();
  await ann("posts/10/reports", "POST", WHY);
  const made = await opened(admin, caseAgainst("bob", "removal", [spam("post", 10)]));
  assert.deepEqual([made.points, made.removedContent, made.infractions[0].snapshot, made.effects[0].kind], [1, true, "post 10", "hide_post"]);
  assert.equal(visibility(10), "hidden");
  assert.equal(one("SELECT status FROM reports"), "actioned");
  const mine = (await bob("me/cases")).body;
  assert.deepEqual([mine.notices, mine.blockingWarning], [[made.id], null]);
  assert.equal("staffNote" in mine.cases[0] || "events" in mine.cases[0], false);
  // Nobody lets go of a case's hold from the hidden list.
  assert.equal((await admin("admin/posts/unhide", "POST", { ids: [10], release: [1], reason: "please" })).status, 409);
  assert.equal((await admin(`admin/cases/${made.id}/overturn`, "POST", { reason: "my mistake" })).status, 403, "not by the one who made it");
  const undone = await owner(`admin/cases/${made.id}/overturn`, "POST", { reason: "my mistake" });
  assert.deepEqual([undone.status, undone.body.skipped, undone.body.case.status], [200, [], "overturned"]);
  assert.equal(visibility(10), "public");
  assert.equal((await owner(`admin/cases/${made.id}/overturn`, "POST", { reason: "again" })).status, 409);
});

test("overturning leaves what someone else holds or what changed since", async () => {
  const { admin, owner, run, visibility } = await setup();
  const made = await opened(admin, caseAgainst("bob", "removal", [spam("post", 10), spam("reply", 12)]));
  run("INSERT INTO mod_holds (target_kind, target_id, holder_kind, holder_id, created_at) VALUES ('post', 10, 'staff', 1, 1)");
  run("UPDATE posts SET edited_at = 5 WHERE id = 12");
  const { skipped } = (await owner(`admin/cases/${made.id}/overturn`, "POST", { reason: "x" })).body;
  assert.deepEqual(skipped.map(({ targetId, reason }) => [targetId, reason]), [[10, "held_by_other"], [12, "changed_since"]]);
  assert.deepEqual([visibility(10), visibility(12)], ["hidden", "hidden"]);
});

test("profile fields come back, deleted messages don't", async () => {
  const { admin, owner, run, one } = await setup();
  run("UPDATE users SET bio = 'rude' WHERE id = ?", BOB);
  run("INSERT INTO user_status (user_id, text, emoji, updated_at) VALUES (?, 'ruder', '', 1)", BOB);
  run("INSERT INTO chat_messages (user_id, created_at, body) VALUES (?, 1, 'rudest')", BOB);
  const made = await opened(admin, caseAgainst("bob", "warning",
    [spam("profile", BOB, { field: "bio" }), spam("profile", BOB, { field: "status" }), spam("lobby", 1)], { removeContent: true }));
  assert.deepEqual([one("SELECT bio FROM users WHERE id = ?", BOB), one("SELECT COUNT(*) FROM user_status"), one("SELECT COUNT(*) FROM chat_messages")], ["", 0, 0]);
  const { skipped } = (await owner(`admin/cases/${made.id}/overturn`, "POST", { reason: "x" })).body;
  assert.deepEqual(skipped, [{ kind: "remove_message", targetId: 1, reason: "not_restorable" }]);
  assert.deepEqual([one("SELECT bio FROM users WHERE id = ?", BOB), one("SELECT text FROM user_status")], ["rude", "ruder"]);
});

test("a private message can only be attached from a reported conversation", async () => {
  const { admin, run } = await setup();
  run("INSERT INTO dm_threads (user_a, user_b, created_at) VALUES (?, ?, 1)", ANN, BOB);
  run("INSERT INTO dm_messages (thread_id, user_id, created_at, body) VALUES (1, ?, 1, 'psst')", BOB);
  const body = caseAgainst("bob", "warning", [spam("dm", 1)]);
  assert.equal((await admin("admin/cases", "POST", body)).status, 404);
  run("INSERT INTO dm_reports (thread_id, reporter_id, reason, created_at) VALUES (1, ?, 'r', 1)", ANN);
  assert.equal((await opened(admin, body)).infractions[0].snapshot, "psst");
});

test("who and what a case can't be about", async () => {
  const { admin, owner, ann } = await setup();
  const status = async (asker, body) => (await asker("admin/cases", "POST", body)).status;
  assert.equal(await status(ann, caseAgainst("bob", "warning", [spam()])), 403);
  assert.equal(await status(owner, caseAgainst("mia", "warning", [spam()])), 403);
  assert.equal(await status(admin, caseAgainst("nobody", "warning", [spam()])), 404);
  assert.equal(await status(admin, caseAgainst("bob", "removal", [spam()])), 400);
  assert.equal(await status(admin, caseAgainst("bob", "removal", [spam("post", 11)])), 404, "Ann's post");
  assert.equal(await status(admin, caseAgainst("bob", "ban", [spam()], { hours: 0 })), 400);
  assert.equal(await status(admin, caseAgainst("bob", "ban", [spam()], { hours: 24, ipBan: true })), 403, "networks are the owner's");
  assert.equal(await status(admin, caseAgainst("bob", "ban", [spam()], { hours: 24, staffNote: "" })), 400, "not the suggestion, and no note");
  assert.equal((await admin("admin/cases", "DELETE")).status, 405);
});

test("a ban signs them out, takes every network they used, and one overturn gives it all back", async () => {
  const { owner, bob, run, one } = await setup();
  for (const ip of ["net-a", "net-b", "net-c"]) run("INSERT INTO known_ips VALUES (?, ?, 1)", ip, BOB);
  const made = await opened(owner, caseAgainst("bob", "ban", [spam()], { hours: 24, ipBan: true, moderatorNote: "take a day off" }));
  const banId = one("SELECT id FROM bans WHERE user_id = ?", BOB);
  assert.deepEqual(run("SELECT ip_hash, ban_id FROM banned_ips WHERE ip_hash LIKE 'net-%' ORDER BY ip_hash").map((row) => [row.ip_hash, row.ban_id]), [["net-a", banId], ["net-b", banId], ["net-c", banId]]);
  assert.equal(one("SELECT reason FROM bans WHERE id = ?", banId), "take a day off");
  assert.equal((await bob("me/cases")).status, 401);
  assert.equal((await owner("admin/cases", "POST", caseAgainst("bob", "permanent_ban", [spam()]))).status, 409);
  await owner(`admin/cases/${made.id}/overturn`, "POST", { reason: "ok" });
  assert.deepEqual([one("SELECT COUNT(*) FROM banned_ips"), one("SELECT revoked_at IS NOT NULL FROM bans WHERE id = ?", banId)], [0, 1]);
});

test("two bans at once make one case, and nothing of the other stays behind", async () => {
  const { owner, admin, one } = await setup();
  const body = caseAgainst("bob", "ban", [spam("post", 10)], { hours: 24, removeContent: true });
  const replies = await Promise.all([owner("admin/cases", "POST", body), admin("admin/cases", "POST", body)]);
  assert.deepEqual(replies.map(({ status }) => status).sort(), [201, 409]);
  for (const table of ["mod_cases", "mod_infractions", "mod_holds", "mod_case_events"]) assert.equal(one(`SELECT COUNT(*) FROM ${table}`), 1, table);
  assert.equal(one("SELECT COUNT(*) FROM bans WHERE user_id = ?", BOB), 1);
});

test("points add up to a suggestion", async () => {
  const { admin } = await setup();
  await opened(admin, caseAgainst("bob", "warning", [spam(null, null, { severity: "severe" })]));
  const { body } = await admin("admin/cases", "POST", caseAgainst("bob", "warning", [spam()]));
  assert.deepEqual(body.suggestion, { outcome: "ban", hours: 168 });
  const history = (await admin("admin/users/4/moderation")).body;
  assert.deepEqual([history.activePoints, history.cases.length], [7, 2]);
  assert.deepEqual((await admin("admin/moderation/member?username=BOB")).body, history);
});

test("changing a case: a warning becomes a ban, then a warning again that has to be read", async (t) => {
  // A second ticking over between two readings would make the ban look one short.
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const { admin, bob, run, one } = await setup();
  const made = await opened(admin, caseAgainst("bob", "warning", [spam()]));
  assert.equal((await bob("me/cases")).body.blockingWarning, made.id);
  assert.equal((await bob(`me/cases/${made.id}/acknowledge`, "POST")).status, 200);
  assert.equal((await bob("me/cases")).body.blockingWarning, null);
  const amend = (body) => admin(`admin/cases/${made.id}/amend`, "POST", { reason: "hm", ...body });
  assert.equal((await amend({ outcome: "ban" })).status, 400, "how long?");
  assert.equal((await amend({ outcome: "ban", hours: 48 })).status, 200);
  assert.equal(one("SELECT expires_at - created_at FROM bans WHERE user_id = ?", BOB), 48 * 3600);
  assert.equal((await amend({ outcome: "removal" })).status, 400);
  const back = (await amend({ outcome: "warning" })).body.case;
  assert.deepEqual([back.outcome, back.acknowledgedAt, back.effects[0].reverted], ["warning", null, true]);
  assert.equal(run("SELECT 1 FROM bans WHERE user_id = ? AND revoked_at IS NULL", BOB).length, 0);
  assert.deepEqual((await admin("admin/case-events")).body.events.map(({ action }) => action), ["amend", "amend", "acknowledge", "open"]);
});

test("a case that waits for review is put in force by confirming it", async () => {
  const { admin, run, one } = await setup();
  run("INSERT INTO mod_cases (public_id, user_id, source, outcome, status, suggested_hours, created_at) VALUES ('00000000AA', ?, 'automod', 'ban', 'pending_review', 48, ?)", BOB, NOW);
  run("INSERT INTO mod_infractions (case_id, reason, severity, points) VALUES (1, 'spam', 'light', 1)");
  assert.equal((await admin("admin/cases")).body.cases[0].suggestedHours, 48);
  assert.equal((await admin("admin/cases/00000000AA/amend", "POST", WHY)).status, 409);
  assert.equal((await admin("admin/cases/00000000AA/confirm", "POST", WHY)).body.case.status, "active");
  assert.equal(one("SELECT reason FROM bans WHERE user_id = ?", BOB), "AutoMod: spam");
  assert.equal((await admin("admin/cases/00000000AA/confirm", "POST", WHY)).status, 409);
});

test("notes can be changed, and someone else's case looks like none", async () => {
  const { admin, ann, bob } = await setup();
  const made = await opened(admin, caseAgainst("bob", "warning", [spam()]));
  const { body } = await admin(`admin/cases/${made.id}/notes`, "PATCH", { moderatorNote: "be nice" });
  assert.deepEqual([body.case.moderatorNote, body.case.staffNote], ["be nice", "why not"]);
  for (const action of ["acknowledge", "seen", "appeal"]) assert.equal((await ann(`me/cases/${made.id}/${action}`, "POST", { body: "x" })).status, 404);
  assert.equal((await bob(`me/cases/${made.id}/seen`, "POST")).status, 200);
});

// ---- appeals and bans -------------------------------------------------------------

async function withPassword(f) {
  f.env.PASSWORD_PEPPER = "p".repeat(40);
  const { salt, hash } = await hashPassword("correct horse battery", f.env.PASSWORD_PEPPER);
  f.run("UPDATE users SET password_salt = ?, password_hash = ?", salt, hash);
  return (username, more = {}) => f.guest("appeals", "POST", { username, password: "correct horse battery", body: "sorry!", ...more });
}

test("appealing from the ban screen: only for who can sign in, and once", async () => {
  const f = await setup();
  const appeal = await withPassword(f);
  const refused = await appeal("ban", { password: "wrong" });
  assert.equal(refused.status, 401);
  for (const name of ["ann", "nobody"]) assert.deepEqual((await appeal(name)).body, refused.body, "not banned, or not there: the same answer");
  f.run("UPDATE users SET totp_enabled = 1, totp_secret = 'JBSWY3DPEHPK3PXP' WHERE id = ?", BANNED);
  assert.equal((await appeal("ban")).body.totpRequired, true);
  f.run("UPDATE users SET totp_enabled = 0 WHERE id = ?", BANNED);
  assert.equal((await appeal("ban")).status, 201);
  assert.match((await appeal("ban")).body.error, /already waiting/);
  assert.equal((await f.admin("admin/appeals/1/deny", "POST")).status, 200);
  assert.match((await appeal("ban")).body.error, /already appealed/);
});

test("approving an appeal lifts the ban, and a second decision changes nothing", async () => {
  const f = await setup();
  await (await withPassword(f))("ban");
  const replies = await Promise.all([f.admin("admin/appeals/1/deny", "POST"), f.owner("admin/appeals/1/approve", "POST")]);
  assert.deepEqual(replies.map(({ status }) => status).sort(), [200, 409]);
  const approved = f.one("SELECT status FROM appeals") === "approved";
  assert.equal(f.one("SELECT revoked_at IS NOT NULL FROM bans WHERE user_id = ?", BANNED), approved ? 1 : 0);
  assert.equal(f.one("SELECT COUNT(*) FROM notifications"), 1);
  assert.equal((await f.owner("admin/appeals/1/approve", "POST")).status, 409);
  assert.equal(f.one("SELECT COUNT(*) FROM notifications"), 1);
});

test("a member appeals a case, and approving it overturns the case", async () => {
  const { admin, bob, one, visibility } = await setup();
  const made = await opened(admin, caseAgainst("bob", "removal", [spam("post", 10)]));
  assert.equal((await bob(`me/cases/${made.id}/appeal`, "POST", { body: "it wasn't" })).status, 201);
  assert.equal((await bob(`me/cases/${made.id}/appeal`, "POST", { body: "it wasn't" })).status, 409);
  const [waiting] = (await admin("admin/appeals")).body.appeals;
  assert.deepEqual([waiting.kind, waiting.caseId, waiting.caseOutcome], ["case", made.id, "removal"]);
  assert.deepEqual((await admin(`admin/appeals/${waiting.id}/approve`, "POST")).body, { approved: true, id: 1, caseId: made.id, skipped: [] });
  assert.equal(visibility(10), "public");
  assert.equal(one("SELECT status FROM appeals"), "approved");
});

test("bans by hand", async () => {
  const { admin, owner, run, one } = await setup();
  const ban = (id, body, asker = admin) => asker(`admin/users/${id}/bans`, "POST", { ...WHY, ...body });
  assert.equal((await ban(OWNER)).status, 403);
  assert.equal((await ban(2, {}, owner)).status, 403, "admins get demoted first");
  assert.equal((await ban(BOB, { expiresAt: NOW + 5 })).status, 400);
  assert.equal((await ban(BOB, { ipBan: true })).status, 403);
  assert.equal((await ban(BOB, { expiresAt: NOW + 9000 })).status, 201);
  assert.equal((await ban(BOB)).status, 409);
  assert.equal((await admin("admin/bans")).body.bans.length, 2);
  assert.equal((await admin(`admin/users/${BOB}/bans`, "DELETE", WHY)).status, 200);
  assert.equal((await admin(`admin/users/${BOB}/bans`, "DELETE", WHY)).status, 404);
  // An expired ban makes room for a new one.
  run("INSERT INTO bans (user_id, reason, created_at, expires_at) VALUES (?, 'old', 1, 2)", BOB);
  assert.equal((await ban(BOB)).status, 201);
  assert.equal(one("SELECT revocation_reason FROM bans WHERE reason = 'old'"), "Expired automatically");
});

test("lifting a case's ban overturns the case", async () => {
  const { admin, one } = await setup();
  const made = await opened(admin, caseAgainst("bob", "ban", [spam()], { hours: 24 }));
  assert.deepEqual((await admin(`admin/users/${BOB}/bans`, "DELETE", WHY)).body, { ok: true, caseId: made.id });
  assert.equal(one("SELECT status FROM mod_cases"), "overturned");
});

// ---- two admins at the same moment ------------------------------------------------

const OVERTURNING = "SET status = 'overturned'";
const statusOf = async (reply) => (await reply).status;

test("overturning a case that was just changed to a ban is refused, so no ban is left behind", async () => {
  const { env, admin, owner, one } = await setup();
  const { id } = await opened(admin, caseAgainst("bob", "warning", [spam()]));
  justBefore(env, OVERTURNING, async () => {
    assert.equal(await statusOf(owner(`admin/cases/${id}/amend`, "POST", { reason: "worse", outcome: "permanent_ban" })), 200);
  });
  assert.equal(await statusOf(owner(`admin/cases/${id}/overturn`, "POST", { reason: "sorry" })), 409);
  assert.equal(one("SELECT status FROM mod_cases"), "active");
  assert.equal(await statusOf(owner(`admin/cases/${id}/overturn`, "POST", { reason: "sorry" })), 200);
  assert.equal(one("SELECT COUNT(*) FROM bans WHERE user_id = ? AND revoked_at IS NULL", BOB), 0);
});

test("changing a case to a ban is refused when someone just banned them by hand", async () => {
  const { env, admin, owner, one } = await setup();
  const { id } = await opened(admin, caseAgainst("bob", "warning", [spam()]));
  justBefore(env, "SET outcome = ?", async () => {
    assert.equal(await statusOf(owner(`admin/users/${BOB}/bans`, "POST", { reason: "enough" })), 201);
  });
  assert.equal(await statusOf(admin(`admin/cases/${id}/amend`, "POST", { reason: "worse", outcome: "ban", hours: 24 })), 409);
  assert.equal(one("SELECT outcome FROM mod_cases"), "warning");
  assert.equal(one("SELECT COUNT(*) FROM bans WHERE user_id = ?", BOB), 1);
});

test("an appeal that was just denied can't be approved too", async () => {
  const { env, admin, owner, bob, one, visibility } = await setup();
  const { id } = await opened(admin, caseAgainst("bob", "removal", [spam("post", 10)]));
  await bob(`me/cases/${id}/appeal`, "POST", { body: "please" });
  justBefore(env, OVERTURNING, async () => assert.equal(await statusOf(admin("admin/appeals/1/deny", "POST")), 200));
  assert.equal(await statusOf(owner("admin/appeals/1/approve", "POST")), 409);
  assert.deepEqual([one("SELECT status FROM appeals"), one("SELECT status FROM mod_cases"), visibility(10)], ["denied", "active", "hidden"]);
});

test("two cases about the same things, overturned at once, bring them back", async () => {
  const { env, admin, owner, run, one, visibility } = await setup();
  run("UPDATE users SET bio = 'rude' WHERE id = ?", BOB);
  run("INSERT INTO user_status (user_id, text, emoji, updated_at) VALUES (?, 'ruder', '', 1)", BOB);
  const about = caseAgainst("bob", "warning", [spam("post", 10), spam("profile", BOB, { field: "bio" }), spam("profile", BOB, { field: "status" })], { removeContent: true });
  let second;
  justBefore(env, "INTO mod_cases", async () => { second = await opened(owner, about); });
  const first = await opened(admin, about);
  assert.equal(one("SELECT COUNT(*) FROM mod_holds"), 6);
  justBefore(env, OVERTURNING, async () => {
    await owner(`admin/cases/${second.id}/overturn`, "POST", { reason: "sorry" });
    assert.equal(visibility(10), "hidden", "the first case still holds it");
  });
  assert.equal(await statusOf(owner(`admin/cases/${first.id}/overturn`, "POST", { reason: "sorry" })), 200);
  assert.deepEqual([visibility(10), one("SELECT bio FROM users WHERE id = ?", BOB), one("SELECT text FROM user_status")], ["public", "rude", "ruder"]);
});

test("two admins who each edit one note keep both", async () => {
  const { env, admin, owner, run } = await setup();
  const { id } = await opened(admin, caseAgainst("bob", "warning", [spam()]));
  justBefore(env, "SET moderator_note", () => owner(`admin/cases/${id}/notes`, "PATCH", { moderatorNote: "for bob" }));
  assert.equal(await statusOf(admin(`admin/cases/${id}/notes`, "PATCH", { staffNote: "for us" })), 200);
  assert.deepEqual({ ...run("SELECT moderator_note, staff_note FROM mod_cases")[0] }, { moderator_note: "for bob", staff_note: "for us" });
});

test("a waiting post that a case holds can't be approved until that lets go", async () => {
  const { admin, owner, run, switchOn, visibility } = await setup();
  switchOn("approve-post-count");
  run("UPDATE posts SET visibility = 'hidden' WHERE id = 10");
  run("INSERT INTO post_approvals (post_id, status, created_at) VALUES (10, 'pending', 1)");
  const { id } = await opened(admin, caseAgainst("bob", "removal", [spam("post", 10)]));
  const { version } = (await admin("admin/post-approvals")).body.pending[0];
  assert.equal(await statusOf(admin("admin/post-approvals/10/approve", "POST", { version })), 409);
  await owner(`admin/cases/${id}/overturn`, "POST", { reason: "sorry" });
  assert.equal(visibility(10), "hidden", "it still waits");
  assert.equal(await statusOf(admin("admin/post-approvals/10/approve", "POST", { version })), 200);
  assert.equal(visibility(10), "public");
});
