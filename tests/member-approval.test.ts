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

// Member approval (Discourse-parity E3, module must-approve-users): held
// sign-ups, the createSession hold every sign-in path goes through, invite
// codes that don't skip it (GHSA-p63q-jp48-h8xh, GHSA-x7jh-mx5q-6f9q), and
// the staff-only approve/reject queue.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedBan, seedUser } from "./helpers/seed.ts";
import {
  approvalHold, createSession, MEMBER_APPROVAL_MODULE, NOT_APPROVED_MESSAGE, PENDING_APPROVAL_MESSAGE,
} from "../api/core/auth.ts";
import { parseDecision } from "../api/member-approval.ts";

let counter = 0;
async function person(env: TestEnv, role = "member") {
  counter += 1;
  const id = await seedUser(env.__sqlite, { username: "ma" + role.slice(0, 3) + counter, role });
  return { id, session: forgeSession(env.__sqlite, id) };
}

type Person = Awaited<ReturnType<typeof person>>;
type QueueEntry = { id: number; username: string; decidedAt: string | null };
type Queue = { pending: QueueEntry[]; rejected: QueueEntry[] };
type HttpError = { status: number; message: string };
const isHttp = (status: number, message: string) => (error: unknown) =>
  (error as HttpError).status === status && (error as HttpError).message === message;

const PASSWORD = "correct-horse-battery";
const ROUTE = "/api/admin/member-approvals";
const setSetting = (env: TestEnv, owner: Person, key: string, value: unknown) =>
  call(env, "/api/admin/settings", { method: "PUT", session: owner.session, body: { key, value } });
const register = (env: TestEnv, username: string, extra: Record<string, unknown> = {}) => call(env, "/api/auth/register", {
  method: "POST", session: forgeSession(env.__sqlite, null),
  body: { username, password: PASSWORD, consent: { agree: true, country: "CA" }, age: { birthYear: 1990, birthMonth: 1 }, ...extra },
});
const login = (env: TestEnv, username: string) => call(env, "/api/auth/login", {
  method: "POST", session: forgeSession(env.__sqlite, null), body: { username, password: PASSWORD },
});
const list = (env: TestEnv, who: Person | null) => call(env, ROUTE, { session: who?.session ?? null });
const decide = (env: TestEnv, who: Person | null, id: number, decision: string) => call(env, `${ROUTE}/${id}/${decision}`, { method: "POST", session: who?.session ?? null });
const idOf = (env: TestEnv, username: string): number =>
  (env.__sqlite.prepare("SELECT id FROM users WHERE username_key = ?").get(username.toLowerCase()) as { id: number } | undefined)?.id ?? 0;
const statusOf = (env: TestEnv, id: number) =>
  (env.__sqlite.prepare("SELECT status FROM user_approvals WHERE user_id = ?").get(id) as { status: string } | undefined)?.status;

async function setup({ on = true } = {}) {
  const env = makeEnv({ CAPTCHA: "off" });
  const owner = await person(env, "admin");
  const staff = await person(env, "moderator");
  const member = await person(env);
  if (on) assert.equal((await setSetting(env, owner, MEMBER_APPROVAL_MODULE, true)).status, 200);
  return { env, owner, staff, member };
}

test("off by default: sign-up signs straight in, no hold, the queue 404s", async () => {
  const { env, staff } = await setup({ on: false });
  const made = await register(env, "freebird");
  assert.equal(made.status, 201);
  assert.ok(made.headers.get("Set-Cookie"));
  assert.equal(statusOf(env, idOf(env, "freebird")), undefined);
  assert.equal((await list(env, staff)).status, 404);
  assert.equal((await decide(env, staff, 1, "approve")).status, 404);
});

test("on: a sign-up is held (202, no cookie) and can't sign in until approved", async () => {
  const { env, staff } = await setup();
  const made = await register(env, "waiter");
  assert.equal(made.status, 202);
  assert.equal(made.headers.get("Set-Cookie"), null);
  const body = await made.json<{ user: unknown; approval: string }>();
  assert.equal(body.user, null);
  assert.equal(body.approval, "pending");
  const id = idOf(env, "waiter");
  assert.ok(id, "the account exists");
  assert.equal(statusOf(env, id), "pending");
  const denied = await login(env, "waiter");
  assert.equal(denied.status, 403);
  const reason = await denied.json<{ error: string; approval: string; code: string }>();
  assert.equal(reason.error, PENDING_APPROVAL_MESSAGE);
  assert.equal(reason.approval, "pending");
  assert.equal(reason.code, "account_pending_approval", "the client paints errors.accountPendingApproval");
  assert.equal((env.__sqlite.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?").get(id) as { n: number }).n, 0);
  assert.equal((await decide(env, staff, id, "approve")).status, 200);
  assert.equal(statusOf(env, id), "approved");
  assert.equal((await login(env, "waiter")).status, 200);
});

test("a wrong password still gets the plain 401, not the approval message", async () => {
  const { env } = await setup();
  await register(env, "secretive");
  const wrong = await call(env, "/api/auth/login", {
    method: "POST", session: forgeSession(env.__sqlite, null), body: { username: "secretive", password: "nope-nope-nope" },
  });
  assert.equal(wrong.status, 401);
});

test("an invite code doesn't skip approval", async () => {
  const { env, owner, staff } = await setup();
  assert.equal((await setSetting(env, owner, "invite_only", true)).status, 200);
  const code = (await (await call(env, "/api/admin/invite-codes", { method: "POST", session: staff.session, body: {} })).json<{ code: string }>()).code;
  const made = await register(env, "invitee", { inviteCode: code });
  assert.equal(made.status, 202);
  assert.equal(statusOf(env, idOf(env, "invitee")), "pending");
  assert.equal((await login(env, "invitee")).status, 403);
});

test("every sign-in path is held: createSession refuses pending and rejected accounts", async () => {
  const { env, member, owner } = await setup();
  const request = new Request("https://forum.test/api/auth/passkey");
  const now = Math.floor(Date.now() / 1000);
  env.__sqlite.prepare("INSERT INTO user_approvals (user_id, status, created_at) VALUES (?, 'pending', ?)").run(member.id, now);
  await assert.rejects(createSession(request, env, member.id), isHttp(403, PENDING_APPROVAL_MESSAGE));
  env.__sqlite.prepare("UPDATE user_approvals SET status = 'rejected' WHERE user_id = ?").run(member.id);
  await assert.rejects(createSession(request, env, member.id), isHttp(403, NOT_APPROVED_MESSAGE));
  assert.equal(await approvalHold(env, member.id), "rejected");
  assert.ok(await createSession(request, env, null), "guest sessions are never held");
  // Module off: the rows stay, but nobody is held (Discourse checks the setting too).
  assert.equal((await setSetting(env, owner, MEMBER_APPROVAL_MODULE, false)).status, 200);
  assert.equal(await approvalHold(env, member.id, new Request("https://forum.test/x")), null);
  assert.ok(await createSession(new Request("https://forum.test/y"), env, member.id));
});

test("only staff see and decide the queue", async () => {
  const { env, member, staff } = await setup();
  await register(env, "queued");
  const id = idOf(env, "queued");
  assert.equal((await list(env, member)).status, 403);
  assert.ok([401, 403].includes((await list(env, null)).status));
  assert.equal((await decide(env, member, id, "approve")).status, 403);
  assert.equal(statusOf(env, id), "pending");
  const banned = await person(env, "moderator");
  seedBan(env.__sqlite, banned.id);
  assert.notEqual((await decide(env, banned, id, "approve")).status, 200);
  const data = await (await list(env, staff)).json<Queue>();
  assert.deepEqual(data.pending.map((entry) => entry.username), ["queued"]);
  assert.equal(data.pending[0]?.id, id);
  assert.deepEqual(data.rejected, []);
});

test("reject keeps the account blocked and ends its sessions; staff can approve later", async () => {
  const { env, staff } = await setup();
  await register(env, "maybe");
  const id = idOf(env, "maybe");
  forgeSession(env.__sqlite, id); // a session from before the module was on
  assert.equal((await decide(env, staff, id, "reject")).status, 200);
  assert.equal(statusOf(env, id), "rejected");
  assert.equal((env.__sqlite.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?").get(id) as { n: number }).n, 0);
  assert.ok(idOf(env, "maybe"), "rejecting deletes nothing");
  const refused = await login(env, "maybe");
  assert.equal(refused.status, 403);
  assert.equal((await refused.json<{ error: string }>()).error, NOT_APPROVED_MESSAGE);
  assert.equal((await decide(env, staff, id, "reject")).status, 404, "only pending can be rejected");
  const data = await (await list(env, staff)).json<Queue>();
  assert.deepEqual(data.rejected.map((entry) => entry.username), ["maybe"]);
  assert.ok(data.rejected[0]?.decidedAt);
  assert.equal((await decide(env, staff, id, "approve")).status, 200);
  assert.equal((await decide(env, staff, id, "approve")).status, 404, "already approved");
  assert.equal((await login(env, "maybe")).status, 200);
});

test("bad routes and decisions are 404/405; parseDecision only knows the two", async () => {
  const { env, staff, member } = await setup();
  assert.equal((await call(env, `${ROUTE}/abc/approve`, { method: "POST", session: staff.session })).status, 404);
  assert.equal((await call(env, `${ROUTE}/0/approve`, { method: "POST", session: staff.session })).status, 404);
  assert.equal((await decide(env, staff, member.id, "maybe")).status, 404);
  assert.equal((await decide(env, staff, member.id, "approve")).status, 404, "no row: nothing to approve");
  assert.equal((await call(env, `${ROUTE}/${member.id}/approve`, { session: staff.session })).status, 405);
  assert.equal((await call(env, ROUTE, { method: "POST", session: staff.session })).status, 405);
  assert.equal(parseDecision("approve"), "approve");
  assert.equal(parseDecision("reject"), "reject");
  assert.equal(parseDecision("constructor"), null);
  assert.equal(parseDecision("toString"), null);
});

// ---- client: the desk's approvals panel (src/client/desk/member-approvals.ts)
import { makeFakeDocument } from "./helpers/fake-dom.ts";
import { createMemberApprovalsPanel, decisionPath, readQueue } from "#client/desk/member-approvals.js";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const entry = (id: number, username: string) => ({ id, username, createdAt: "2026-12-17T00:00:00.000Z", decidedAt: null });

test("client: readQueue drops malformed rows and decisionPath builds the route", () => {
  const queue = readQueue({ pending: [entry(3, "ann"), { id: "x", username: "bad" }, null], rejected: "nope" });
  assert.deepEqual(queue.pending.map((e) => e.id), [3]);
  assert.deepEqual(queue.rejected, []);
  assert.deepEqual(readQueue(null), { pending: [], rejected: [] });
  assert.equal(decisionPath(3, "reject"), "/api/admin/member-approvals/3/reject");
});

test("client: approve posts the decision, then repaints from the server", async () => {
  const doc = makeFakeDocument();
  const calls: [string, string][] = [];
  const request = async (path: string, init?: { method?: string }) => {
    calls.push([path, init?.method ?? "GET"]);
    return { pending: [], rejected: [] };
  };
  const panel = createMemberApprovalsPanel({ pending: [entry(5, "bo")], rejected: [{ ...entry(6, "cy"), decidedAt: "2026-12-17T01:00:00.000Z" }] }, doc, request);
  const pendingRows = panel.querySelector(".member-approvals-pending").querySelectorAll("li");
  assert.equal(pendingRows.length, 1);
  assert.equal(pendingRows[0].querySelectorAll("button").length, 2, "approve and reject");
  assert.equal(panel.querySelector(".member-approvals-rejected").querySelectorAll("li")[0].querySelectorAll("button").length, 1, "approve only");
  pendingRows[0].querySelectorAll("button")[0].listeners.click[0]();
  await tick(); await tick();
  assert.deepEqual(calls, [["/api/admin/member-approvals/5/approve", "POST"], ["/api/admin/member-approvals", "GET"]]);
  assert.equal(panel.querySelector(".member-approvals-status").textContent, "memberApprovals.approved");
  assert.equal(panel.querySelector(".member-approvals-pending").querySelectorAll("li")[0].textContent, "memberApprovals.nonePending");
});
