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

// Wempo Accounts SSO redeem: a member with the forum's 2FA on must pass the
// TOTP step, exactly as on the password login. Accounts signs in against the
// same users row but never checks the forum's TOTP.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.mjs";
import { ORIGIN, call, seedUser } from "./helpers/seed.mjs";
import { FORUM_SIGN_IN_PATH, SSO_TOTP_CHALLENGE_KEY, redeemReturnTicket } from "../public/js/sso.js";

const CODE = "a".repeat(64);

function accountsFake(user) {
  return {
    fetch: async () => new Response(JSON.stringify({ userId: user.id, username: user.username, role: "member" }), {
      status: 200, headers: { "Content-Type": "application/json" },
    }),
  };
}

async function guest(env) {
  const reply = await call(env, "/api/session");
  const cookie = (reply.headers.get("Set-Cookie") || "").split(";")[0];
  const { csrfToken } = await reply.json();
  return { cookie, csrf: csrfToken };
}

async function redeem(env) {
  const session = await guest(env);
  return call(env, "/api/auth/sso/redeem", { method: "POST", body: { wt: CODE }, session });
}

async function setup(withTotp) {
  const env = makeEnv();
  const id = await seedUser(env.__sqlite, { username: "ssomember" });
  const userId = typeof id === "object" ? id.id : id;
  if (withTotp) {
    env.__sqlite.prepare("UPDATE users SET totp_secret = ?, totp_enabled = 1 WHERE id = ?").run("JBSWY3DPEHPK3PXP", userId);
  }
  env.ACCOUNTS_WORKER = accountsFake({ id: userId, username: "ssomember" });
  return { env, userId };
}

test("sso redeem: a 2FA member gets the TOTP challenge and no session", async () => {
  const { env, userId } = await setup(true);
  const reply = await redeem(env);
  assert.equal(reply.status, 200);
  const body = await reply.json();
  assert.equal(body.totpRequired, true);
  assert.equal(typeof body.challenge, "string");
  assert.equal(body.user, undefined);
  assert.equal(reply.headers.get("Set-Cookie"), null);
  const sessions = env.__sqlite.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?").get(userId);
  assert.equal(sessions.n, 0);
  const challenges = env.__sqlite.prepare("SELECT COUNT(*) AS n FROM totp_challenges WHERE user_id = ?").get(userId);
  assert.equal(challenges.n, 1);
});

test("sso redeem: a member without 2FA still signs straight in", async () => {
  const { env, userId } = await setup(false);
  const reply = await redeem(env);
  assert.equal(reply.status, 200);
  const body = await reply.json();
  assert.equal(body.totpRequired, undefined);
  assert.equal(body.user.username, "ssomember");
  assert.match(reply.headers.get("Set-Cookie") || "", /wempo_session=/);
  const sessions = env.__sqlite.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?").get(userId);
  assert.equal(sessions.n, 1);
});

test("client: a TOTP answer moves to /signin with the challenge in history state, nothing stored", async () => {
  const states = [];
  const win = {
    location: { search: "?wt=" + CODE, pathname: "/", hash: "" },
    history: { replaceState: (state, _title, url) => states.push({ state, url }) },
  };
  const api = async (path) => (path === "/api/session" ? { csrfToken: "c" } : { totpRequired: true, challenge: "chal-123" });
  const stopped = await redeemReturnTicket(win, api, { setCsrfToken() {} });
  assert.equal(stopped, false, "the router mounts and renders /signin");
  const last = states.at(-1);
  assert.equal(last.url, FORUM_SIGN_IN_PATH);
  assert.equal(last.state[SSO_TOTP_CHALLENGE_KEY], "chal-123");
});

void ORIGIN;
