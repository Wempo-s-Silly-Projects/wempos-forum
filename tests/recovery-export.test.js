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

import assert from "node:assert/strict";
import { test } from "node:test";
import { handleAccountSecurityRoutes } from "../api/account-security.js";
import { createSession } from "../api/core/auth.js";
import { HttpError } from "../api/core/errors.js";
import { hashPassword, verifyPassword } from "../api/core/passwords.js";
import { EXPORT_SECTIONS, handleExportRoutes } from "../api/export.js";
import { handleRecoveryEmailRoutes, normalizeEmail, pruneEmailTokens } from "../api/recovery-email.js";
import { testEnv } from "./helpers/d1.js";
import { justBefore } from "./helpers/forum.js";

const NOW = Math.floor(Date.now() / 1000);
const ORIGIN = "https://forum.test";
const PEPPER = "p".repeat(40);
const PASSWORD = "correct horse 99x";
const NEW_PASSWORD = "brand new password 1";
const [ANN, BEN, MIA] = [1, 2, 3];
const stored = await hashPassword(PASSWORD, PEPPER);

async function forum() {
  const mails = [];
  const env = testEnv({
    PASSWORD_PEPPER: PEPPER, RESEND_API_KEY: "k", MAIL_FROM: "forum@b.test",
    MAIL_FETCH: async (_url, init) => (mails.push(JSON.parse(init.body)), new Response("{}")),
  });
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync();
  const one = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).first();
  for (const [id, name, role] of [[ANN, "Ann", "member"], [BEN, "Ben", "member"], [MIA, "Mia", "moderator"]]) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, password_version, created_at, role) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      id, name, name.toLowerCase(), stored.salt, stored.hash, stored.version, NOW, role);
    run("INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'CA', '', '18+', ?)", id, NOW);
  }
  const saveEmail = (id, email) =>
    run("INSERT INTO account_emails (user_id, email, consent_version, verified_at, created_at) VALUES (?, ?, 'v', ?, ?)", id, email, NOW, NOW);
  const as = async (userId, ctx) => {
    const { setCookie, csrfToken } = await createSession(new Request(ORIGIN), env, userId);
    const headers = { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json", Cookie: setCookie.split(";")[0], "X-CSRF-Token": csrfToken };
    return async (method, path, body) => {
      const request = new Request(ORIGIN + path, { method, headers, body: body && JSON.stringify(body) });
      const args = [request, env, new URL(request.url), path, method, ctx];
      return (await handleRecoveryEmailRoutes(...args)) ?? (await handleAccountSecurityRoutes(...args)) ?? handleExportRoutes(...args);
    };
  };
  const linkToken = (kind) => mails.at(-1).text.match(new RegExp(`#${kind}=(\\S+)`))[1];
  return { env, run, one, mails, saveEmail, as, linkToken };
}

const refuses = (call, status) => assert.rejects(call, (error) => error instanceof HttpError && error.status === status);
const forgot = "/api/auth/password/forgot";
const reset = "/api/auth/password/reset";

test("normalizeEmail lowercases an address and turns anything else into nothing", () => {
  assert.equal(normalizeEmail(" Ann@Mail.CO "), "ann@mail.co");
  for (const bad of ["a@b", "a b@c.de", "a@b.c.", "<a@b.co>", "a@@b.co", 5, null, "x".repeat(65) + "@b.co"]) assert.equal(normalizeEmail(bad), "");
});

test("a new address counts only once its link is opened, and the old one hears about it", async () => {
  const { as, mails, saveEmail, linkToken, env } = await forum();
  saveEmail(ANN, "old@mail.co");
  const [ann, guest] = [await as(ANN), await as(null)];
  await refuses(ann("POST", "/api/me/email", { email: "new@mail.co", consent: true, currentPassword: "wrong" }), 401);
  await refuses(ann("POST", "/api/me/email", { email: "new@mail.co", currentPassword: PASSWORD }), 400);
  await ann("POST", "/api/me/email", { email: "new@mail.co", consent: true, currentPassword: PASSWORD });
  const token = linkToken("verify");
  const before = await (await ann("GET", "/api/me/email")).json();
  assert.deepEqual([before.email, before.pending.email], ["old@mail.co", "new@mail.co"]);
  assert.equal((await env.FORUM_DB.prepare("SELECT COUNT(*) AS n FROM email_tokens WHERE token_hash = ?").bind(token).first()).n, 0);
  await guest("POST", "/api/auth/email/verify", { token });
  await refuses(guest("POST", "/api/auth/email/verify", { token }), 400);
  const after = await (await ann("GET", "/api/me/email")).json();
  assert.deepEqual([after.email, after.pending], ["new@mail.co", null]);
  assert.deepEqual(mails.at(-1).to, ["old@mail.co"]);
});

test("an address can't be added by a session that ended while its password was being checked", async () => {
  const { as, env, run, one, mails } = await forum();
  const ann = await as(ANN);
  justBefore(env, "INSERT INTO email_tokens", () => run("DELETE FROM sessions WHERE user_id = ?", ANN));
  await refuses(ann("POST", "/api/me/email", { email: "new@mail.co", consent: true, currentPassword: PASSWORD }), 401);
  assert.equal(mails.length, 0);
  assert.equal((await one("SELECT (SELECT COUNT(*) FROM email_tokens) + (SELECT COUNT(*) FROM email_sends) AS n")).n, 0, "and it cost none of today's mails");
});

test("forgot answers the same for a match, a stranger and a capped account", async () => {
  const { as, mails, saveEmail, run } = await forum();
  saveEmail(ANN, "shared@mail.co");
  saveEmail(BEN, "shared@mail.co");
  const guest = await as(null);
  const ask = async (identity) => (await guest("POST", forgot, { identity })).text();
  const answers = [await ask("shared@mail.co"), await ask("nobody"), await ask("no@mail.co")];
  for (let i = 0; i < 3; i++) run("INSERT INTO email_sends (user_id, kind, created_at) VALUES (?, 'reset', ?)", ANN, NOW);
  answers.push(await ask("ann"));
  assert.equal(new Set(answers).size, 1);
  assert.equal(mails.length, 1);
  assert.equal(mails[0].text.match(/#reset=/g).length, 2);
});

test("a reset link works once, changes the password and signs the account out", async () => {
  const { as, env, one, saveEmail, linkToken } = await forum();
  saveEmail(ANN, "ann@mail.co");
  const [ann, guest] = [await as(ANN), await as(null)];
  await guest("POST", forgot, { identity: "Ann" });
  const token = linkToken("reset");
  await refuses(guest("POST", reset, { token, password: "short" }), 400);
  const tries = await Promise.allSettled([1, 2].map(() => guest("POST", reset, { token, password: NEW_PASSWORD })));
  assert.deepEqual(tries.map(({ status }) => status).toSorted(), ["fulfilled", "rejected"]);
  const row = await one("SELECT password_salt, password_hash, password_version FROM users WHERE id = ?", ANN);
  assert.ok(await verifyPassword(NEW_PASSWORD, row.password_salt, row.password_hash, env.PASSWORD_PEPPER, row.password_version));
  await refuses(ann("GET", "/api/me/email"), 401);
});

test("a new password clears every waiting link and half-done sign-in, however it was changed", async () => {
  for (const how of ["reset", "settings"]) {
    const { as, run, one, saveEmail, linkToken } = await forum();
    saveEmail(ANN, "ann@mail.co");
    run("INSERT INTO totp_challenges (token_hash, user_id, created_at, expires_at) VALUES ('half', ?, ?, ?)", ANN, NOW, NOW + 300);
    const [ann, guest] = [await as(ANN), await as(null)];
    await ann("POST", "/api/me/email", { email: "other@mail.co", consent: true, currentPassword: PASSWORD });
    await guest("POST", forgot, { identity: "ann" });
    if (how === "reset") await guest("POST", reset, { token: linkToken("reset"), password: NEW_PASSWORD });
    else await ann("PATCH", "/api/me/password", { currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
    assert.equal((await one("SELECT (SELECT COUNT(*) FROM email_tokens) + (SELECT COUNT(*) FROM totp_challenges) AS n")).n, 0, how);
  }
});

test("asking many times at once still sends three mails", async () => {
  const { as, mails, saveEmail } = await forum();
  saveEmail(ANN, "ann@mail.co");
  const guest = await as(null);
  await Promise.all(Array.from({ length: 10 }, () => guest("POST", forgot, { identity: "ann" })));
  assert.equal(mails.length, 3);
});

test("a mail that couldn't be sent doesn't count", async () => {
  const { as, env, one } = await forum();
  env.MAIL_FETCH = async () => new Response("", { status: 429 });
  await refuses((await as(ANN))("POST", "/api/me/email", { email: "a@mail.co", consent: true, currentPassword: PASSWORD }), 502);
  assert.deepEqual({ ...(await one("SELECT (SELECT COUNT(*) FROM email_sends) AS sends, (SELECT COUNT(*) FROM email_tokens) AS links")) }, { sends: 0, links: 0 });
});

test("staff without 2FA can't reset, and their link isn't spent", async () => {
  const { as, run, one, saveEmail, linkToken } = await forum();
  saveEmail(MIA, "mia@mail.co");
  const guest = await as(null);
  await guest("POST", forgot, { identity: "mia" });
  const token = linkToken("reset");
  await refuses(guest("POST", reset, { token, password: NEW_PASSWORD }), 403);
  assert.equal((await one("SELECT password_hash FROM users WHERE id = ?", MIA)).password_hash, stored.hash);
  run("UPDATE users SET totp_enabled = 1 WHERE id = ?", MIA);
  assert.equal((await guest("POST", reset, { token, password: NEW_PASSWORD })).status, 200);
});

test("with a request context, forgot replies before the mail is sent", async () => {
  const waiting = [];
  const { as, env, mails, saveEmail } = await forum();
  saveEmail(ANN, "ann@mail.co");
  let deliver;
  const held = new Promise((resolve) => { deliver = resolve; });
  const send = env.MAIL_FETCH;
  env.MAIL_FETCH = async (...args) => (await held, send(...args));
  const guest = await as(null, { waitUntil: (promise) => waiting.push(promise) });
  assert.equal((await guest("POST", forgot, { identity: "ann" })).status, 200);
  assert.deepEqual([mails.length, waiting.length], [0, 1]);
  deliver();
  await Promise.all(waiting);
  assert.equal(mails.length, 1);
});

test("the daily sweep drops expired links and old send counts only", async () => {
  const { env, run, one } = await forum();
  for (const [hash, expires] of [["old", NOW - 1], ["live", NOW + 900]]) {
    run("INSERT INTO email_tokens (token_hash, user_id, purpose, created_at, expires_at) VALUES (?, ?, 'reset', ?, ?)", hash, ANN, NOW, expires);
  }
  for (const age of [0, 3 * 86400]) run("INSERT INTO email_sends (user_id, kind, created_at) VALUES (?, 'reset', ?)", ANN, NOW - age);
  await pruneEmailTokens(env);
  assert.deepEqual({ ...(await one("SELECT (SELECT group_concat(token_hash) FROM email_tokens) AS links, (SELECT COUNT(*) FROM email_sends) AS sends")) }, { links: "live", sends: 1 });
});

test("the export holds the member's own words, no secrets and nobody else's", async () => {
  const { as, run } = await forum();
  const post = (id, author, body, visibility) =>
    run("INSERT INTO posts (id, author_id, body, visibility, created_at) VALUES (?, ?, ?, ?, ?)", id, author, body, visibility, NOW);
  post(1, ANN, "mine", "public");
  post(2, ANN, "mine but hidden", "hidden");
  post(3, BEN, "bens post", "public");
  run("INSERT INTO bookmarks (user_id, post_id, created_at) VALUES (?, 3, ?)", ANN, NOW);
  run("INSERT INTO private_notes (owner_id, subject_id, body, updated_at) VALUES (?, ?, 'bens note about ann', ?)", BEN, ANN, NOW);
  run("INSERT INTO dm_threads (id, user_a, user_b, created_at) VALUES (1, ?, ?, ?)", ANN, BEN, NOW);
  for (const [who, body] of [[ANN, "hi ben"], [BEN, "bens reply"]]) run("INSERT INTO dm_messages (thread_id, user_id, body, created_at) VALUES (1, ?, ?, ?)", who, body, NOW);
  run("INSERT INTO dm_groups (id, creator_id, name, created_at) VALUES (1, ?, 'club', ?)", BEN, NOW);
  run("INSERT INTO dm_group_messages (group_id, user_id, body, created_at) VALUES (1, ?, 'later', ?)", ANN, NOW + 5);
  for (const [who, body] of [[ANN, "hi all"], [BEN, "bens chat line"]]) run("INSERT INTO chat_messages (user_id, body, created_at) VALUES (?, ?, ?)", who, body, NOW);
  const response = await (await as(ANN))("GET", "/api/me/export");
  assert.equal(response.headers.get("Content-Disposition"), 'attachment; filename="wempos-forum-data-1.json"');
  const text = await response.text();
  for (const secret of ["bens post", "bens note", "bens reply", "bens chat line", stored.hash, stored.salt]) assert.ok(!text.includes(secret), secret);
  const data = JSON.parse(text);
  assert.deepEqual(data.posts.map(({ body }) => body), ["mine but hidden", "mine"]);
  assert.deepEqual(data.bookmarks.map(({ postId }) => postId), [3]);
  assert.deepEqual(data.chatMessages.map(({ body }) => body), ["hi all"]);
  assert.deepEqual(data.directMessages.map(({ kind, body, with: other, groupName }) => [kind, body, other, groupName]),
    [["group", "later", null, "club"], ["direct", "hi ben", "Ben", null]]);
  await refuses((await as(null))("GET", "/api/me/export"), 401);
});

test("a section over its cap is cut and says so", async () => {
  const { as, run } = await forum();
  const { cap } = EXPORT_SECTIONS.find(({ name }) => name === "savedSearches");
  for (let i = 0; i <= cap; i++) run("INSERT INTO saved_searches (owner_id, name, q, created_at) VALUES (?, ?, 'q', ?)", ANN, "s" + i, NOW + i);
  const data = await (await (await as(ANN))("GET", "/api/me/export")).json();
  assert.deepEqual([data.savedSearches.length, data.savedSearches[0].name, data.truncated.savedSearches, data.truncated.posts], [cap, "s" + cap, true, false]);
});
