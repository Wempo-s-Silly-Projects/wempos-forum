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

// Statements of reasons (0251, api/core/statements.ts, api/statements.ts):
// one test per decision source, titled "statement of reasons: <source>", plus
// the reversals, who can read what, the export and the clean-up. Each source
// test fails when its statement call goes.
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { DatabaseSync, SQLInputValue, SQLOutputValue } from "node:sqlite";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, now, seedPost, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { TAKE_IT_DOWN_LAW } from "../api/core/statements.ts";
import { hideWaiting } from "../api/removal-clock.ts";
import { runDuePostTimers } from "../api/post-timers.ts";
import { KEEP_AFTER_END_SECONDS, KEEP_AT_MOST_SECONDS, pruneStatements } from "../api/statements.ts";

type Row = Record<string, SQLOutputValue>;
interface Shown {
  id: string; status: string; target: { kind: string; id: string }; restriction: string; startsAt: string; endsAt: string | null;
  territory: string; facts: string; origin: string; automatedDetection: boolean; automatedDecision: boolean;
  ground: { kind: string; reference: string }; explanation: string;
  redress: { kind: string; caseId: string | null; contact: string; court: boolean };
  reversedAt: string | null; reversal: string | null; decidedBy?: string; source?: string; user?: { username: string };
}
interface Listed { statements: Shown[]; nextBefore: string | null }

const FAKE_KEY = "fake-automod-key-for-tests-only-0000";
const HASH = "ab".repeat(32);
let env: TestEnv, db: DatabaseSync;
let member: number, reporter: number, boss: number;
let me: ForgedSession, staff: ForgedSession, owner: ForgedSession;

beforeEach(async () => {
  env = makeEnv({ AUTOMOD_KEY: FAKE_KEY, AUTOMOD_ENABLED: "true", CAPTCHA: "off" });
  db = env.__sqlite;
  member = await seedUser(db, { username: "mia" });
  reporter = await seedUser(db, { username: "tattle" });
  const admin = await seedUser(db, { username: "adminy", role: "moderator" });
  boss = await seedUser(db, { username: "boss", role: "admin" });
  [me, staff, owner] = [forgeSession(db, member), forgeSession(db, admin), forgeSession(db, boss)];
});

const run = (sql: string, ...binds: SQLInputValue[]) => db.prepare(sql).run(...binds);
const rows = (): Row[] => db.prepare("SELECT * FROM moderation_statements ORDER BY id").all();
const post = (body = "buy my stuff") => seedPost(db, { authorId: member, body });
const visibility = (id: number) => db.prepare("SELECT visibility FROM posts WHERE id = ?").get(id)?.visibility;
async function send(path: string, { method = "POST", body = {}, session = staff }: { method?: string; body?: unknown; session?: ForgedSession } = {}) {
  const res = await call(env, path, { method, body, session });
  assert.ok(res.ok, `${method} ${path}: ${res.status} ${res.ok ? "" : await res.text()}`);
  return res;
}
const on = (id: string, value: unknown = true) => send("/api/admin/settings", { method: "PUT", body: { key: id, value }, session: owner });
const report = (postId: number, by = reporter) =>
  Number(run("INSERT INTO reports (post_id, reporter_id, reason, status, created_at) VALUES (?, ?, 'ew', 'open', ?)", postId, by, now()).lastInsertRowid);
const automod = async (body: unknown) => {
  const res = await call(env, "/api/automod/action", { method: "POST", body, headers: { Authorization: "Bearer " + FAKE_KEY } });
  assert.equal(res.status, 200, await res.clone().text());
};
const openCase = async (body: Record<string, unknown>) =>
  (await (await send("/api/admin/cases", { body: { userId: member, staffNote: "SECRET staff note", ...body } })).json<{ case: { id: string } }>()).case.id;
const spam = (extra = {}) => ({ reason: "spam", severity: "light", ...extra });
// The one live statement, with everything Art. 17(3) asks for filled in.
function only(source: string, expected: Row = {}): Row {
  const live = rows().filter((row) => row.reversed_at === null);
  assert.deepEqual(live.map((row) => row.source), [source]);
  const row = live[0] ?? {};
  assert.equal(row.user_id, member);
  for (const column of ["facts", "ground_ref", "explanation", "redress", "territory", "origin", "starts_at"]) assert.ok(row[column], column);
  assert.doesNotMatch(JSON.stringify(row), /tattle|SECRET/);
  for (const [column, value] of Object.entries(expected)) assert.equal(row[column], value, column);
  return row;
}
const reversal = () => rows().map((row) => row.reversal);

// ---- posts -------------------------------------------------------------------

test("statement of reasons: report_hide", async () => {
  const id = post();
  await send(`/api/admin/reports/${report(id)}/resolve`, { body: { action: "hide_post", memberReason: "this is an ad", rule: "no ads" } });
  only("report_hide", { target_kind: "post", target_id: String(id), restriction: "visibility", origin: "notice", ground: "house_rule",
    ground_ref: "no ads", explanation: "this is an ad", automated_detection: 0, automated_decision: 0 });
});

test("statement of reasons: report_hide names the law an admin gives, never what the reporter typed", async () => {
  await on("dsa-reporting");
  const withLaw = post();
  const first = report(withLaw);
  run("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)", "dsa_report." + first, JSON.stringify({ law: "§ 185 StGB" }), now());
  await send(`/api/admin/reports/${first}/resolve`, { body: { action: "hide_post", law: "§ 185 StGB" } });
  only("report_hide", { ground: "legal", ground_ref: "§ 185 StGB" });
  const second = report(post());
  run("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)", "dsa_report." + second, JSON.stringify({ law: "my neighbour did it, tattle" }), now());
  await send(`/api/admin/reports/${second}/resolve`, { body: { action: "hide_post" } });
  assert.equal(rows()[1]?.ground, "house_rule");
  assert.doesNotMatch(JSON.stringify(rows()), /tattle|neighbour/i);
});

test("statement of reasons: illegal_notice", async () => {
  const id = post();
  const notice = () => run(
    "INSERT INTO illegal_notices (ref_hash, locations, post_ids, reason, law, good_faith, name, email, created_at) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)",
    String(rows().length).padStart(64, "0"), "/posts/" + id, JSON.stringify([id]), "SECRET why", "SECRET law", "tattle", "tattle@example.com", now());
  notice();
  await send("/api/admin/illegal-reports/1/action", { body: { reason: "SECRET note to whoever reported it", memberReason: "this sells fake tickets", law: "Fraud Act 2006" } });
  assert.equal(visibility(id), "hidden");
  only("illegal_notice", { target_kind: "post", target_id: String(id), restriction: "visibility", origin: "notice", ground: "legal",
    ground_ref: "Fraud Act 2006", explanation: "this sells fake tickets", automated_detection: 0, automated_decision: 0 });
  // Already hidden: a second report changes nothing for the author.
  notice();
  await send("/api/admin/illegal-reports/2/action");
  assert.equal(rows().length, 1);
});

test("statement of reasons: bulk_hide", async () => {
  await on("bulk-actions");
  const [a, b] = [post("a"), post("b")];
  await send("/api/admin/bulk-hide", { body: { ids: [a, b], reason: "SECRET log line" } });
  assert.deepEqual(rows().map((row) => [row.source, row.target_id, row.user_id]), [["bulk_hide", String(a), member], ["bulk_hide", String(b), member]]);
  assert.doesNotMatch(JSON.stringify(rows()), /SECRET/);
});

test("statement of reasons: hide_recent", async () => {
  const id = post();
  await send(`/api/admin/users/${member}/hide-recent`, { body: { count: 5 } });
  only("hide_recent", { target_id: String(id), restriction: "visibility" });
});

test("statement of reasons: flag_auto_hide", async () => {
  await on("hide-post-sensitivity");
  await on("hide_post_sensitivity", "high");
  const id = post();
  for (const name of ["flagone", "flagtwo"]) {
    const who = await seedUser(db, { username: name });
    run("UPDATE users SET created_at = created_at - 172800 WHERE id = ?", who);
    await send(`/api/posts/${id}/reports`, { body: { reason: "spammy" }, session: forgeSession(db, who) });
  }
  assert.equal(visibility(id), "hidden");
  only("flag_auto_hide", { origin: "notice", automated_detection: 0, automated_decision: 1, decided_by: null });
  for (const row of db.prepare("SELECT id FROM reports WHERE status = 'open'").all()) await send(`/api/admin/reports/${row["id"]}/resolve`, { body: { action: "dismiss" } });
  assert.deepEqual([visibility(id), ...reversal()], ["public", "restored"]);
});

test("statement of reasons: approval_reject", async () => {
  await on("approve-post-count");
  const id = post();
  run("UPDATE posts SET visibility = 'hidden' WHERE id = ?", id);
  run("INSERT INTO post_approvals (post_id, status, created_at) VALUES (?, 'pending', ?)", id, now());
  await send(`/api/admin/post-approvals/${id}/reject`, { body: { memberReason: "off topic" } });
  only("approval_reject", { explanation: "off topic" });
  await send(`/api/admin/post-approvals/${id}/approve`);
  assert.deepEqual(reversal(), ["restored"]);
});

test("statement of reasons: take_it_down", async () => {
  const id = post();
  const other = seedPost(db, { authorId: reporter, body: "copy" });
  for (const [key, postId, by] of [["1", id, member], ["2", other, reporter]] as const) {
    run("INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, hash) VALUES (?, ?, ?, ?, 'image/png', 'v', 'approved', ?)",
      "00000000-0000-4000-8000-00000000000" + key, postId, by, now(), HASH);
  }
  run("INSERT INTO ncii_requests (id, status, locations, acting_for, good_faith, signature, contact, created_at, due_at) VALUES (1, 'open', 'SECRET', 'self', 1, 'SECRET', 'SECRET', ?, ?)", now(), now() + 9);
  await send("/api/admin/take-it-down/1/remove", { body: { postIds: [id] }, session: owner });
  assert.deepEqual(rows().map((row) => [row.source, row.target_kind, row.user_id]),
    [["take_it_down", "post", member], ["take_it_down", "image", member], ["take_it_down", "image", reporter]]);
  for (const row of rows()) assert.deepEqual([row.ground, row.ground_ref, row.origin], ["legal", TAKE_IT_DOWN_LAW, "notice"]);
  assert.doesNotMatch(JSON.stringify(rows()), /SECRET/);
});

// A day-old request nobody decided, about a post with a picture that someone
// else posted too: both get hidden by the clock.
async function clockHides(): Promise<{ id: number; hidden: Row[] }> {
  const id = post();
  const other = seedPost(db, { authorId: reporter, body: "same picture" });
  for (const [key, postId, by] of [["1", id, member], ["2", other, reporter]] as const) {
    run("INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, hash) VALUES (?, ?, ?, ?, 'image/png', 'v', 'approved', ?)",
      "00000000-0000-4000-8000-00000000000" + key, postId, by, now(), HASH);
  }
  const res = await call(env, "/api/take-it-down", { method: "POST", session: me,
    body: { locations: `/posts/${id}`, details: "SECRET", actingFor: "self", goodFaith: true, signature: "SECRET", contact: "secret@example.com" } });
  assert.equal(res.status, 201, await res.clone().text());
  assert.deepEqual(await hideWaiting(env, now() + 86_401), [1]);
  assert.equal(visibility(id), "hidden");
  return { id, hidden: rows() };
}
const brief = (list: Row[]) => list.map((row) => [row.source, row.target_kind, row.user_id, row.reversal]);

test("statement of reasons: removal_clock_hide, and it's over when the request is declined", async () => {
  const { id, hidden } = await clockHides();
  assert.deepEqual(brief(hidden), [
    ["removal_clock_hide", "post", member, null], ["removal_clock_hide", "image", member, null], ["removal_clock_hide", "image", reporter, null],
  ]);
  for (const row of hidden) {
    assert.deepEqual([row.ground, row.ground_ref, row.origin, row.automated_detection, row.automated_decision, row.decided_by],
      ["legal", TAKE_IT_DOWN_LAW, "notice", 0, 1, null]);
  }
  assert.doesNotMatch(JSON.stringify(hidden), /SECRET|secret@/);
  await send("/api/admin/take-it-down/1/decline", { session: owner });
  assert.equal(visibility(id), "public");
  assert.deepEqual(reversal(), ["restored", "restored", "restored"]);
});

test("statement of reasons: a person's removal replaces the clock's statements", async () => {
  const { id } = await clockHides();
  await send("/api/admin/take-it-down/1/remove", { body: { postIds: [id] }, session: owner });
  assert.deepEqual(brief(rows()), [
    ["removal_clock_hide", "post", member, "replaced"], ["removal_clock_hide", "image", member, "replaced"], ["removal_clock_hide", "image", reporter, "replaced"],
    ["take_it_down", "post", member, null], ["take_it_down", "image", member, null], ["take_it_down", "image", reporter, null],
  ]);
});

test("statement of reasons: a post two removal requests cover stays restricted until both are declined", async () => {
  const { id } = await clockHides();
  const second = await call(env, "/api/take-it-down", { method: "POST", session: me,
    body: { locations: `/posts/${id}`, actingFor: "self", goodFaith: true, signature: "Sam Example", contact: "sam@example.com" } });
  assert.equal(second.status, 201);
  await hideWaiting(env, now() + 86_402);
  await send("/api/admin/take-it-down/1/decline", { session: owner });
  assert.equal(visibility(id), "hidden");
  assert.deepEqual(reversal(), [null, null, null]);
  await send("/api/admin/take-it-down/2/decline", { session: owner });
  assert.equal(visibility(id), "public");
  assert.deepEqual(reversal(), ["restored", "restored", "restored"]);
});

test("statement of reasons: unlist", async () => {
  await on("unlist");
  const id = post();
  await send(`/api/admin/threads/${id}/unlist`, { method: "PUT" });
  await send(`/api/admin/threads/${id}/unlist`, { method: "PUT" });
  only("unlist", { target_id: String(id), restriction: "visibility" });
  await send(`/api/admin/threads/${id}/unlist`, { method: "DELETE" });
  assert.deepEqual(reversal(), ["restored"]);
});

test("statement of reasons: thread_lock", async () => {
  const id = post();
  await send(`/api/admin/threads/${id}/lock`, { method: "PUT", body: { reason: "SECRET lock reason" } });
  only("thread_lock", { target_id: String(id), restriction: "feature_limit" });
  await send(`/api/admin/threads/${id}/lock`, { method: "DELETE" });
  assert.deepEqual(reversal(), ["lifted"]);
});

test("statement of reasons: scheduled_lock", async () => {
  await on("topic-timers");
  const id = post();
  const timer = (kind: string) => run("INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?)", `topic_timer.${id}.${kind}`,
    JSON.stringify({ at: now() - 5, setBy: boss, setAt: now() - 90 }), now());
  timer("close");
  assert.equal((await runDuePostTimers(env)).fired, 1);
  only("scheduled_lock", { target_id: String(id), decided_by: boss });
  timer("open");
  await runDuePostTimers(env);
  assert.deepEqual(reversal(), ["lifted"]);
});

// ---- pictures, profile, messages -----------------------------------------------

test("statement of reasons: avatar_reject", async () => {
  run("UPDATE users SET avatar_status = 'pending', pending_avatar_mime = 'image/png', pending_avatar_data = x'00', pending_avatar_updated_at = 1, pending_avatar_version = 'v' WHERE id = ?", member);
  await send(`/api/admin/avatars/${member}/reject`, { body: { memberReason: "not your face" } });
  only("avatar_reject", { target_kind: "avatar", explanation: "not your face", restriction: "removal" });
});

test("statement of reasons: css_reject", async () => {
  const version = "ab".repeat(16);
  run("UPDATE users SET css_status = 'pending', pending_css = 'a{}', pending_css_version = ? WHERE id = ?", version, member);
  await send(`/api/admin/css/${member}/reject?version=${version}`);
  only("css_reject", { target_kind: "profile_css" });
});

test("statement of reasons: image_reject", async () => {
  for (const status of ["pending", "approved"]) {
    run("DELETE FROM moderation_statements");
    const id = crypto.randomUUID();
    run("INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, hash) VALUES (?, ?, ?, ?, 'image/png', 'v', ?, ?)", id, post(), member, now(), status, HASH);
    await send(`/api/admin/attachments/${id}/reject`);
    only("image_reject", { target_kind: "image", target_id: id });
  }
});

test("statement of reasons: gif_reject", async () => {
  const id = crypto.randomUUID();
  run("INSERT INTO gifs (id, hash, uploader_id, mime, version, status, created_at) VALUES (?, 'h', ?, 'image/gif', 'v', 'pending', ?)", id, member, now());
  await send(`/api/admin/gifs/${id}/reject`);
  only("gif_reject", { target_kind: "gif", target_id: id });
});

const seedEmoji = (status: string, by = member) => Number(run(
  "INSERT INTO community_emoji (name, uploader_id, mime, data, hash, version, status, created_at) VALUES ('blob', ?, 'image/png', x'00', 'h', ?, ?, ?)", by, "ab".repeat(16), status, now()).lastInsertRowid);

test("statement of reasons: emoji_reject", async () => {
  await send(`/api/admin/emoji/${seedEmoji("pending")}/reject`);
  only("emoji_reject", { target_kind: "emoji" });
});

test("statement of reasons: emoji_remove", async () => {
  await send(`/api/emoji/${seedEmoji("approved")}`, { method: "DELETE" });
  only("emoji_remove", { target_kind: "emoji" });
  await send(`/api/emoji/${seedEmoji("pending")}`, { method: "DELETE", session: me });
  assert.equal(rows().length, 1, "taking back your own emoji isn't a decision");
});

test("statement of reasons: chat_delete", async () => {
  const id = Number(run("INSERT INTO chat_messages (user_id, body, created_at) VALUES (?, 'hi', ?)", member, now()).lastInsertRowid);
  await send(`/api/chat/${id}`, { method: "DELETE" });
  only("chat_delete", { target_kind: "lobby", target_id: String(id) });
});

test("statement of reasons: dm_delete", async () => {
  run("INSERT INTO dm_threads (id, user_a, user_b, created_at) VALUES (1, ?, ?, ?)", member, reporter, now());
  run("INSERT INTO dm_messages (id, thread_id, user_id, body, created_at) VALUES (1, 1, ?, 'x', ?), (2, 1, ?, 'y', ?)", member, now(), member, now());
  await send("/api/dm-messages/2", { method: "DELETE", session: me });
  assert.equal(rows().length, 0, "deleting your own message isn't a decision");
  await send("/api/dm-messages/1", { method: "DELETE" });
  only("dm_delete", { target_kind: "dm", target_id: "1" });
});

// ---- the account ---------------------------------------------------------------

test("statement of reasons: ban", async () => {
  await send(`/api/admin/users/${member}/bans`, { body: { reason: "raiding", expiresAt: now() + 86400 } });
  only("ban", { restriction: "account_suspension", explanation: "raiding", redress: "ban_appeal" });
  assert.ok(rows()[0]?.ends_at);
  await send(`/api/admin/users/${member}/bans`, { method: "DELETE", body: { reason: "ok" } });
  assert.deepEqual(reversal(), ["lifted"]);
  await send(`/api/admin/users/${member}/bans`, { body: { reason: "raiding again" } });
  only("ban", { restriction: "account_termination", ends_at: null });
});

test("statement of reasons: silence", async () => {
  await on("user-silence");
  await send("/api/admin/silence", { body: { username: "mia", hours: 5, reason: "too loud" } });
  only("silence", { restriction: "feature_limit", explanation: "too loud" });
  await send(`/api/admin/silence/${member}`, { method: "DELETE" });
  assert.deepEqual(reversal(), ["lifted"]);
});

test("statement of reasons: member_reject", async () => {
  await on("must-approve-users");
  run("INSERT INTO user_approvals (user_id, status, created_at) VALUES (?, 'pending', ?)", member, now());
  await send(`/api/admin/member-approvals/${member}/reject`);
  only("member_reject", { restriction: "account_suspension" });
  await send(`/api/admin/member-approvals/${member}/approve`);
  assert.deepEqual(reversal(), ["lifted"]);
});

// ---- cases -----------------------------------------------------------------------

test("statement of reasons: case_removal", async () => {
  const id = post();
  const kase = await openCase({ outcome: "removal", moderatorNote: "no ads please", infractions: [spam({ contentKind: "post", contentId: id })] });
  only("case_removal", { target_id: String(id), case_id: kase, explanation: "no ads please", redress: "case_appeal", automated_decision: 0 });
  await send(`/api/admin/cases/${kase}/overturn`, { body: { reason: "oops" } });
  assert.deepEqual([visibility(id), ...reversal()], ["public", "overturned"]);
});

test("statement of reasons: case_warning", async () => {
  const kase = await openCase({ outcome: "warning", infractions: [spam()] });
  only("case_warning", { restriction: "feature_limit", case_id: kase, ends_at: null });
  await send(`/api/me/cases/${kase}/acknowledge`, { session: me });
  assert.ok(rows()[0]?.ends_at, "the posting block ends with \"i understand\"");
});

test("statement of reasons: case_ban", async () => {
  const kase = await openCase({ outcome: "ban", hours: 24, infractions: [spam()] });
  only("case_ban", { restriction: "account_suspension", case_id: kase, redress: "ban_appeal" });
  await send(`/api/admin/cases/${kase}/amend`, { body: { outcome: "permanent_ban", reason: "worse" } });
  assert.deepEqual(reversal(), ["replaced", null]);
  only("case_ban", { restriction: "account_termination", ends_at: null });
  await send(`/api/admin/users/${member}/bans`, { method: "DELETE", body: { reason: "ok" } });
  assert.deepEqual(reversal(), ["replaced", "overturned"]);
});

test("statement of reasons: automod_removal", async () => {
  await automod({ type: "post", id: post(), action: "hide", reason: "link farm" });
  only("automod_removal", { automated_detection: 1, automated_decision: 1, decided_by: null, explanation: "link farm" });
});

test("statement of reasons: automod_warning", async () => {
  await automod({ type: "post", id: post(), action: "warn", reason: "rude" });
  only("automod_warning", { automated_decision: 1, restriction: "feature_limit" });
});

test("statement of reasons: automod_ban", async () => {
  await automod({ type: "profile", id: member, action: "ban", reason: "raid", ban_hours: 720, category: "harassment", severity: "severe" });
  const kase = String(only("automod_ban", { automated_decision: 1, restriction: "account_suspension" }).case_id);
  await send(`/api/admin/cases/${kase}/confirm`, { body: { reason: "agreed" } });
  only("case_ban", { automated_detection: 1, automated_decision: 0 });
  assert.deepEqual(reversal(), ["replaced", null]);
});

// ---- the row can't be missing, or there without the restriction ----------------------

test("statements: a failed statement rolls the restriction back with it", async () => {
  const id = post();
  const open = report(id);
  run("DROP TABLE moderation_statements");
  const res = await call(env, `/api/admin/reports/${open}/resolve`, { method: "POST", body: { action: "hide_post" }, session: staff });
  assert.equal(res.ok, false);
  assert.equal(visibility(id), "public");
});

test("statements: a refused decision writes none", async () => {
  await send(`/api/admin/users/${member}/bans`, { body: { reason: "raiding" } });
  assert.equal((await call(env, `/api/admin/users/${member}/bans`, { method: "POST", body: { reason: "twice" }, session: staff })).status, 409);
  assert.equal(rows().length, 1);
  const long = await call(env, `/api/admin/reports/${report(post())}/resolve`, { method: "POST", body: { action: "hide_post", memberReason: "x".repeat(1001) }, session: staff });
  assert.equal(long.status, 400);
});

test("statements: restoring a hidden post marks its statement reversed; an approved ban appeal too", async () => {
  const id = post();
  await send(`/api/admin/reports/${report(id)}/resolve`, { body: { action: "hide_post" } });
  await send("/api/admin/posts/unhide", { body: { ids: [id] } });
  assert.deepEqual(reversal(), ["restored"]);
  await send(`/api/admin/users/${member}/bans`, { body: { reason: "raiding" } });
  const ban = Number(db.prepare("SELECT id FROM bans").get()?.id);
  run("INSERT INTO appeals (id, user_id, ban_id, kind, body, status, created_at) VALUES (1, ?, ?, 'ban', 'pls', 'pending', ?)", member, ban, now());
  await send("/api/admin/appeals/1/approve");
  assert.deepEqual(reversal(), ["restored", "appeal"]);
});

// ---- reading -------------------------------------------------------------------------

const list = async (path: string, session: ForgedSession): Promise<Listed> => {
  const res = await call(env, path, { session });
  assert.equal(res.status, 200);
  return res.json<Listed>();
};

test("statements: the member reads their own, newest first, without who decided", async () => {
  const ids = [post("a"), post("b")];
  for (const id of ids) await send(`/api/admin/reports/${report(id)}/resolve`, { body: { action: "hide_post" } });
  const { statements } = await list("/api/me/statements", me);
  assert.deepEqual(statements.map((item) => item.target.id), [String(ids[1]), String(ids[0])]);
  const [first] = statements;
  assert.deepEqual([first?.status, first?.territory, first?.origin, first?.redress.court], ["active", "everywhere", "notice", true]);
  assert.doesNotMatch(JSON.stringify(statements), /decidedBy|adminy|tattle|source/);
  assert.deepEqual((await list("/api/me/statements", forgeSession(db, reporter))).statements, []);
  assert.equal((await call(env, "/api/me/statements")).status, 401);
});

test("statements: the member's list pages, and a cursor from someone else's list shows nothing", async () => {
  for (let i = 0; i < 25; i += 1) post("p" + i);
  await send(`/api/admin/users/${member}/hide-recent`, { body: { count: 25 } });
  const first = await list("/api/me/statements", me);
  assert.equal(first.statements.length, 20);
  const second = await list("/api/me/statements?before=" + first.nextBefore, me);
  assert.deepEqual([second.statements.length, second.nextBefore], [5, null]);
  assert.deepEqual((await list("/api/me/statements?before=" + first.nextBefore, forgeSession(db, reporter))).statements, []);
  assert.equal((await call(env, "/api/me/statements?before=nope", { session: me })).status, 400);
});

test("statements: admins filter by member and kind and see who decided; members get 403", async () => {
  await send(`/api/admin/reports/${report(post())}/resolve`, { body: { action: "hide_post" } });
  await send(`/api/admin/users/${member}/bans`, { body: { reason: "raiding" } });
  const bans = (await list("/api/admin/statements?user=MIA&kind=account", staff)).statements;
  assert.deepEqual(bans.map((item) => [item.source, item.user?.username, item.decidedBy]), [["ban", "mia", "adminy"]]);
  assert.equal((await list("/api/admin/statements?restriction=visibility", staff)).statements.length, 1);
  assert.equal((await list("/api/admin/statements?user=tattle", staff)).statements.length, 0);
  assert.equal((await call(env, "/api/admin/statements?kind=nope", { session: staff })).status, 400);
  assert.equal((await call(env, "/api/admin/statements", { session: forgeSession(db, reporter) })).status, 403);
});

test("statements: the export has them, without who decided", async () => {
  await send(`/api/admin/reports/${report(post())}/resolve`, { body: { action: "hide_post", memberReason: "an ad" } });
  const text = await (await call(env, "/api/me/export", { session: me })).text();
  const data = JSON.parse(text) as { moderationStatements?: { explanation: string }[]; sections?: Record<string, unknown> };
  assert.match(text, /"explanation":\s*"an ad"/);
  assert.doesNotMatch(JSON.stringify(data), /adminy|decidedBy|decided_by/);
});

test("statements: cleaned up 6 months after the restriction ends and 3 years at most", async () => {
  const at = now();
  const add = (key: string, created: number, ends: number | null, reversed: number | null) => run(
    "INSERT INTO moderation_statements (public_id, user_id, source, target_kind, target_id, restriction, starts_at, ends_at, facts, origin, ground, ground_ref, explanation, redress, created_at, reversed_at) " +
      "VALUES (?, ?, 'ban', 'account', '1', 'account_suspension', ?, ?, 'f', 'notice', 'house_rule', 'r', 'e', 'contact', ?, ?)", key.padEnd(16, "0"), member, created, ends, created, reversed);
  add("ended", at - 9, at - KEEP_AFTER_END_SECONDS - 5, null);
  add("reversed", at - 9, null, at - KEEP_AFTER_END_SECONDS - 5);
  add("ancient", at - KEEP_AT_MOST_SECONDS - 5, null, null);
  add("open", at - KEEP_AT_MOST_SECONDS + 50, null, null);
  add("recent", at - 9, at - KEEP_AFTER_END_SECONDS + 50, null);
  assert.equal(await pruneStatements(env, at), 3);
  assert.deepEqual(rows().map((row) => String(row.public_id).replace(/0+$/, "")), ["open", "recent"]);
});
