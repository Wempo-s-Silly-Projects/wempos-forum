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

// Kid accounts from the kid's first request to the parent's page, over HTTP.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ANN, NOW, OWNER, forum } from "./helpers/forum.js";
import worker from "../worker.js";
import { createSession } from "../api/core/auth.js";
import { pruneKidRequests } from "../api/kids/index.js";
import { openEmail, requestRow, sealEmail, userRow } from "../api/kids/sealed-email.js";

const DAY = 24 * 60 * 60;
const PARENT = "parent@example.test";
const INBOX = "forms@example.test";
const PEPPER = crypto.randomUUID().repeat(2);
const REFUSED = "sorry, you can't make an account on wempo's forum.";
const born = (yearsAgo) => ({ birthYear: new Date().getUTCFullYear() - yearsAgo, birthMonth: 1 });
const asking = (more = {}) => ({ country: "US", region: "CA", age: born(11), parentEmail: PARENT, ...more });
const linkIn = (mail) => /#token=([\w-]+)/.exec(mail.text)[1];
const madeUpPassword = () => crypto.randomUUID() + "-Aa1";

async function kidForum({ on = true } = {}) {
  const f = await forum();
  const mails = [];
  Object.assign(f.env, {
    PASSWORD_PEPPER: PEPPER,
    RESEND_API_KEY: "k", MAIL_FROM: "forum@example.test",
    MAIL_FETCH: async (url, { body }) => (mails.push(JSON.parse(body)), new Response("{}")),
  });
  if (on) {
    f.setting("setting.kid_accounts_enabled", true);
    f.setting("setting.kid_consent_inbox", INBOX);
  }
  const one = (sql, ...binds) => f.run(sql, ...binds)[0];
  const ask = async () => {
    const reply = await f.guest("auth/kid-request", "POST", asking());
    assert.equal(reply.status, 202, JSON.stringify(reply.body));
    return { code: reply.body.code, token: linkIn(mails.at(-1)), id: one("SELECT MAX(id) AS id FROM kid_requests").id };
  };
  const tick = (token, more = {}) => f.guest("kids/consent", "POST", { token, agree: true, publicPosts: true, ...more });
  const approved = async (more) => {
    const asked = await ask();
    await tick(asked.token, more);
    assert.equal((await f.owner(`admin/kid-requests/${asked.id}/approve`, "POST", { code: asked.code })).status, 200);
    return { ...asked, setup: linkIn(mails.at(-1)) };
  };
  // The kid's own signed-in asker, like the ones forum() hands out.
  const join = async (more) => {
    const { setup, code } = await approved(more);
    // Signing up uses its guest session up, so the kid gets one of their own.
    const made = await (await f.as(null))("auth/kid-setup", "POST", { token: setup, username: "Kiddo", password: madeUpPassword() });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const signedIn = { Cookie: made.headers.get("Set-Cookie").split(";")[0], "X-CSRF-Token": made.body.csrfToken };
    return { id: made.body.user.id, code, setup, kid: (path, method, body) => f.guest(path, method, body, signedIn) };
  };
  const parentLink = async () => {
    assert.deepEqual((await f.guest("kids/parent/link", "POST", { username: " KIDDO " })).body, { ok: true });
    return linkIn(mails.at(-1));
  };
  const change = async (action, more = {}) => f.guest("kids/parent", "POST", { token: await parentLink(), action, ...more });
  return { ...f, mails, one, ask, tick, approved, join, parentLink, change };
}

test("while kid accounts are off, every step is the plain age refusal and keeps nothing", async () => {
  const f = await kidForum({ on: false });
  const steps = [["auth/kid-request", "POST", asking()], ["auth/kid-setup", "POST", {}], ["kids/consent", "POST", {}], ["kids/consent?token=x", "GET"]];
  for (const step of steps) {
    const reply = await f.guest(...step);
    assert.deepEqual([reply.status, reply.body.error], [403, REFUSED], step[0]);
  }
  assert.equal(f.one("SELECT COUNT(*) AS n FROM kid_requests").n, 0);
  assert.equal(f.mails.length, 0);
  // The switch alone isn't enough: it also needs mail.
  f.setting("setting.kid_accounts_enabled", true);
  f.env.RESEND_API_KEY = "";
  assert.equal((await f.guest("auth/kid-request", "POST", asking())).status, 403);
});

test("a new copy that doesn't say who runs it takes no kid accounts either", async () => {
  const f = await kidForum();
  const { setup } = await f.approved();
  f.setting("setting.owner_details_asked", "1");
  for (const [path, body] of [["auth/kid-request", asking()], ["auth/kid-setup", { token: setup, username: "Kiddo", password: madeUpPassword() }]]) {
    const reply = await f.guest(path, "POST", body);
    assert.equal(reply.status, 403, path);
    assert.match(reply.body.error, /can't join yet/);
  }
});

test("a request keeps a sealed address and a state, and mails the notice", async () => {
  const f = await kidForum();
  const { code, token } = await f.ask();
  const [mail] = f.mails;
  assert.deepEqual(mail.to, [PARENT]);
  assert.equal(mail.subject, `your ok is needed for a kid account (code ${code})`);
  for (const part of [code, INBOX, "deleted after 14 days", "https://forum.test/kids/consent#token="]) assert.ok(mail.text.includes(part), part);
  const row = f.one("SELECT * FROM kid_requests");
  assert.deepEqual([row.region, row.status], ["CA", "waiting"]);
  assert.ok(row.parent_email.startsWith("peb1."));
  assert.ok(!JSON.stringify(f.run("SELECT * FROM kid_tokens")).includes(token), "only the token's hash is stored");
});

test("a request says no to other ages and countries, and to missing answers", async () => {
  const f = await kidForum();
  const answer = async (more) => {
    const { status, body } = await f.guest("auth/kid-request", "POST", asking(more));
    return [status, body.error];
  };
  for (const more of [{ age: born(8) }, { age: born(15) }, { country: "CA" }, { country: "" }]) assert.deepEqual(await answer(more), [403, REFUSED]);
  assert.deepEqual(await answer({ region: "ZZ" }), [400, "pick the U.S. state you live in."]);
  assert.deepEqual(await answer({ parentEmail: "nope" }), [400, "type your grown-up's email address."]);
  f.run("INSERT INTO kid_requests (code, parent_email, region, created_at) SELECT 'CODE' || (10 + value), 'x', 'CA', ? FROM json_each(?)",
    NOW, JSON.stringify(Array.from({ length: 50 }, (_, i) => i)));
  assert.deepEqual(await answer({}), [429, "lots of kid account requests today. try again tomorrow."]);
});

test("when the mail doesn't go out, the request is forgotten", async () => {
  const f = await kidForum();
  f.env.MAIL_FETCH = async () => new Response("", { status: 429 });
  assert.equal((await f.guest("auth/kid-request", "POST", asking())).status, 502);
  assert.equal(f.one("SELECT COUNT(*) AS n FROM kid_requests").n, 0);
  assert.equal(f.one("SELECT COUNT(*) AS n FROM kid_tokens").n, 0);
});

test("the consent page shows the notice, needs both ticks and answers with the form", async () => {
  const f = await kidForum();
  const { code, token } = await f.ask();
  const page = await f.guest(`kids/consent?token=${token}`);
  assert.equal(page.headers.get("Cache-Control"), "private, no-store");
  assert.deepEqual([page.body.code, page.body.status, page.body.inbox, page.body.publicPostsOk], [code, "waiting", INBOX, false]);
  assert.ok(page.body.notice.includes("who sees it:") && !page.body.notice.includes("to say yes:"));
  assert.equal((await f.tick(token, { agree: false })).status, 400);
  assert.match((await f.tick(token, { publicPosts: false })).body.error, /needs the ok for public posts/);
  const { body } = await f.tick(token, { dms: true });
  assert.equal(body.form.match(/\[x\]/g).length, 3);
  assert.ok(body.form.includes(`request code: ${code}`));
  assert.equal((await f.tick(token)).body.form.match(/\[x\]/g).length, 2);
  assert.deepEqual({ ...f.one("SELECT status, public_posts_ok, dms_ok FROM kid_requests") }, { status: "parent_ticked", public_posts_ok: 1, dms_ok: 0 });
  for (const bad of ["", "x", "a".repeat(43)]) assert.equal((await f.guest(`kids/consent?token=${bad}`)).status, 410);
});

test("only the owner reviews, with the code from the form, once the parent has ticked", async () => {
  const f = await kidForum();
  const { code, token, id } = await f.ask();
  assert.equal((await f.admin("admin/kid-requests")).status, 403);
  assert.equal((await f.admin(`admin/kid-requests/${id}/approve`, "POST", { code })).status, 403);
  const { requests, active } = (await f.owner("admin/kid-requests")).body;
  assert.equal(active, true);
  assert.deepEqual([requests[0].code, requests[0].parentEmail, requests[0].tickedAt], [code, PARENT, null]);
  const approve = (body) => f.owner(`admin/kid-requests/${id}/approve`, "POST", body);
  assert.equal((await approve({ code: "WRONG" })).status, 400);
  assert.equal((await approve({ code })).status, 409);
  await f.tick(token);
  assert.deepEqual((await approve({ code: ` ${code.toLowerCase()} ` })).body, { approved: true });
  const first = linkIn(f.mails.at(-1));
  await approve({ code });
  assert.equal(f.one("SELECT COUNT(*) AS n FROM parental_consents").n, 1, "approving again records nothing new");
  assert.equal((await f.guest("auth/kid-setup", "POST", { token: first })).status, 410, "the older setup link stops working");
  assert.equal((await f.owner("admin/kid-requests/999/approve", "POST", { code })).status, 404);
});

test("refusing deletes the request and closes a consent that was already recorded", async () => {
  const f = await kidForum();
  const { id, code } = await f.approved();
  assert.deepEqual((await f.owner(`admin/kid-requests/${id}/refuse`, "POST", { code })).body, { refused: true });
  assert.equal(f.one("SELECT COUNT(*) AS n FROM kid_requests").n, 0);
  assert.ok(f.one("SELECT closed_at FROM parental_consents").closed_at);
});

test("the setup link makes a kid account with its limits, once", async () => {
  const f = await kidForum();
  const { id, kid, setup, code } = await f.join();
  assert.equal((await kid("session")).body.user.username, "Kiddo");
  assert.deepEqual({ ...f.one("SELECT country, region, age_bracket FROM member_facts WHERE user_id = ?", id) }, { country: "US", region: "CA", age_bracket: "9-12" });
  const account = f.one("SELECT * FROM kid_accounts WHERE user_id = ?", id);
  assert.deepEqual([account.status, account.dms_allowed], ["live", 0]);
  assert.equal(await openEmail(f.env, userRow(id), account.parent_email), PARENT);
  assert.equal(f.one("SELECT user_id FROM parental_consents WHERE request_code = ?", code).user_id, id);
  assert.equal((await f.guest("auth/kid-setup", "POST", { token: setup })).status, 410);
  assert.equal((await kid("me", "PATCH", { bio: "hi" })).body.error, "kid accounts can't change that.");
});

test("a kid can't add their own recovery email, until they're 13", async () => {
  const f = await kidForum();
  const { id, kid } = await f.join();
  const letters = f.mails.length;
  // The password isn't theirs, so a 401 means the limit is gone and only the password stands in the way.
  const add = () => kid("me/email", "POST", { email: "kiddo@example.test", consent: true, currentPassword: madeUpPassword() });
  const refused = await add();
  assert.deepEqual([refused.status, refused.body.error], [403, "kid accounts can't change that."]);
  assert.equal(f.mails.length, letters);
  assert.equal(f.one("SELECT COUNT(*) AS n FROM email_tokens WHERE user_id = ?", id).n, 0);
  assert.equal((await kid("me/email")).body.canAdd, false);
  await f.change("turned_13", { confirm: true });
  assert.equal((await kid("me/email")).body.canAdd, true);
  assert.equal((await add()).status, 401);
});

test("a kid's forgotten password goes to the parent, and the answer never says so", async () => {
  const f = await kidForum();
  const { id, kid } = await f.join();
  const forgot = (identity) => f.guest("auth/password/forgot", "POST", { identity });
  assert.deepEqual((await forgot("Kiddo")).body, (await forgot("nobody-here")).body);
  const letter = f.mails.at(-1);
  assert.deepEqual([letter.to, letter.text.includes("Kiddo"), letter.subject.includes("http")], [[PARENT], true, false]);
  const token = /#reset=(\S+)/.exec(letter.text)[1];
  const letters = f.mails.length;
  for (const path of ["session", "me/email", "me/export"]) {
    const { status, body } = await kid(path);
    assert.deepEqual([status, JSON.stringify(body).includes(PARENT)], [200, false], path);
  }
  // The parent's address is sealed, so nothing can look it up, and one the kid saved before doesn't get links anymore.
  f.run("INSERT INTO account_emails (user_id, email, consent_version, verified_at, created_at) VALUES (?, 'kiddo@example.test', 'v', 1, 1)", id);
  await forgot(PARENT);
  await forgot("kiddo@example.test");
  assert.equal(f.mails.length, letters);
  assert.equal((await f.guest("auth/password/reset", "POST", { token, password: madeUpPassword() })).status, 200);
  assert.deepEqual([f.mails.at(-1).to, f.mails.at(-1).text.includes("just reset")], [[PARENT], true]);
  assert.equal((await kid("session")).body.user, null);
  assert.equal((await f.guest("auth/password/reset", "POST", { token, password: madeUpPassword() })).status, 400);
  assert.equal(f.one("SELECT COUNT(*) AS n FROM email_sends WHERE user_id = ?", id).n, 2);
});

test("a taken name or a weak password doesn't use the setup link up", async () => {
  const f = await kidForum();
  const { setup } = await f.approved();
  const pick = (username, password) => f.guest("auth/kid-setup", "POST", { token: setup, username, password });
  assert.equal((await pick("Kiddo", "short")).status, 400);
  assert.equal((await pick("Ann", madeUpPassword())).status, 409);
  assert.equal((await pick("Kiddo", madeUpPassword())).status, 201);
});

test("an account that can't get its limits isn't left behind", async () => {
  const f = await kidForum();
  const { setup } = await f.approved();
  f.run("CREATE TRIGGER no_kids BEFORE INSERT ON kid_accounts BEGIN SELECT RAISE(ABORT, 'no'); END");
  assert.equal((await f.guest("auth/kid-setup", "POST", { token: setup, username: "Kiddo", password: madeUpPassword() })).status, 500);
  assert.equal(f.one("SELECT COUNT(*) AS n FROM users WHERE username = 'Kiddo'").n, 0);
});

test("the parent's link comes by email and never says whose account it is", async () => {
  const f = await kidForum();
  const { id } = await f.join();
  const before = f.mails.length;
  for (const username of ["Ann", "nobody", "", 7]) assert.deepEqual((await f.guest("kids/parent/link", "POST", { username })).body, { ok: true });
  assert.equal(f.mails.length, before);
  const token = await f.parentLink();
  assert.deepEqual(f.mails.at(-1).to, [PARENT]);
  const { body } = await f.guest(`kids/parent?token=${token}`);
  assert.deepEqual([body.username, body.status, body.consents.length, body.changes], ["Kiddo", "live", 1, []]);
  assert.equal(body.data.format, "wempos-forum-export");
  for (let i = 0; i < 6; i += 1) await f.parentLink();
  assert.equal(f.one("SELECT COUNT(*) AS n FROM kid_tokens WHERE user_id = ?", id).n, 5, "five live links at most");
});

test("asking for a parent link or a reset link costs the same work for a kid, a non-kid and a stranger", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  // If a real kid's username made the reply do more database work than an
  // ordinary member's or a made-up name's, a timer could tell apart which
  // accounts belong to children. So the foreground must cost the same for all.
  const f = await kidForum();
  await f.join(); // a real kid, "Kiddo"
  const ORIGIN = "https://forum.test";
  const { setCookie, csrfToken } = await createSession(new Request(ORIGIN), f.env, null);
  const headers = {
    Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json",
    Cookie: setCookie.split(";")[0], "X-CSRF-Token": csrfToken,
  };
  const database = f.env.FORUM_DB;
  const realPrepare = database.prepare.bind(database);
  // Count only the foreground: the queries that run before the reply resolves.
  // The deferred task (ctx.waitUntil) is collected, not run while counting, so
  // a real kid's token+mail work is left out, exactly as a timer can't see it.
  const foregroundCost = async (path, body) => {
    const background = [];
    let n = 0;
    database.prepare = (sql) => (n += 1, realPrepare(sql));
    try {
      const reply = await worker.fetch(
        new Request(`${ORIGIN}/api/${path}`, { method: "POST", headers, body: JSON.stringify(body) }),
        f.env, { waitUntil: (task) => background.push(task) });
      assert.deepEqual(await reply.json(), { ok: true });
    } finally {
      database.prepare = realPrepare;
    }
    await Promise.all(background);
    return n;
  };
  // "Ann" is an ordinary member; "nobody" is no account at all.
  for (const [path, field] of [["kids/parent/link", "username"], ["auth/password/forgot", "identity"]]) {
    await foregroundCost(path, { [field]: "warmup" }); // settle the rate-limit bucket before measuring
    const kid = await foregroundCost(path, { [field]: "Kiddo" });
    for (const other of ["Ann", "nobody"]) {
      assert.equal(await foregroundCost(path, { [field]: other }), kid,
        `${path} for "${other}" must do the same foreground database work as for a kid account`);
    }
  }
});

test("each change uses its link up, is logged and does what it says", async () => {
  const f = await kidForum();
  const { id, kid } = await f.join();
  const account = () => f.one("SELECT status FROM kid_accounts WHERE user_id = ?", id);
  const token = await f.parentLink();
  assert.deepEqual((await f.guest("kids/parent", "POST", { token, action: "suspend" })).body, { ok: true, done: "suspend" });
  assert.equal((await f.guest("kids/parent", "POST", { token, action: "resume" })).status, 410);
  assert.equal((await kid("posts", "POST", { body: "hello there", board: "general" })).body.error, "your grown-up paused this account for now. you can still read.");
  await f.change("resume");
  assert.equal(account().status, "live");
  for (const action of ["nope", "allow_dms", "constructor", undefined]) assert.equal((await f.change(action)).body.error, "pick one of the parent page's actions.");
  assert.deepEqual(f.run("SELECT change FROM kid_limit_log ORDER BY id").map((row) => row.change), ["suspend", "resume"]);
});

test("a kid who turned 13 becomes an ordinary member", async () => {
  const f = await kidForum();
  const { id, kid } = await f.join();
  assert.equal((await f.change("turned_13")).status, 400);
  assert.equal((await f.change("turned_13", { confirm: true })).status, 200);
  assert.equal(f.one("SELECT age_bracket FROM member_facts WHERE user_id = ?", id).age_bracket, "13-15");
  assert.equal(f.one("SELECT COUNT(*) AS n FROM kid_accounts").n + f.one("SELECT COUNT(*) AS n FROM kid_tokens").n, 0);
  assert.ok(f.one("SELECT closed_at FROM parental_consents").closed_at);
  assert.equal((await kid("me", "PATCH", { bio: "hi" })).status, 200);
});

test("deleting takes the account and the kid's words, and keeps only the closed consent", async () => {
  const f = await kidForum();
  const { id } = await f.join();
  f.post(10, id, { body: "the kid's words" });
  f.post(11, ANN, { parent: 10, body: "ann's reply" });
  assert.equal((await f.change("delete")).status, 400);
  assert.deepEqual((await f.change("delete", { confirm: true })).body, { ok: true, done: "delete" });
  assert.equal(f.one("SELECT COUNT(*) AS n FROM users WHERE id = ?", id).n, 0);
  assert.equal(f.one("SELECT COUNT(*) AS n FROM post_archive").n, 0, "no copy of anyone's words");
  const consent = f.one("SELECT * FROM parental_consents");
  assert.ok(consent.revoked_at && consent.closed_at);
});

test("a legal hold stops a parent's delete, whole", async () => {
  const f = await kidForum();
  const { id } = await f.join();
  f.run("INSERT INTO legal_holds (target_kind, target_id, created_by, created_at) VALUES ('user', ?, ?, ?)", id, OWNER, NOW);
  const refused = await f.change("delete", { confirm: true });
  assert.deepEqual([refused.status, refused.body.code], [409, "legal_hold"]);
  assert.equal(f.one("SELECT revoked_at FROM parental_consents").revoked_at, null);
});

test("the parent's page keeps working while kid accounts are off", async () => {
  const f = await kidForum();
  await f.join();
  f.setting("setting.kid_accounts_enabled", false);
  assert.equal((await f.change("suspend")).status, 200);
});

test("the daily clean-up drops what ran out and keeps the rest", async () => {
  const f = await kidForum();
  const add = (code, status, at) => f.run("INSERT INTO kid_requests (code, parent_email, region, status, created_at, approved_at) VALUES (?, 'x', 'CA', ?, ?, ?)",
    code, status, at, status === "approved" ? at : null);
  const consent = (code, closedAt = null) => f.run(
    "INSERT INTO parental_consents (request_code, method, public_posts_ok, dms_ok, reviewer_id, consented_at, closed_at) VALUES (?, 'signed_form', 1, 0, ?, 1, ?)", code, OWNER, closedAt);
  add("OLDCODE", "waiting", NOW - 15 * DAY);
  add("NEWCODE", "parent_ticked", NOW - 13 * DAY);
  add("OLDOKAY", "approved", NOW - 15 * DAY);
  add("NEWOKAY", "approved", NOW - 13 * DAY);
  consent("OLDOKAY");
  consent("NEWOKAY");
  consent("ANCIENT", NOW - 3 * 365 * DAY - 60);
  consent("RECENT", NOW - 3 * 365 * DAY + 60);
  await pruneKidRequests(f.env);
  assert.deepEqual(f.run("SELECT code FROM kid_requests ORDER BY code").map((row) => row.code), ["NEWCODE", "NEWOKAY"]);
  assert.deepEqual(f.run("SELECT request_code AS code, closed_at IS NULL AS open FROM parental_consents ORDER BY id").map((row) => [row.code, row.open]),
    [["OLDOKAY", 0], ["NEWOKAY", 1], ["RECENT", 0]]);
});

test("a sealed address opens only for its own row", async () => {
  const env = { PASSWORD_PEPPER: PEPPER };
  const box = await sealEmail(env, requestRow("ABC"), PARENT);
  assert.equal(await openEmail(env, requestRow("ABC"), box), PARENT);
  for (const [row, stored] of [[requestRow("ABD"), box], [userRow(1), box], [requestRow("ABC"), box.slice(0, -4)], [requestRow("ABC"), "peb1."], [requestRow("ABC"), PARENT], [requestRow("ABC"), null]]) {
    assert.equal(await openEmail(env, row, stored), null);
  }
  await assert.rejects(sealEmail({}, requestRow("ABC"), PARENT), /PASSWORD_PEPPER is missing/);
});
