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

// What the forum does for Wempo Accounts (the relay) and Wempo Chat (account
// linking and moderation).
import assert from "node:assert/strict";
import { test } from "node:test";
import { hashPassword } from "../api/core/passwords.js";
import { generateTotpSecret, totpAt } from "../api/core/totp.js";
import { ANN, BANNED, BOB, NOW, forum } from "./helpers/forum.js";

const PASSWORD = "correct horse battery";
const STATE = "s".repeat(24);
const secret = () => crypto.randomUUID();

async function linkedForum() {
  const site = await forum();
  const keys = { relay: secret(), chat: secret() };
  Object.assign(site.env, { PASSWORD_PEPPER: secret() + secret(), RELAY_TOKEN: keys.relay, CHAT_LINK_TOKEN: keys.chat, CHAT_ORIGIN: "https://chat.test" });
  const { salt, hash, version } = await hashPassword(PASSWORD, site.env.PASSWORD_PEPPER);
  site.run("UPDATE users SET password_salt = ?, password_hash = ?, password_version = ?", salt, hash, version);
  const relay = (path, body, token = keys.relay) => site.guest("relay/" + path, "POST", body, { "X-Relay-Token": token });
  const redeem = (body, token = keys.chat) => site.guest("chat-link/redeem", "POST", body, { "X-Chat-Link-Token": token });
  const count = (table, userId) => site.run(`SELECT COUNT(*) AS n FROM ${table} WHERE user_id = ?`, userId)[0].n;
  return { ...site, keys, relay, redeem, count };
}

test("the relay answers nobody without its token", async () => {
  const { env, relay } = await linkedForum();
  for (const path of ["password-verify", "password-set", "session-revoke-all", "totp-verify"]) {
    assert.equal((await relay(path, {}, "wrong")).status, 403, path);
    assert.equal((await relay(path, {}, "")).status, 403, path);
  }
  delete env.RELAY_TOKEN;
  assert.equal((await relay("password-verify", {}, "")).status, 503);
});

test("the relay checks a password and never shows how it's kept", async () => {
  const { relay } = await linkedForum();
  const { body } = await relay("password-verify", { username: " ann ", password: PASSWORD });
  assert.deepEqual([body.valid, body.user.id, body.user.username], [true, ANN, "Ann"]);
  assert.doesNotMatch(JSON.stringify(body), /salt|hash/);
  for (const wrong of [{ username: "Ann", password: "nope" }, { username: "Nobody", password: PASSWORD }]) {
    assert.deepEqual((await relay("password-verify", wrong)).body, { valid: false });
  }
  assert.equal((await relay("password-verify", { username: 5 })).status, 400);
});

test("a new password through the relay ends every sign-in of that member", async () => {
  const { ann, bob, relay, run, count } = await linkedForum();
  const next = "a different staple 42";
  run("INSERT INTO ownership_offers (from_id, to_id, created_at, expires_at) VALUES (?, ?, ?, ?)", ANN, BOB, NOW, NOW + 100);
  assert.equal((await relay("password-set", { username: "Ann", password: "short" })).status, 400);
  assert.equal((await relay("password-set", { username: "Nobody", password: next })).status, 404);
  const { status, body } = await relay("password-set", { username: "Ann", password: next });
  assert.deepEqual([status, body.changed, body.user.id], [200, true, ANN]);
  assert.equal((await ann("session")).body.user, null);
  assert.equal((await bob("session")).body.user.id, BOB);
  assert.equal(count("sessions", ANN), 0);
  assert.equal(run("SELECT COUNT(*) AS n FROM ownership_offers")[0].n, 0);
  assert.equal((await relay("password-verify", { username: "Ann", password: next })).body.valid, true);
  assert.equal((await relay("password-verify", { username: "Ann", password: PASSWORD })).body.valid, false);
});

test("the relay signs a member out everywhere and says how often", async () => {
  const { relay, count } = await linkedForum();
  assert.deepEqual((await relay("session-revoke-all", { userId: ANN })).body, { revoked: 1 });
  assert.deepEqual((await relay("session-revoke-all", { userId: ANN })).body, { revoked: 0 });
  assert.deepEqual((await relay("session-revoke-all", { userId: 999 })).body, { revoked: 0 });
  assert.equal(count("sessions", BOB), 1);
  for (const userId of ["3", 0, 1.5, null]) assert.equal((await relay("session-revoke-all", { userId })).status, 400);
});

test("the relay takes a 2FA code once", async () => {
  const { relay, run } = await linkedForum();
  const key = generateTotpSecret();
  const code = await totpAt(key, Math.floor(Date.now() / 1000));
  const check = async (userId, sent) => (await relay("totp-verify", { userId, code: sent })).body;
  assert.deepEqual(await check(ANN, code), { valid: false }, "no 2FA set up");
  run("UPDATE users SET totp_secret = ?, totp_enabled = 1 WHERE id = ?", key, ANN);
  assert.deepEqual(await check(ANN, "nope"), { valid: false });
  assert.deepEqual(await check(ANN, code), { valid: true });
  assert.deepEqual(await check(ANN, code), { valid: false }, "a code works once");
});

test("linking: a signed-in member's browser carries a code the chat can trade once", async () => {
  const { ann, guest, redeem } = await linkedForum();
  const start = async (as, state = STATE) => {
    const { status, headers } = await as("chat-link/start?state=" + state);
    return { status, to: URL.parse(headers.get("Location") ?? "") };
  };
  assert.equal((await start(guest)).to.href, "https://chat.test/?link=forum_signed_out");
  assert.equal((await start(ann, "short")).status, 400);
  const { to } = await start(ann);
  assert.equal(to.origin + to.pathname, "https://chat.test/api/link/forum/callback");
  assert.equal(to.searchParams.get("state"), STATE);
  const code = to.searchParams.get("code");
  assert.equal((await redeem({ code, state: STATE }, "wrong")).status, 403);
  assert.equal((await redeem({ code, state: "t".repeat(24) })).status, 400, "someone else's state");
  assert.deepEqual((await redeem({ code, state: STATE })).body, { forumUserId: ANN, username: "Ann" });
  assert.equal((await redeem({ code, state: STATE })).status, 400, "only once");
  const [first, second] = [await start(ann), await start(ann)].map((step) => step.to.searchParams.get("code"));
  assert.equal((await redeem({ code: first, state: STATE })).status, 400, "a new code replaces the old one");
  assert.equal((await redeem({ code: second, state: STATE })).status, 200);
});

test("linking stops for a ban, an old code and a forum without a chat", async () => {
  const { env, ann, bob, redeem, run } = await linkedForum();
  const codeFor = async (as) => URL.parse((await as("chat-link/start?state=" + STATE)).headers.get("Location")).searchParams.get("code");
  const late = await codeFor(bob);
  run("UPDATE chat_link_codes SET expires_at = ?", NOW - 1);
  assert.equal((await redeem({ code: late, state: STATE })).status, 400);
  const code = await codeFor(ann);
  run("UPDATE bans SET user_id = ? WHERE user_id = ?", ANN, BANNED);
  assert.equal((await redeem({ code, state: STATE })).status, 400, "banned in between");
  assert.equal((await ann("chat-link/start?state=" + STATE)).headers.get("Location"), "https://chat.test/?link=forum_refused");
  for (const bad of [undefined, "http://chat.test", "https://chat.test/path"]) {
    env.CHAT_ORIGIN = bad;
    assert.equal((await bob("chat-link/start?state=" + STATE)).status, 503, String(bad));
  }
});

test("chat moderation passes staff requests on, with their role and our token", async () => {
  const { env, keys, guest, ann, admin, owner } = await linkedForum();
  assert.equal((await admin("admin/wempo-chat/reports")).status, 503, "no chat bound");
  const calls = [];
  const answers = [Response.json({ reports: [] }), Response.json({ error: "gone" }, { status: 404 }), new Response("oops", { status: 500 }), Response.json({ ok: true })];
  env.CHAT = { fetch: async (request) => {
    calls.push([request.method, request.url, request.headers.get("x-forum-role"), request.headers.get("x-chat-mod-token") === keys.chat, request.method === "GET" ? "" : await request.text()]);
    return answers.shift();
  } };
  assert.equal((await guest("admin/wempo-chat/reports")).status, 401);
  assert.equal((await ann("admin/wempo-chat/lobby/5", "DELETE")).status, 403);
  assert.equal((await admin("admin/wempo-chat/elsewhere")).status, 404);
  assert.equal((await admin("admin/wempo-chat/accounts", "POST", { note: "x".repeat(4096) })).status, 413);
  assert.deepEqual(calls, []);
  assert.deepEqual((await admin(`admin/wempo-chat/reports?after=${"9".repeat(70)}&other=1`)).body, { reports: [] });
  assert.equal((await owner("admin/wempo-chat/reports/5/resolve", "POST", { action: "keep" })).status, 404);
  const broken = await owner("admin/wempo-chat/lobby/5", "DELETE");
  assert.deepEqual([broken.status, broken.body], [502, { error: "bad_gateway" }]);
  await owner("admin/wempo-chat/accounts", "POST");
  assert.deepEqual(calls, [
    ["GET", `https://chat.test/api/forum-mod/reports?after=${"9".repeat(64)}`, "admin", true, ""],
    ["POST", "https://chat.test/api/forum-mod/reports/5/resolve", "owner", true, '{"action":"keep"}'],
    ["DELETE", "https://chat.test/api/forum-mod/lobby/5", "owner", true, ""],
    ["POST", "https://chat.test/api/forum-mod/accounts", "owner", true, "{}"],
  ]);
});
