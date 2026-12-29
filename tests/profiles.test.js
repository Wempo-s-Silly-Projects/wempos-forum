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
import { handleProfileReportRoutes } from "../api/profile-reports.js";
import { handleProfileThemeRoutes } from "../api/profile-theme.js";
import { handleProfileRoutes } from "../api/profiles.js";
import { testEnv } from "./helpers/d1.js";

const NOW = Math.floor(Date.now() / 1000);
const ORIGIN = "https://forum.test";
const PEPPER = "p".repeat(40);
const PASSWORD = "correct horse battery";
const HANDLERS = [handleProfileRoutes, handleProfileThemeRoutes, handleProfileReportRoutes, handleAccountSecurityRoutes];

// 1 ann and 2 ben are members, 3 is an admin, 4 the owner.
async function forum() {
  const env = testEnv({ PASSWORD_PEPPER: PEPPER });
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync();
  const one = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).first();
  const { salt, hash } = await hashPassword(PASSWORD, PEPPER);
  for (const [id, name, role] of [[1, "Ann", "member"], [2, "Ben", "member"], [3, "Mia", "moderator"], [4, "Olu", "admin"]]) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role, totp_enabled) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      id, name, name.toLowerCase(), salt, hash, NOW - 86400, role, role === "member" ? 0 : 1);
    run("INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'CA', '', '18+', ?)", id, NOW);
  }
  const post = (id, author, parent, visibility = "public") =>
    run("INSERT INTO posts (id, author_id, parent_id, body, visibility, created_at) VALUES (?, ?, ?, ?, ?, ?)", id, author, parent, "post " + id, visibility, NOW);
  return { env, run, one, post };
}

async function caller(env, userId = null) {
  const minted = userId ? await createSession(new Request(ORIGIN), env, userId) : null;
  const headers = { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" };
  if (minted) Object.assign(headers, { Cookie: minted.setCookie.split(";")[0], "X-CSRF-Token": minted.csrfToken });
  return async (method, path, body) => {
    const request = new Request(ORIGIN + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
    const url = new URL(request.url);
    for (const handler of HANDLERS) {
      const response = await handler(request, env, url, url.pathname, method);
      if (response) return response.headers.get("Content-Type")?.startsWith("application/json") ? response.json() : response.text();
    }
    return null;
  };
}

const rejects = (promise, status, message) =>
  assert.rejects(promise, (e) => e instanceof HttpError && e.status === status && (!message || message.test(e.message)));

test("profile: hidden posts only count for the member and staff", async () => {
  const { env, post } = await forum();
  post(1, 1, null);
  post(2, 1, null, "hidden");
  post(3, 1, 2); // a public reply under a hidden post
  const counts = async (viewer) => {
    const profile = await (await caller(env, viewer))("GET", "/api/users/aNN");
    return [profile.postsCount, profile.repliesCount];
  };
  assert.deepEqual(await counts(null), [1, 0]);
  assert.deepEqual(await counts(2), [1, 0]);
  assert.deepEqual(await counts(1), [2, 1]);
  assert.deepEqual(await counts(3), [2, 1]);
  const { threads } = await (await caller(env, 1))("GET", "/api/users/1/threads");
  assert.deepEqual(threads.map(({ id }) => id), [1]);
  await rejects((await caller(env))("GET", "/api/users/nobody"), 404);
  await rejects((await caller(env))("GET", "/api/users/%E0%A4%A"), 404);
});

test("profile: new for the first 7 days", async () => {
  const { env, run } = await forum();
  const isNew = async (joinedAt) => {
    run("UPDATE users SET created_at = ? WHERE id = 1", joinedAt);
    return (await (await caller(env))("GET", "/api/users/ann")).isNew;
  };
  const now = Math.floor(Date.now() / 1000);
  assert.deepEqual([await isNew(now - 6 * 86_400), await isNew(now - 7 * 86_400)], [true, false]);
});

test("profile: a block empties it both ways, and a ban shows its reason to staff only", async () => {
  const { env, run } = await forum();
  run("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (1, 2, ?)", NOW);
  assert.equal((await (await caller(env, 2))("GET", "/api/users/ann")).unavailable, true);
  assert.equal((await (await caller(env, 1))("GET", "/api/users/ben")).unavailable, true);
  await rejects((await caller(env, 2))("GET", "/api/users/1/threads"), 403);
  assert.equal((await (await caller(env, 3))("GET", "/api/users/ann")).unavailable, undefined);

  run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (2, 'spam', 3, ?)", NOW);
  const guest = await (await caller(env))("GET", "/api/users/ben");
  assert.equal(guest.banned, true);
  assert.equal("banReason" in guest, false);
  assert.equal((await (await caller(env, 3))("GET", "/api/users/ben")).banReason, "spam");
});

test("profile edit: saving with nothing changed works and never says banned", async () => {
  const { env, run } = await forum();
  const ann = await caller(env, 1);
  const edit = { bio: "hi!", profileAccent: "#4D8FC4", bannerColor: "plum", bannerText: " hey ", flair: "", socials: { github: "ann-codes", youtube: "" } };
  const saved = await ann("PATCH", "/api/me", edit);
  assert.deepEqual(await ann("PATCH", "/api/me", edit), saved);
  assert.equal(saved.profileAccent, "#4d8fc4");
  assert.deepEqual(saved.socials, { github: "ann-codes" });
  assert.equal((await ann("GET", "/api/users/ann")).bannerText, "hey");
  await rejects(ann("PATCH", "/api/me", {}), 400);
  await rejects(ann("PATCH", "/api/me", { bio: "x".repeat(10001) }), 400);
  await rejects(ann("PATCH", "/api/me", { flair: "x".repeat(33) }), 400);
  await rejects(ann("PATCH", "/api/me", { profileAccent: "red;}" }), 400);
  await rejects(ann("PATCH", "/api/me", { socials: { myspace: "ann" } }), 400);
  assert.deepEqual(await ann("PUT", "/api/me/profile-header", { style: "dots" }), { style: "dots" });
  assert.equal((await ann("GET", "/api/users/ann")).profileHeader, "dots");
  await rejects(ann("PUT", "/api/me/profile-header", { style: "lasers" }), 400);

  run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (1, 'spam', 3, ?)", NOW);
  await rejects(ann("PATCH", "/api/me", edit), 403, /banned/);
});

test("profile edit: feeds AutoMod only while it's on", async () => {
  const { env, one } = await forum();
  const ann = await caller(env, 1);
  const edits = async () => (await one("SELECT COUNT(*) AS n FROM automod_profile_edits")).n;
  await ann("PATCH", "/api/me", { bio: "one" });
  assert.equal(await edits(), 0);
  Object.assign(env, { AUTOMOD_ENABLED: "true", AUTOMOD_KEY: "k" });
  await ann("PATCH", "/api/me", { bio: "two" });
  assert.equal(await edits(), 1);
});

test("theme: waits for review, only the exact sheet can be approved, blocks hide it", async () => {
  const { env, run } = await forum();
  const [ann, ben, mia] = [await caller(env, 1), await caller(env, 2), await caller(env, 3)];
  const css = ".profile-card { color: red; }";
  assert.deepEqual(await ann("POST", "/api/me/css", css), { pending: css, serving: "none" });
  assert.equal((await ann("GET", "/api/users/ann")).customCssRaw, css);
  const seen = await ben("GET", "/api/users/ann");
  assert.equal("customCssRaw" in seen, false);
  assert.equal(seen.customCss, "");
  await rejects(ben("GET", "/api/admin/css"), 403);
  const [first] = (await mia("GET", "/api/admin/css")).cssSubmissions;
  await ann("POST", "/api/me/css", css + " ");
  await ann("POST", "/api/me/css", ".profile-card { color: blue; }");
  await rejects(mia("POST", `/api/admin/css/1/approve?version=${first.version}`), 409);
  await rejects(mia("POST", "/api/admin/css/1/approve"), 409);
  const [second] = (await mia("GET", "/api/admin/css")).cssSubmissions;
  assert.deepEqual(await mia("POST", `/api/admin/css/1/approve?version=${second.version}`), { approved: true, id: 1 });
  assert.match(await ben("GET", "/api/users/1/profile.css"), /blue/);
  // The approved sheet keeps showing while a new one waits, and after a no.
  assert.equal((await ann("POST", "/api/me/css", css)).serving, "previous-approved");
  const [third] = (await mia("GET", "/api/admin/css")).cssSubmissions;
  assert.deepEqual(await mia("POST", `/api/admin/css/1/reject?version=${third.version}`), { rejected: true, id: 1 });
  assert.match(await ben("GET", "/api/users/1/profile.css"), /blue/);
  run("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (1, 2, ?)", NOW);
  await rejects(ben("GET", "/api/users/1/profile.css"), 404);
  await ann("DELETE", "/api/me/css");
  await rejects(ann("GET", "/api/users/1/profile.css"), 404);
  assert.equal((await mia("POST", "/api/me/css", css)).approved, true);
});

test("profile reports: filed once, listed for admins, resolved once", async () => {
  const { env } = await forum();
  const [ben, mia] = [await caller(env, 2), await caller(env, 3)];
  const { id } = await ben("POST", "/api/users/1/reports", { reason: "rude bio" });
  await rejects(ben("POST", "/api/users/2/reports", { reason: "me" }), 400);
  await rejects(ben("POST", "/api/users/99/reports", { reason: "who" }), 404);
  await rejects(ben("GET", "/api/admin/profile-reports"), 403);
  const [report] = (await mia("GET", "/api/admin/profile-reports")).profileReports;
  assert.deepEqual([report.id, report.profileUsername, report.reporter, report.reason], [id, "Ann", "Ben", "rude bio"]);
  assert.deepEqual(await mia("POST", `/api/admin/profile-reports/${id}/resolve`), { resolved: true, id });
  await rejects(mia("POST", `/api/admin/profile-reports/${id}/resolve`), 404);
});

test("password change: needs the old one, signs other devices out, and staff need 2FA", async () => {
  const { env, run, one } = await forum();
  const [ann, phone] = [await caller(env, 1), await caller(env, 1)];
  run("INSERT INTO passkeys (user_id, credential_id, public_key, name, created_at) VALUES (1, 'c1', 'k', 'phone', ?)", NOW);
  const next = "a brand new passphrase";
  await rejects(ann("PATCH", "/api/me/password", { currentPassword: "not this one", newPassword: next }), 401);
  await rejects(ann("PATCH", "/api/me/password", { currentPassword: PASSWORD, newPassword: "short" }), 400);
  assert.equal((await one("SELECT COUNT(*) AS n FROM passkeys")).n, 1);
  assert.deepEqual(await ann("PATCH", "/api/me/password", { currentPassword: PASSWORD, newPassword: next }), { ok: true });
  const row = await one("SELECT password_salt, password_hash FROM users WHERE id = 1");
  assert.ok(await verifyPassword(next, row.password_salt, row.password_hash, PEPPER));
  assert.equal((await one("SELECT COUNT(*) AS n FROM passkeys")).n, 0);
  await rejects(phone("GET", "/api/me/security"), 401);
  await ann("GET", "/api/me/security");
  const mia = await caller(env, 3);
  run("UPDATE users SET totp_enabled = 0 WHERE id = 3");
  await rejects(mia("PATCH", "/api/me/password", { currentPassword: PASSWORD, newPassword: next }), 403);
});

test("account delete: works after editing somebody else's wiki post, whose old versions stay", async () => {
  const { env, run, one, post } = await forum();
  post(1, 1, null);
  post(3, 2, null);
  run("INSERT INTO post_edits (post_id, editor_id, body, edited_at) VALUES (1, 1, 'mine', ?), (3, 1, 'before Ann', ?), (3, 2, 'before Ben', ?)", NOW, NOW, NOW);
  assert.deepEqual(await (await caller(env, 1))("POST", "/api/me/delete", { currentPassword: PASSWORD }), { deleted: true });
  assert.equal(await one("SELECT id FROM users WHERE id = 1"), null);
  assert.deepEqual((await env.FORUM_DB.prepare("SELECT post_id, editor_id, body FROM post_edits ORDER BY id").all()).results.map((row) => ({ ...row })), [
    { post_id: 3, editor_id: 2, body: "before Ann" },
    { post_id: 3, editor_id: 2, body: "before Ben" },
  ]);
});

test("account delete: asks for the password", async () => {
  const { env, one } = await forum();
  const ann = await caller(env, 1);
  await rejects(ann("POST", "/api/me/delete", {}), 400);
  await rejects(ann("POST", "/api/me/delete", { currentPassword: PASSWORD + "x" }), 401);
  assert.equal((await one("SELECT id FROM users WHERE id = 1")).id, 1);
});

test("account delete: keeps no copy of any post, marks other members' replies it takes, clears personal rows, works while banned", async () => {
  const { env, run, one, post } = await forum();
  post(1, 1, null);
  post(2, 2, 1); // Ben's reply under Ann's post
  post(3, 2, null);
  post(4, 2, 1); // and one more, which Ben's browser could still send again
  run("UPDATE posts SET idempotency_key = 'key-' || id WHERE id IN (1, 3, 4)");
  run("INSERT INTO bans (id, user_id, reason, created_by, created_at) VALUES (7, 1, 'spam', 3, ?)", NOW);
  run("INSERT INTO site_settings (key, value, updated_at) VALUES ('translate_off.1', '1', ?), ('hide_profile.1', '1', ?), ('hide_profile.2', '1', ?)", NOW, NOW, NOW);
  const ann = await caller(env, 1);
  assert.deepEqual(await ann("POST", "/api/me/delete", { currentPassword: PASSWORD }), { deleted: true });
  assert.equal(await one("SELECT id FROM users WHERE id = 1"), null);
  assert.deepEqual((await env.FORUM_DB.prepare("SELECT id FROM posts").all()).results.map(({ id }) => id), [3]);
  const archived = (await env.FORUM_DB.prepare("SELECT original_post_id AS id, author_name, body, board, visibility, deleted_because, deleted_by_name, idempotency_key FROM post_archive ORDER BY 1").all()).results;
  assert.deepEqual(archived.map((row) => ({ ...row })), [
    { id: 4, author_name: "removed", body: "", board: null, visibility: "hidden", deleted_because: "account-delete", deleted_by_name: null, idempotency_key: "key-4" },
  ], "only an empty marker for the reply somebody else could send again");
  assert.equal(await one("SELECT id FROM bans WHERE user_id = 1"), null);
  assert.deepEqual((await env.FORUM_DB.prepare("SELECT key FROM site_settings WHERE key LIKE '%.1' OR key LIKE '%.2'").all()).results.map(({ key }) => key), ["hide_profile.2"]);
  await rejects(ann("POST", "/api/me/delete", { currentPassword: PASSWORD }), 401);
});
