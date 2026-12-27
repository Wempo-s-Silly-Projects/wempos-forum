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
import { createHash } from "node:crypto";
import { test } from "node:test";
import {
  SESSION_COOKIE, assertCanPublish, assertNetworkNotBanned, assertSameOrigin, createSession, networkKey,
  readSession, requireAdmin, requireCsrf, requireStaff, requireUser, requestIpHash,
} from "../api/core/auth.js";
import { HttpError } from "../api/core/errors.js";
import { testEnv } from "./helpers/d1.js";

const NOW = Math.floor(Date.now() / 1000);
const ORIGIN = "https://forum.test";

function forum() {
  const env = testEnv();
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync();
  for (const [id, name, role] of [[1, "ann", "member"], [2, "bob", "moderator"], [3, "cy", "admin"]]) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role) VALUES (?, ?, ?, 's', 'h', ?, ?)",
      id, name, name, NOW - 86400, role);
  }
  // Staff need 2FA on for the admin gates (required staff 2FA).
  run("UPDATE users SET totp_enabled = 1 WHERE role IN ('moderator', 'admin')");
  return { env, run };
}

const tokenOf = (setCookie) => setCookie.split(";")[0].slice(SESSION_COOKIE.length + 1);

function request(token, { csrf, origin = ORIGIN, site = "same-origin", ip = "203.0.113.7", method = "POST" } = {}) {
  const headers = new Headers({ "CF-Connecting-IP": ip });
  if (token) headers.set("Cookie", `${SESSION_COOKIE}=${token}`);
  if (csrf) headers.set("X-CSRF-Token", csrf);
  if (origin) headers.set("Origin", origin);
  if (site) headers.set("Sec-Fetch-Site", site);
  return new Request(`${ORIGIN}/api/thing`, { method, headers });
}

const rejectsWith = (promise, status) => assert.rejects(promise, (error) => error instanceof HttpError && error.status === status);

test("networkKey folds IPv6 to its /64 and keeps IPv4 dotted", () => {
  assert.equal(networkKey("203.0.113.7"), "203.0.113.7");
  assert.equal(networkKey("::ffff:203.0.113.7"), "203.0.113.7");
  assert.equal(networkKey("2001:db8:1:2:aaaa::1"), networkKey("2001:db8:1:2:bbbb::9"));
  assert.notEqual(networkKey("2001:db8:1:2::1"), networkKey("2001:db8:1:3::1"));
  assert.equal(networkKey("not an ip"), "unknown");
});

test("the IP hash is keyed when a pepper is set", async () => {
  const req = request(null);
  assert.notEqual(await requestIpHash(req, {}), await requestIpHash(req, { PASSWORD_PEPPER: "pepper" }));
});

test("a minted session reads back with the public role and only the __Host- cookie counts", async () => {
  const { env } = forum();
  const minted = await createSession(request(null), env, 2);
  assert.match(minted.setCookie, /^__Host-wempo_session=/);
  const session = await readSession(request(tokenOf(minted.setCookie)), env);
  assert.equal(session.user.username, "bob");
  assert.equal(session.user.role, "admin");
  assert.equal(session.csrfToken, minted.csrfToken);
  const bare = new Request(ORIGIN, { headers: { Cookie: `wempo_session=${tokenOf(minted.setCookie)}` } });
  assert.equal(await readSession(bare, env), null);
  assert.equal(await readSession(request("short"), env), null);
});

test("guest rotation consumes the guest row once; the losing tab gets a 409", async () => {
  const { env } = forum();
  const guest = await createSession(request(null), env, null);
  assert.ok(await createSession(request(null), env, 1, guest.tokenHash));
  await rejectsWith(createSession(request(null), env, 1, guest.tokenHash), 409);
});

test("requireUnbanned refuses a banned member without minting", async () => {
  const { env, run } = forum();
  run("INSERT INTO bans (user_id, reason, created_at) VALUES (1, 'spam', ?)", NOW);
  assert.equal(await createSession(request(null), env, 1, null, true), null);
  const guest = await createSession(request(null), env, null);
  assert.equal(await createSession(request(null), env, 1, guest.tokenHash, true), null);
  assert.ok(await createSession(request(null), env, 2, null, true));
});

test("same-origin check refuses cross-site, same-site and foreign origins", () => {
  assert.doesNotThrow(() => assertSameOrigin(request(null)));
  assert.doesNotThrow(() => assertSameOrigin(request(null, { site: null })));
  assert.throws(() => assertSameOrigin(request(null, { site: "cross-site" })), HttpError);
  assert.throws(() => assertSameOrigin(request(null, { site: "same-site" })), HttpError);
  assert.throws(() => assertSameOrigin(request(null, { origin: "https://evil.test" })), HttpError);
  assert.throws(() => assertSameOrigin(request(null, { origin: null })), HttpError);
});

test("CSRF and role gates", async () => {
  const { env } = forum();
  const member = await createSession(request(null), env, 1);
  const admin = await createSession(request(null), env, 2);
  const owner = await createSession(request(null), env, 3);
  const as = (s, csrf = s.csrfToken) => request(tokenOf(s.setCookie), { csrf });
  await rejectsWith(requireCsrf(request(null), env), 401);
  await rejectsWith(requireCsrf(as(member, "wrong"), env), 403);
  assert.equal((await requireUser(as(member), env)).user.id, 1);
  await rejectsWith(requireStaff(as(member), env), 403);
  assert.equal((await requireStaff(as(admin), env)).user.role, "admin");
  await rejectsWith(requireAdmin(as(admin), env), 403);
  assert.equal((await requireAdmin(as(owner), env)).user.role, "owner");
  assert.equal((await requireStaff(request(tokenOf(admin.setCookie), { csrf: null, method: "GET" }), env, false)).user.id, 2);
});

test("required staff 2FA: admin tools stay shut until the staff account turns 2FA on", async () => {
  const { env, run } = forum();
  run("UPDATE users SET totp_enabled = 0");
  const admin = await createSession(request(null), env, 2);
  const owner = await createSession(request(null), env, 3);
  const as = (s) => request(tokenOf(s.setCookie), { csrf: s.csrfToken });
  await assert.rejects(requireStaff(as(admin), env), (e) => e.status === 403 && e.code === "staff_2fa_required");
  await assert.rejects(requireAdmin(as(owner), env), (e) => e.status === 403 && e.code === "staff_2fa_required");
  await assert.rejects(requireStaff(request(tokenOf(admin.setCookie), { csrf: null, method: "GET" }), env, false), (e) => e.code === "staff_2fa_required");
  // Plain member routes still work, so they can go turn it on.
  assert.equal((await requireUser(as(admin), env)).user.id, 2);
  run("UPDATE users SET totp_enabled = 1 WHERE id = 2");
  assert.equal((await requireStaff(as(admin), env)).user.id, 2);
});

test("a banned network is refused only while its ban is active", async () => {
  const { env, run } = forum();
  run("INSERT INTO bans (id, user_id, reason, created_at) VALUES (7, 1, 'spam', ?)", NOW);
  run("INSERT INTO banned_ips (ip_hash, ban_id, created_at) VALUES (?, 7, ?)", await requestIpHash(request(null), env), NOW);
  await rejectsWith(assertNetworkNotBanned(request(null), env), 403);
  await assertNetworkNotBanned(request(null, { ip: "198.51.100.1" }), env);
  run("UPDATE bans SET revoked_at = ? WHERE id = 7", NOW);
  await assertNetworkNotBanned(request(null), env);
});

test("the publishing gate refuses bans and unread warnings", async () => {
  const { env, run } = forum();
  run("INSERT INTO bans (user_id, reason, created_at) VALUES (1, 'spam', ?)", NOW);
  await rejectsWith(assertCanPublish(env, 1), 403);
  run("INSERT INTO mod_cases (public_id, user_id, source, outcome, status, created_at) VALUES ('case000001', 3, 'staff', 'warning', 'active', ?)", NOW);
  await rejectsWith(assertCanPublish(env, 3), 403);
});

test("a ban from before IPv6 networks were folded together still holds", async () => {
  const { env, run } = forum();
  const ip = "2001:db8:1:2:aaaa::1";
  const oldHash = createHash("sha256").update(`wempo-forum-ip:${ip}`).digest("hex");
  run("INSERT INTO bans (id, user_id, reason, created_at) VALUES (7, 1, 'spam', ?)", NOW);
  run("INSERT INTO banned_ips (ip_hash, ban_id, created_at) VALUES (?, 7, ?)", oldHash, NOW);
  assert.notEqual(await requestIpHash(request(null, { ip }), env), oldHash);
  await rejectsWith(assertNetworkNotBanned(request(null, { ip }), env), 403);
  await assertNetworkNotBanned(request(null, { ip: "2001:db8:1:2:bbbb::9" }), env);
});
