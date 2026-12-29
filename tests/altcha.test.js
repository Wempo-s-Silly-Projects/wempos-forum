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

// The Altcha proof-of-work gate for native clients (docs/native-clients.md):
// a declared client is challenged, solves it, and rides the answer; browsers
// keep Anubis untouched; sign-in and sign-up demand the answer in the body.

import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import { test } from "node:test";
import worker from "../worker.js";
import { altchaConfigured, captchaConfigured } from "../api/core/captcha.js";
import { createSession } from "../api/core/auth.js";
import { ANN, forum } from "./helpers/forum.js";

const ORIGIN = "https://forum.test";
const CLIENT = { "X-Wempo-Client": "desktop-rust/0.1.0" };
const SECRET = "test-secret";

/** An altcha forum with a light difficulty, so tests brute-force fast. */
async function altchaForum(extra = {}) {
  const small = await forum();
  small.env.CAPTCHA = "altcha";
  small.env.ALTCHA_SECRET = SECRET;
  small.env.ALTCHA_DIFFICULTY = "2000";
  Object.assign(small.env, extra);
  return small;
}

/** The brute force a real client does (in Rust; here in node). */
function solve(challenge) {
  for (let number = 0; number <= challenge.maxnumber; number += 1) {
    const digest = createHash("sha256").update(challenge.salt + String(number)).digest("hex");
    if (digest === challenge.challenge.toLowerCase()) return number;
  }
  return null;
}

/** The payload a client sends back: base64(JSON) over the echoed fields. */
const solutionOf = (challenge, number) =>
  Buffer.from(
    JSON.stringify({ algorithm: challenge.algorithm, challenge: challenge.challenge, number, salt: challenge.salt, signature: challenge.signature }),
  ).toString("base64");

/** The gate, as a native client sees it. */
const gate = (env, path = "/api/version", headers = {}) =>
  worker.fetch(new Request(ORIGIN + path, { headers }), env, {});

test("a declared client is challenged with a well-formed altcha challenge", async () => {
  const { env } = await altchaForum();
  const reply = await gate(env, "/api/version", CLIENT);
  assert.equal(reply.status, 403);
  const body = await reply.json();
  assert.equal(body.error, "captcha required");
  assert.equal(body.code, "captcha_required");
  assert.equal(body.algorithm, "SHA-256");
  assert.match(body.challenge, /^[0-9a-f]{64}$/);
  assert.match(body.salt, /^[0-9a-f]+-\d{10}$/);
  assert.ok(body.maxnumber >= 1000);
  // The signature is the server's HMAC over salt and target: the client can
  // trust the challenge came from this forum, and the server can verify the
  // echo later without any stored state.
  const expected = createHmac("sha256", SECRET).update(body.salt + body.challenge).digest("base64url");
  assert.equal(body.signature, expected);
  const number = solve(body);
  assert.ok(number !== null && number <= body.maxnumber, "the challenge is solvable");
});

test("a solved challenge rides the next request through the gate", async () => {
  const { env } = await altchaForum();
  const challenge = await (await gate(env, "/api/version", CLIENT)).json();
  const solution = solutionOf(challenge, solve(challenge));
  const ok = await gate(env, "/api/version", { ...CLIENT, "X-Altcha-Solution": solution });
  assert.equal(ok.status, 200);
  // The same answer keeps proving work on later requests until it expires.
  const again = await gate(env, "/api/version", { ...CLIENT, "X-Altcha-Solution": solution });
  assert.equal(again.status, 200);
});

test("a tampered or stale answer is refused with a fresh challenge", async () => {
  const { env } = await altchaForum();
  const challenge = await (await gate(env, "/api/version", CLIENT)).json();
  const number = solve(challenge);

  // Wrong number: the hash won't match.
  const lied = await gate(env, "/api/version", { ...CLIENT, "X-Altcha-Solution": solutionOf(challenge, number + 1) });
  assert.equal(lied.status, 403);
  assert.notEqual((await lied.json()).salt, challenge.salt, "a fresh challenge comes with the refusal");

  // Forged signature: not this server's HMAC.
  const forged = Buffer.from(JSON.stringify({ ...challenge, number, signature: "forged" })).toString("base64");
  assert.equal((await gate(env, "/api/version", { ...CLIENT, "X-Altcha-Solution": forged })).status, 403);

  // Expired salt: the expiry embedded in it has passed.
  const { issueChallenge } = await import("../api/core/altcha.js");
  const stale = await issueChallenge(env, Math.floor(Date.now() / 1000) - 7200);
  const staleSolution = solutionOf(stale, solve(stale));
  assert.equal((await gate(env, "/api/version", { ...CLIENT, "X-Altcha-Solution": staleSolution })).status, 403);

  // Nonsense isn't a crash, just a no.
  assert.equal((await gate(env, "/api/version", { ...CLIENT, "X-Altcha-Solution": "not base64 at all" })).status, 403);
  assert.equal((await gate(env, "/api/version", { ...CLIENT, "X-Altcha-Solution": "" })).status, 403);
});

test("browsers and undeclared callers keep their old path", async () => {
  const { env } = await altchaForum();
  // No client header: not altcha's caller. With no ANUBIS binding the gate
  // is open (fail-open, as today), and the answer shape is unchanged.
  const browser = await gate(env);
  assert.equal(browser.status, 200);
  // A declared header makes a caller altcha's business even when the value
  // lies: a liar solves a proof-of-work instead of browsing free.
  const liar = await gate(env, "/api/version", { "X-Wempo-Client": "totally-a-browser/1.0" });
  assert.equal(liar.status, 403);
});

test("in anubis mode a declared client gets no altcha challenge", async () => {
  // The default mode with no ANUBIS binding: the pre-altcha behaviour for a
  // native client — the gate is open, and no altcha challenge is issued.
  const small = await forum();
  const reply = await gate(small.env, "/api/version", CLIENT);
  assert.equal(reply.status, 200);
});

test("altcha mode keeps Anubis running for browsers when it is bound", () => {
  const binding = { getByName: () => ({}) };
  assert.equal(captchaConfigured({ CAPTCHA: "altcha", ANUBIS: binding }), true, "Anubis still guards browsers");
  assert.equal(captchaConfigured({ CAPTCHA: "altcha" }), false, "no binding, no Anubis — the gate fails open as documented");
  assert.equal(captchaConfigured({ CAPTCHA: "anubis", ANUBIS: binding }), true);
  assert.equal(captchaConfigured({ CAPTCHA: "off", ANUBIS: binding }), false);
  assert.equal(altchaConfigured({ CAPTCHA: "altcha", ALTCHA_SECRET: SECRET }), true);
  assert.equal(altchaConfigured({ CAPTCHA: "altcha" }), false, "no secret, no gate: declared clients fall back to Anubis's answer");
  assert.equal(altchaConfigured({ CAPTCHA: "anubis", ALTCHA_SECRET: SECRET }), false);
});

/** A guest session's cookie and CSRF, the way a browser holds them. */
async function guestSession(env) {
  const reply = await worker.fetch(new Request(ORIGIN + "/api/session"), env, {});
  return {
    cookie: reply.headers.get("Set-Cookie")?.split(";")[0] ?? "",
    csrf: (await reply.json()).csrfToken,
  };
}

test("sign-in demands the solved payload in the body before any username oracle", async () => {
  const small = await altchaForum();
  small.env.PASSWORD_PEPPER = "pepper ".repeat(6);
  const challenge = await (await gate(small.env, "/api/version", CLIENT)).json();
  const solution = solutionOf(challenge, solve(challenge));
  const { cookie, csrf } = await guestSession(small.env);
  const headers = {
    ...CLIENT,
    Cookie: cookie,
    Origin: ORIGIN,
    "Content-Type": "application/json",
    "X-CSRF-Token": csrf,
    "X-Altcha-Solution": solution,
  };
  const noAltcha = await worker.fetch(new Request(ORIGIN + "/api/auth/login", {
    method: "POST", headers, body: JSON.stringify({ username: "Ann", password: "whatever" }),
  }), small.env, {});
  assert.equal(noAltcha.status, 403);
  assert.equal((await noAltcha.json()).code, "captcha_required");

  const wrongPassword = await worker.fetch(new Request(ORIGIN + "/api/auth/login", {
    method: "POST", headers, body: JSON.stringify({ username: "Ann", password: "whatever", altcha: solution }),
  }), small.env, {});
  // The altcha answer was accepted; the sign-in itself ran and refused the
  // password — proof the hook sits in front of the credential check.
  assert.equal(wrongPassword.status, 401);
  assert.equal((await wrongPassword.json()).error, "that username or password isn't right.");
});

test("sign-up demands the solved payload too", async () => {
  const small = await altchaForum();
  const { cookie, csrf } = await guestSession(small.env);
  const noAltcha = await worker.fetch(new Request(ORIGIN + "/api/auth/register", {
    method: "POST",
    headers: { ...CLIENT, Cookie: cookie, Origin: ORIGIN, "Content-Type": "application/json", "X-CSRF-Token": csrf },
    body: JSON.stringify({ username: "newcomer", password: "not-a-valid-one" }),
  }), small.env, {});
  assert.equal(noAltcha.status, 403);
  assert.equal((await noAltcha.json()).code, "captcha_required");
});

test("a signed-in declared client is never challenged", async () => {
  const { env } = await altchaForum();
  // Ann signs in like any member (no altcha — members passed the gate before
  // they had a session) and then reads with the client header: no challenge.
  const session = await createSession(new Request(ORIGIN + "/api/version"), env, Number(ANN), null, true);
  assert.ok(session, "Ann is approved and unbanned");
  const reply = await gate(env, "/api/version", { ...CLIENT, Cookie: session.setCookie.split(";")[0] });
  assert.equal(reply.status, 200);
});
