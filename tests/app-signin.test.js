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

// Signing in to the forum's apps through the browser: who gets a session, what
// it may do, and everything that has to end it.
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { test } from "node:test";
import worker from "../worker.js";
import { hashPassword } from "../api/core/passwords.js";
import { APP_NAMES, appReturnAddress, readAppRequest } from "../public/js/shared/app-signin.js";
import { ADMIN, ANN, BANNED, BOB, NOW, OWNER, forum } from "./helpers/forum.js";
import { TOTP_SECRET } from "./write-prover/world.js";
import { MOST_APPS } from "../api/core/app-sessions.js";
import { totpCode } from "./write-prover/recipes.js";
import { png } from "./helpers/png.js";

const PASSWORD = "correct horse battery";
const ORIGIN = "https://forum.test";
const CLIENT = { "X-Wempo-Client": "cli/1.0.0" };

/** What an app makes for one try. */
function newTry(more = {}) {
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  return { verifier, ask: { app: "cli", challenge, state: randomBytes(16).toString("base64url"), port: "43210", device: "Fedora laptop", ...more } };
}
const typed = (more) => { const one = newTry(more); delete one.ask.port; return one; };

async function setup() {
  const f = await forum();
  f.switchOn("app-sign-in");
  f.env.PASSWORD_PEPPER = "p".repeat(40);
  const { salt, hash, version } = await hashPassword(PASSWORD, f.env.PASSWORD_PEPPER);
  f.run("UPDATE users SET password_salt = ?, password_hash = ?, password_version = ?", salt, hash, version);
  f.run("UPDATE users SET totp_secret = ? WHERE totp_enabled = 1", TOTP_SECRET);
  /** A request the way an app sends it: no browser headers. */
  const send = async (path, method, body, headers = {}) => {
    const isRaw = body instanceof FormData;
    const reply = await worker.fetch(new Request(ORIGIN + path, {
      method, headers: { ...CLIENT, ...(isRaw ? {} : { "Content-Type": "application/json" }), ...headers }, body: isRaw ? body : body && JSON.stringify(body),
    }), f.env, { waitUntil: () => {} });
    const text = await reply.text();
    return { status: reply.status, headers: reply.headers, body: text && JSON.parse(text) };
  };
  const redeem = (verifier, code, headers) => send("/api/app-signin/redeem", "POST", { verifier, code }, headers);
  const approve = (asker, { ask }, more = {}) => asker("app-signin/approve", "POST", { ...ask, ...more });
  const codeFrom = (answer) => new URL(answer.body.to).searchParams.get("code");
  /** The app's own asker, from what redeem gave it. */
  const appWith = (answer) => {
    const headers = { Origin: ORIGIN, Cookie: answer.headers.get("Set-Cookie").split(";")[0], "X-CSRF-Token": answer.body.csrfToken };
    return (path, method = "GET", body = undefined, more = {}) => send("/api/" + path, method, body, { ...headers, ...more });
  };
  const signIn = async (asker, more, proof) => {
    const one = newTry(more);
    const yes = await approve(asker, one, proof);
    assert.equal(yes.status, 200, JSON.stringify(yes.body));
    const answer = await redeem(one.verifier, codeFrom(yes));
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    return { answer, app: appWith(answer) };
  };
  const proof = () => ({ currentPassword: PASSWORD, code: totpCode() });
  const freshCode = () => f.run("DELETE FROM totp_used_steps");
  return { ...f, send, redeem, approve, codeFrom, appWith, signIn, proof, freshCode };
}

test("what an app may ask for, and where the answer goes", () => {
  const read = (ask) => readAppRequest((name) => ask[name] ?? null);
  const { ask } = newTry();
  assert.equal(appReturnAddress(read(ask), { code: "c" }), `http://127.0.0.1:43210/?code=c&state=${ask.state}`);
  assert.equal(appReturnAddress(read({ ...ask, app: "mobile", port: "" }), { error: "denied" }), `wempos-forum://app-signin?error=denied&state=${ask.state}`);
  assert.equal(appReturnAddress(read({ ...ask, app: "admin", port: "" }), { code: "c" }), `wempos-forum-admin://app-signin?code=c&state=${ask.state}`);
  assert.equal(read({ ...ask, app: "admin", port: "" }).wantsDesk, true);
  assert.equal(read({ ...ask, port: "" }).isTyped, true);
  const bad = [
    { app: "evil" }, { app: "constructor" }, { app: "" }, { challenge: "short" }, { state: "x" }, { state: "a b".repeat(10) },
    { port: "80" }, { port: "65536" }, { port: "43210@evil.example" }, { port: "1e4" }, { app: "mobile" }, { desk: "yes" }, { port: "", desk: "1" },
  ];
  for (const more of bad) assert.equal(read({ ...ask, ...more }), null, JSON.stringify(more));
  assert.equal(read({ ...ask, device: " a\u202Eb\u0000\n" + "c".repeat(60) }).device, "ab" + "c".repeat(38));
  assert.deepEqual(Object.keys(APP_NAMES), ["cli", "desktop", "mobile", "admin"]);
});

test("a member says yes, and the app gets a session of its own", async () => {
  const { ann, guest, signIn, run, send } = await setup();
  assert.deepEqual((await guest("app-signin")).body, { version: 1 });
  const { answer, app } = await signIn(ann);
  assert.deepEqual([answer.body.user.username, answer.body.app.name, answer.body.app.device, answer.body.app.desk], ["Ann", "cli", "Fedora laptop", false]);
  assert.match(answer.headers.get("Set-Cookie"), /^__Host-wempo_session=app_/);

  const session = await app("session");
  assert.deepEqual([session.body.user.username, session.body.app], ["Ann", answer.body.app]);
  assert.equal("app" in (await ann("session")).body, false);
  assert.equal((await app("posts", "POST", { body: "hi from my terminal", board: "general" })).status, 201);
  assert.equal((await send("/api/posts", "POST", { body: "no token" }, { Origin: ORIGIN, Cookie: answer.headers.get("Set-Cookie").split(";")[0] })).status, 403, "the CSRF token still counts");

  const [note] = run("SELECT label FROM notifications WHERE user_id = ?", ANN);
  assert.match(note.label, /CLI \(it calls itself "Fedora laptop"\) just signed in/);
  assert.equal(run("SELECT COUNT(*) AS n FROM app_signin_codes")[0].n, 0);
  assert.doesNotMatch(JSON.stringify(run("SELECT * FROM app_sessions")), /app_[\w-]{43}/, "the token itself is never stored");
  assert.equal((await app("auth/logout", "POST")).status, 204);
  assert.equal((await app("session")).body.user, null);
});

test("however long a device's name is, the notice still says what to do if it wasn't you", async () => {
  const { owner, signIn, run, proof, freshCode } = await setup();
  for (const [device, begins] of [["W".repeat(40), "WWW"], ["\u{1F600}".repeat(40), "\u{1F600}"]]) {
    for (const ask of [{ app: "desktop", desk: "1" }, { app: "cli" }]) {
      freshCode();
      await signIn(owner, { ...ask, device }, ask.desk ? proof() : {});
      const { label } = run("SELECT label FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 1", OWNER)[0];
      assert.ok(label.length <= 200, `${label.length}: ${label}`);
      assert.ok(label.includes(`(it calls itself "${begins}`), label);
      assert.match(label, /"\) just signed in .* wasn't you\? sign it out in settings > security and change your password\.$/);
      assert.ok(label.isWellFormed(), "no half of a letter");
    }
  }
});

test("a code works once, for the app that asked, and only for a while", async () => {
  const { ann, approve, redeem, codeFrom, run } = await setup();
  const one = newTry();
  const code = codeFrom(await approve(ann, one));
  assert.equal((await redeem(newTry().verifier, code)).body.code, "app_code_gone", "somebody who only saw the code");
  assert.equal((await approve(ann, one)).status, 409, "one yes for each try");
  assert.equal((await redeem(one.verifier, "nope")).body.code, "app_code_wrong");
  const [first, second] = await Promise.all([redeem(one.verifier, code), redeem(one.verifier, code)]);
  assert.deepEqual([first.status, second.status].sort(), [200, 400]);
  assert.equal(run("SELECT COUNT(*) AS n FROM app_sessions")[0].n, 1);

  const late = newTry();
  const lateCode = codeFrom(await approve(ann, late));
  run("UPDATE app_signin_codes SET expires_at = ?", NOW - 1);
  assert.equal((await redeem(late.verifier, lateCode)).body.code, "app_code_gone");
});

test("a typed code forgives how it's typed, not five wrong guesses", async () => {
  const { ann, approve, redeem } = await setup();
  const one = typed();
  const { body } = await approve(ann, one);
  assert.match(body.code, /^[A-HJ-NP-Z2-9]{5}-[A-HJ-NP-Z2-9]{5}$/);
  assert.equal((await redeem(one.verifier, ` ${body.code.toLowerCase().replace("-", " ")} `)).status, 200);

  const two = typed();
  const second = (await approve(ann, two)).body.code;
  const guesses = [];
  for (let guess = 0; guess < 5; guess += 1) guesses.push((await redeem(two.verifier, "AAAAA-AAAAA")).body.code);
  assert.deepEqual(guesses, [...Array(4).fill("app_code_wrong"), "app_code_gone"]);
  assert.equal((await redeem(two.verifier, second)).body.code, "app_code_gone", "the right one is too late now");
});

test("a kid account signs in on its own device, never with a code to pass on", async () => {
  const { bob, run, approve, signIn } = await setup();
  run("INSERT INTO kid_accounts (user_id, parent_email, status, created_at, updated_at) VALUES (?, 'x', 'live', ?, ?)", BOB, NOW, NOW);
  assert.equal((await approve(bob, typed())).status, 403);
  await signIn(bob, { app: "mobile", port: undefined });
});

test("only the website says yes, and only for somebody who may sign in", async () => {
  const { ann, bob, guest, as, signIn, approve, redeem, codeFrom, run } = await setup();
  assert.equal((await approve(guest, newTry())).status, 401);
  assert.equal((await approve(await as(BANNED), newTry())).status, 403);
  assert.equal((await approve(ann, newTry({ port: "80" }))).status, 400);
  const { app } = await signIn(ann);
  assert.equal((await app("app-signin/approve", "POST", newTry().ask)).body.code, "app_session_not_allowed");

  const one = newTry();
  const code = codeFrom(await approve(bob, one));
  assert.equal((await redeem(one.verifier, code, { "Sec-Fetch-Site": "cross-site" })).status, 403, "a page can't ask");
  assert.equal((await redeem(one.verifier, code, { "X-Wempo-Client": "" })).status, 403);
  run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', ?, ?)", BOB, OWNER, NOW);
  assert.equal((await redeem(one.verifier, code)).status, 403, "banned in the meantime");
});

test("a yes ends with the website session that gave it", async () => {
  const { ann, as, approve, redeem, codeFrom } = await setup();
  const stolen = await as(ANN);
  const one = newTry();
  const code = codeFrom(await approve(stolen, one));
  await ann("me/sessions/sign-out-others", "POST", {});
  assert.equal((await redeem(one.verifier, code)).body.code, "app_code_gone");
});

test("a changed mind ends a waiting yes, also in the browser that gave it", async () => {
  const { ann, approve, redeem, codeFrom } = await setup();
  for (const change of [
    () => ann("me/sessions/sign-out-others", "POST", {}),
    () => ann("me/password", "PATCH", { currentPassword: PASSWORD, newPassword: "another long password" }),
  ]) {
    const one = newTry();
    const code = codeFrom(await approve(ann, one));
    assert.equal((await change()).status, 200);
    assert.equal((await redeem(one.verifier, code)).body.code, "app_code_gone");
  }
});

test("a member has 20 apps at most, however many yeses are waiting", async () => {
  const { ann, approve, redeem, codeFrom, run } = await setup();
  const waiting = [];
  for (let i = 0; i < MOST_APPS + 2; i += 1) {
    const one = newTry();
    waiting.push([one.verifier, codeFrom(await approve(ann, one))]);
  }
  const answers = [];
  for (const [verifier, code] of waiting) answers.push((await redeem(verifier, code)).status);
  assert.deepEqual([answers.filter((status) => status === 200).length, answers.slice(MOST_APPS)], [MOST_APPS, [400, 400]]);
  assert.equal(run("SELECT COUNT(*) AS n FROM app_sessions")[0].n, MOST_APPS);
  assert.equal(run("SELECT COUNT(*) AS n FROM app_signin_codes")[0].n, 0);
});

test("staff are plain members in an app without the admin tools", async () => {
  const { owner, signIn, run } = await setup();
  const { answer, app } = await signIn(owner);
  run("INSERT INTO notifications (user_id, created_at, label) VALUES (?, ?, 'takeitdown:new')", OWNER, NOW);
  const labels = async (asker) => (await asker("me/notifications")).body.notifications.map(({ label }) => label);
  assert.equal((await labels(owner)).includes("takeitdown:new"), true);
  assert.equal((await labels(app)).includes("takeitdown:new"), false);
  assert.equal(answer.body.user.role, "member");
  assert.equal((await app("session")).body.user.role, "member");
  assert.equal((await app("admin/actions")).status, 403);
  assert.equal((await app(`admin/users/${ADMIN}/demote`, "POST", {})).status, 403);
  assert.equal(run("SELECT role FROM users WHERE id = ?", ADMIN)[0].role, "moderator");
});

test("the admin tools in an app take staff, two-step sign-in, the password and a code", async () => {
  const { owner, ann, admin, approve, signIn, proof, run, redeem, codeFrom } = await setup();
  const desk = { app: "admin", port: undefined };
  assert.equal((await approve(ann, newTry(desk), proof())).status, 403);
  assert.equal((await approve(owner, newTry(desk))).status, 401);
  assert.equal((await approve(owner, newTry(desk), { currentPassword: PASSWORD })).status, 400);
  assert.equal((await approve(owner, newTry(desk), { ...proof(), currentPassword: "wrong" })).status, 401);
  assert.equal((await approve(owner, typed({ desk: "1" }), proof())).status, 400, "never with a typed code");

  const { answer, app } = await signIn(owner, desk, proof());
  assert.deepEqual([answer.body.user.role, answer.body.app.desk], ["owner", true]);
  const days = (Date.parse(answer.body.app.expiresAt) / 1000 - NOW) / 86400;
  assert.ok(days > 6.9 && days < 7.1, `${days} days`);
  assert.equal((await app("admin/actions")).status, 200);
  assert.match(run("SELECT label FROM notifications WHERE user_id = ? ORDER BY id DESC", OWNER)[0].label, /with admin tools/);

  // Two-step off, or not staff any more, before the app picks it up.
  const one = newTry(desk);
  const code = codeFrom(await approve(admin, one, proof()));
  run("UPDATE users SET role = 'member' WHERE id = ?", ADMIN);
  assert.equal((await redeem(one.verifier, code)).body.code, "app_code_gone");
});

test("what asks for the password stays on the website", async () => {
  const { owner, signIn, switchOn, proof, run } = await setup();
  for (const id of ["user-api-keys", "webhooks"]) switchOn(id);
  const { app } = await signIn(owner, { app: "desktop", desk: "1" }, proof());
  const refused = [
    ["PATCH", "me/password"], ["POST", "me/delete"], ["POST", "me/email"], ["DELETE", "me/email"], ["POST", "me/totp/setup"], ["POST", "me/totp/disable"],
    ["POST", "me/passkeys/options"], ["POST", "me/passkeys"], ["DELETE", "me/passkeys/1"], ["POST", "me/sessions/sign-out-others"], ["POST", `admin/users/${ANN}/promote`], ["POST", "me/accounts-v2/upgrade"], ["POST", "ownership/offer"], ["POST", "ownership/accept"],
    ["POST", "api-keys"], ["POST", "webhooks"], ["POST", "app-signin/approve"],
  ];
  for (const [method, path] of refused) {
    const { status, body } = await app(path, method, { name: "x", scopes: ["whoami"] });
    assert.deepEqual([status, body.code], [403, "app_session_not_allowed"], `${method} ${path}`);
    assert.match(body.error, /website/);
  }
  assert.equal((await app("api-keys")).status, 200, "looking is fine");
  run("INSERT INTO api_keys (id, user_id, name, token_hash, token_prefix, scopes, created_at) VALUES (9, ?, 'k', 'h', 'x', 'whoami', ?)", OWNER, NOW);
  assert.equal((await app("api-keys/9", "DELETE")).status, 200, "so is taking one away");
});

test("the list shows the apps, and signing one out ends it", async () => {
  const { ann, bob, signIn } = await setup();
  const { answer, app } = await signIn(ann);
  const { id } = answer.body.app;
  const [shown] = (await ann("me/apps")).body.apps;
  assert.deepEqual([shown.id, shown.name, shown.device, shown.desk, shown.current], [id, "cli", "Fedora laptop", false, false]);
  assert.equal((await app("me/apps")).body.apps[0].current, true);
  assert.deepEqual((await bob("me/apps")).body.apps, []);
  assert.equal((await bob(`me/apps/${id}`, "DELETE")).status, 404);
  assert.equal((await app("session")).body.user.username, "Ann");
  assert.equal((await ann(`me/apps/${id}`, "DELETE")).status, 200);
  assert.equal((await app("session")).body.user, null);
});

test("a new password, a ban and the module's switch each end every app", async () => {
  const { ann, bob, owner, signIn, run, switchOn } = await setup();
  const first = await signIn(ann);
  assert.equal((await ann("me/password", "PATCH", { currentPassword: PASSWORD, newPassword: "another long password" })).status, 200);
  assert.equal((await first.app("session")).body.user, null);

  const second = await signIn(bob);
  assert.equal((await bob("me/sessions/sign-out-others", "POST", {})).body.signedOut, 1);
  assert.equal((await second.app("session")).body.user, null);
  assert.equal(run("SELECT COUNT(*) AS n FROM app_sessions")[0].n, 0);

  const third = await signIn(owner);
  run("DELETE FROM instance_modules WHERE id = 'app-sign-in'");
  switchOn("webhooks"); // forgets the remembered switches
  assert.equal((await third.app("session")).body.user, null);
  assert.equal((await owner("app-signin")).status, 404);
});

test("behind Anubis the app gets its session, and a made-up one gets nothing", async () => {
  const { env, ann, signIn, send, appWith, run } = await setup();
  const { answer } = await signIn(ann);
  env.CAPTCHA = "anubis";
  env.ANUBIS = { getByName: () => ({ fetch: async () => new Response(null, { status: 401 }) }) };
  assert.equal((await send("/api/app-signin", "GET")).status, 200);
  assert.equal((await send("/api/app-signin/redeem", "POST", { verifier: newTry().verifier, code: "x" })).body.code, "app_code_gone");
  const app = appWith(answer);
  assert.equal((await app("session")).body.user.username, "Ann");
  const made = await app("posts", "POST", { body: "from behind the wall", board: "general" });
  assert.equal(made.status, 201);
  assert.equal((await app(`posts/${made.body.id}/replies`, "POST", { body: "and a reply" })).status, 201);
  const picture = new FormData();
  picture.set("file", new Blob([png()], { type: "image/png" }), "a.png");
  assert.notEqual((await app(`posts/${made.body.id}/attachments`, "POST", picture)).status, 401, "a picture gets as far as the picture rules");

  const madeUp = { Cookie: `__Host-wempo_session=app_${"x".repeat(43)}` };
  for (const path of ["/api/session", "/api/posts"]) assert.deepEqual([(await send(path, "GET", undefined, madeUp)).status], [401]);
  run("DELETE FROM sessions WHERE token_hash IN (SELECT token_hash FROM app_sessions)");
  assert.equal((await app("session")).body.error, "captcha required", "an ended session is nobody again");
});

test("an app can't turn its session into a website one on the admin host", async () => {
  const { env, owner, signIn, proof } = await setup();
  const { answer } = await signIn(owner, { app: "admin", port: undefined }, proof());
  env.SITE_ORIGIN = ORIGIN;
  env.ADMIN_ORIGIN = "https://admin.forum.test";
  const trip = await worker.fetch(new Request(`${ORIGIN}/admin-handoff/issue?state=${"s".repeat(32)}`, {
    headers: { Cookie: answer.headers.get("Set-Cookie").split(";")[0] },
  }), env, { waitUntil: () => {} });
  assert.deepEqual([trip.status, trip.headers.get("Location")], [302, "/"]);
});
