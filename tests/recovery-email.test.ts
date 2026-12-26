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

// Recovery email (2026-12-20): api/recovery-email.ts + api/core/mailer.ts.
// The mail provider is a fake MAIL_FETCH; links are read out of the fake's
// captured bodies, the way a member would click them.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { makeEnv, type TestEnv } from "./helpers/d1.ts";
import { call, forgeSession, seedUser, type ForgedSession } from "./helpers/seed.ts";
import { normalizeEmail, MAILS_PER_ACCOUNT_DAY } from "../api/recovery-email.ts";
import { mailConfigured } from "../api/core/mailer.ts";
import { accountDeletionStatements } from "../api/profiles.ts";
import { forumDb } from "../api/core/forum-db.ts";

type Sent = { to: string[]; subject: string; text: string; from: string };
type Pending = { email: string } | null;
type Body = {
  code?: string; available?: boolean; email?: string | null; pending?: Pending; totpRequired?: boolean;
  recoveryEmail?: { email: string | null; pending: Pending };
};
const json = (res: Response): Promise<Body> => res.json<Body>();
const PASSWORD = "correct horse battery staple";
const NEW_PASSWORD = "a brand new passphrase 42";

let env: TestEnv;
let db: TestEnv["__sqlite"];
let sent: Sent[];
let refuse: boolean;
let alice: number;
let sA: ForgedSession;
let guest: ForgedSession;

const fakeMail = (async (_url: unknown, init?: RequestInit) => {
  if (refuse) return new Response("{}", { status: 429 });
  sent.push(JSON.parse(String(init?.body)) as Sent);
  return new Response("{\"id\":\"x\"}", { status: 200 });
}) as typeof fetch;

const mailEnv = (extra: Record<string, unknown> = {}) =>
  makeEnv({ RESEND_API_KEY: "re_test", MAIL_FROM: "Wempo's Forum <no-reply@mail.example>", MAIL_FETCH: fakeMail, ...extra });
const tokenIn = (mail: Sent | undefined, kind: "verify" | "reset") =>
  mail?.text.match(new RegExp(`#${kind}=([A-Za-z0-9_-]+)`))?.[1] ?? assert.fail(`no ${kind} link in mail`);
const count = (sql: string, ...args: unknown[]) =>
  (db.prepare(sql).get(...(args as never[])) as { n: number }).n;
// call() hands the worker a context whose waitUntil drops the promise, so
// after-reply mail (forgot, notices) is still in flight when a call returns:
// let the event loop drain before reading what was sent.
// The worker hands mail sends to waitUntil; collect them so each helper can
// wait for the background work instead of guessing how long it takes.
const background: Promise<unknown>[] = [];
const context = { waitUntil: (task: Promise<unknown>) => { background.push(task); }, passThroughOnException() {} } as unknown as ExecutionContext;
const settle = async () => { while (background.length) await Promise.allSettled(background.splice(0)); };
const settled = async (res: Promise<Response>) => { const out = await res; await settle(); return out; };
const addEmail = (session: ForgedSession, body: Record<string, unknown>) =>
  call(env, "/api/me/email", { context, method: "POST", session, body: { currentPassword: PASSWORD, consent: true, ...body } });
const verify = (token: string) => settled(call(env, "/api/auth/email/verify", { context, method: "POST", session: guest, body: { token } }));
const forgot = (identity: string) => settled(call(env, "/api/auth/password/forgot", { context, method: "POST", session: guest, body: { identity } }));
const reset = (token: string, password = NEW_PASSWORD) =>
  settled(call(env, "/api/auth/password/reset", { context, method: "POST", session: guest, body: { token, password } }));

async function verifiedEmail(session: ForgedSession, email: string) {
  assert.equal((await addEmail(session, { email })).status, 200);
  assert.equal((await verify(tokenIn(sent.at(-1), "verify"))).status, 200);
}

beforeEach(async () => {
  sent = [];
  refuse = false;
  env = mailEnv();
  db = env.__sqlite;
  alice = await seedUser(db, { username: "Alice", password: PASSWORD });
  sA = forgeSession(db, alice);
  guest = forgeSession(db, null);
});

test("normalizeEmail trims, lowercases and refuses junk", () => {
  assert.equal(normalizeEmail("  Alice@Example.COM "), "alice@example.com");
  for (const bad of ["", "alice", "a@b", "a b@c.d", "<a@b.c>", "a@b.c,", 42, null, `${"x".repeat(65)}@a.bc`]) {
    assert.equal(normalizeEmail(bad), "", String(bad));
  }
});

test("everything is inert until a key and a From line are set", async () => {
  env = makeEnv({ MAIL_FETCH: fakeMail });
  db = env.__sqlite;
  guest = forgeSession(db, null);
  const bob = await seedUser(db, { username: "Bob", password: PASSWORD });
  assert.equal(mailConfigured(env), false);
  assert.deepEqual(await json(await call(env, "/api/auth/recovery", { context })), { available: false });
  const add = await addEmail(forgeSession(db, bob), { email: "bob@example.com" });
  assert.equal(add.status, 503);
  assert.equal((await json(add)).code, "email_unavailable");
  assert.equal((await forgot("bob")).status, 503);
  assert.equal(sent.length, 0);
});

test("adding needs the password and the unchecked consent box", async () => {
  assert.equal((await addEmail(sA, { email: "a@example.com", currentPassword: "wrong password!!" })).status, 401);
  const noConsent = await addEmail(sA, { email: "a@example.com", consent: false });
  assert.equal(noConsent.status, 400);
  assert.equal((await json(noConsent)).code, "email_consent_required");
  assert.equal((await addEmail(sA, { email: "nope" })).status, 400);
  assert.equal(sent.length, 0);
  assert.equal(count("SELECT COUNT(*) AS n FROM email_tokens"), 0);
});

test("an address counts only after its link is opened, and the link works once", async () => {
  assert.equal((await addEmail(sA, { email: "Alice@Example.com" })).status, 200);
  assert.deepEqual(sent[0]?.to, ["alice@example.com"]);
  assert.doesNotMatch(sent[0]?.subject ?? "", /#|verify=/);
  const pending = await json(await call(env, "/api/me/email", { context, session: sA }));
  assert.equal(pending.email, null);
  assert.equal(pending.pending?.email, "alice@example.com");
  const token = tokenIn(sent[0], "verify");
  assert.equal(count("SELECT COUNT(*) AS n FROM email_tokens WHERE token_hash = ?", token), 0, "only a hash is stored");
  assert.equal((await verify(token)).status, 200);
  const again = await verify(token);
  assert.equal(again.status, 400);
  assert.equal((await json(again)).code, "email_link_invalid");
  const saved = await json(await call(env, "/api/me/email", { context, session: sA }));
  assert.equal(saved.email, "alice@example.com");
  assert.equal(saved.pending, null);
});

test("changing keeps the old address until the new one is confirmed, then tells the old one", async () => {
  await verifiedEmail(sA, "old@example.com");
  await addEmail(sA, { email: "new@example.com" });
  const midway = await json(await call(env, "/api/me/email", { context, session: sA }));
  assert.equal(midway.email, "old@example.com");
  await verify(tokenIn(sent.at(-1), "verify"));
  assert.deepEqual(sent.at(-1)?.to, ["old@example.com"]);
  assert.match(sent.at(-1)?.text ?? "", /changed to a different address/);
  assert.doesNotMatch(sent.at(-1)?.text ?? "", /#(verify|reset)=/, "notices never carry a link token");
});

test("forgot answers the same for a match, no match, no email and a junk address", async () => {
  await verifiedEmail(sA, "alice@example.com");
  await seedUser(db, { username: "NoEmail", password: PASSWORD });
  const before = sent.length;
  const replies: [number, string][] = [];
  for (const identity of ["alice", "alice@example.com", "nobody", "noemail", "who@nowhere.example", "x@y"]) {
    const res = await forgot(identity);
    replies.push([res.status, await res.text()]);
  }
  assert.ok(replies.every(([status, body]) => status === 200 && body === replies[0]?.[1]), JSON.stringify(replies));
  assert.equal(sent.length - before, 2, "only the two matching requests sent mail");
  assert.doesNotMatch(String(replies[0]?.[1]), /alice/i, "the reply never names an account");
});

test("one address on several accounts gets one mail with a link per account", async () => {
  const bob = await seedUser(db, { username: "Bob", password: PASSWORD });
  await verifiedEmail(sA, "shared@example.com");
  await verifiedEmail(forgeSession(db, bob), "shared@example.com");
  const before = sent.length;
  await forgot("shared@example.com");
  assert.equal(sent.length - before, 1);
  const mail = sent.at(-1);
  assert.match(mail?.text ?? "", /Alice:\n/);
  assert.match(mail?.text ?? "", /Bob:\n/);
  assert.equal(mail?.text.match(/#reset=/g)?.length, 2);
});

test("a reset sets the password, signs out everywhere, keeps 2FA + passkeys, and is single use", async () => {
  await verifiedEmail(sA, "alice@example.com");
  forgeSession(db, alice);
  db.prepare("UPDATE users SET totp_enabled = 1, totp_secret = 'JBSWY3DPEHPK3PXP' WHERE id = ?").run(alice);
  const passkeysBefore = count("SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?", alice);
  await forgot("alice");
  const token = tokenIn(sent.at(-1), "reset");
  assert.equal((await reset(token, "short")).status, 400, "password rules still apply");
  assert.equal((await reset(token)).status, 200);
  assert.equal(count("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?", alice), 0);
  assert.equal(count("SELECT totp_enabled AS n FROM users WHERE id = ?", alice), 1);
  assert.equal(count("SELECT COUNT(*) AS n FROM passkeys WHERE user_id = ?", alice), passkeysBefore);
  assert.match(sent.at(-1)?.text ?? "", /password for your account was just reset/);
  assert.equal((await reset(token)).status, 400, "the link is spent");
  const login = await call(env, "/api/auth/login", { context, method: "POST", session: guest, body: { username: "alice", password: NEW_PASSWORD } });
  assert.equal(login.status, 200);
  assert.equal((await json(login)).totpRequired, true, "2FA is still asked");
});

test("an expired reset link is refused", async () => {
  await verifiedEmail(sA, "alice@example.com");
  await forgot("alice");
  db.prepare("UPDATE email_tokens SET expires_at = 1").run();
  assert.equal((await reset(tokenIn(sent.at(-1), "reset"))).status, 400);
});

test("per-account caps stop mail quietly; the reply doesn't change", async () => {
  await verifiedEmail(sA, "alice@example.com");
  const now = Math.floor(Date.now() / 1000);
  for (let i = 0; i < MAILS_PER_ACCOUNT_DAY; i++) {
    db.prepare("INSERT INTO email_sends (user_id, kind, created_at) VALUES (?, 'reset', ?)").run(alice, now - 7200);
  }
  const before = sent.length;
  const res = await forgot("alice");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(sent.length, before);
});

test("a refused send fails softly", async () => {
  refuse = true;
  const add = await addEmail(sA, { email: "a@example.com" });
  assert.equal(add.status, 502);
  assert.equal(count("SELECT COUNT(*) AS n FROM email_tokens"), 0, "no dangling link");
  assert.equal((await forgot("alice")).status, 200);
});

test("removing needs the password, drops everything and tells the old address", async () => {
  await verifiedEmail(sA, "alice@example.com");
  const bad = await call(env, "/api/me/email", { context, method: "DELETE", session: sA, body: { currentPassword: "nope nope nope" } });
  assert.equal(bad.status, 401);
  const res = await settled(call(env, "/api/me/email", { context, method: "DELETE", session: sA, body: { currentPassword: PASSWORD } }));
  assert.equal(res.status, 200);
  assert.equal(count("SELECT COUNT(*) AS n FROM account_emails"), 0);
  assert.match(sent.at(-1)?.text ?? "", /was removed from your account/);
});

test("the export carries it, and account deletion erases every trace", async () => {
  await verifiedEmail(sA, "alice@example.com");
  await addEmail(sA, { email: "next@example.com" });
  const data = await json(await call(env, "/api/me/export", { context, session: sA }));
  assert.equal(data.recoveryEmail?.email, "alice@example.com");
  assert.equal(data.recoveryEmail?.pending?.email, "next@example.com");
  const forum = forumDb(env);
  await forum.batch(accountDeletionStatements(forum, alice));
  for (const table of ["account_emails", "email_tokens", "email_sends"]) {
    assert.equal(count(`SELECT COUNT(*) AS n FROM ${table}`), 0, table);
  }
});

test("the address never shows up on a profile or the session", async () => {
  await verifiedEmail(sA, "alice@example.com");
  for (const path of ["/api/session", "/api/users/alice"]) {
    const body = await (await call(env, path, { session: sA })).text();
    assert.doesNotMatch(body, /alice@example\.com/, path);
  }
});

test("the guest routes refuse a request from another site", async () => {
  for (const path of ["/api/auth/password/forgot", "/api/auth/password/reset", "/api/auth/email/verify"]) {
    const res = await call(env, path, { method: "POST", body: { identity: "alice", token: "x" }, headers: { Origin: "https://evil.example" } });
    assert.equal(res.status, 403, path);
  }
});
