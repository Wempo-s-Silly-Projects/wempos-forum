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

// A small forum with its whole Worker, for tests that ask it things over HTTP.
import assert from "node:assert/strict";
import worker from "../../worker.js";
import { createSession } from "../../api/core/auth.js";
import { forgetOwnerConfig } from "../../api/core/owner-config.js";
import { resetCounts } from "../../api/core/write-behind.js";
import { contractProblems } from "./contract.js";
import { testEnv } from "./d1.js";

export const NOW = Math.floor(Date.now() / 1000);
const ORIGIN = "https://forum.test";

/**
 * Forces a race: `other` runs to its end right before the first batch that has
 * `part` in its SQL, so after everything that request had read.
 */
export function justBefore(env, part, other) {
  const batch = env.FORUM_DB.batch.bind(env.FORUM_DB);
  env.FORUM_DB.batch = async (statements) => {
    if (statements.some(({ sql }) => sql.includes(part))) {
      env.FORUM_DB.batch = batch;
      await other();
    }
    return batch(statements);
  };
}

export const [OWNER, ADMIN, ANN, BOB, BANNED, BLOCKED] = [1, 2, 3, 4, 5, 6];
/**
 * Six members: Ban is banned, and Ann and Blo have a block between them. Each
 * asker ({ guest, ann, ... }) is (path, method, body, extraHeaders) =>
 * { status, headers, body }; a FormData body is sent as a form. `as(userId)`
 * makes one more asker with a fresh session (null for a guest), and
 * `withKey(token)` one that sends an API key and no cookie. What guests, plain
 * members and keys get back is held against the API's document (contract.js).
 */
export async function forum() {
  resetCounts();
  const env = testEnv();
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync().results;
  const people = [[OWNER, "Olu", "admin"], [ADMIN, "Mia", "moderator"], [ANN, "Ann", "member"], [BOB, "Bob", "member"], [BANNED, "Ban", "member"], [BLOCKED, "Blo", "member"]];
  for (const [id, name, role] of people) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role, totp_enabled) VALUES (?, ?, ?, 's', 'h', ?, ?, ?)",
      id, name, name.toLowerCase(), NOW, role, role === "member" ? 0 : 1);
    run("INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'CA', '', '18+', ?)", id, NOW);
  }
  run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'x', ?, ?)", BANNED, OWNER, NOW);
  run("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)", ANN, BLOCKED, NOW);
  const post = (id, author, { parent = null, body = `post ${id}`, board = "general", visibility = "public", at = NOW - 1000 + id, pinned = null } = {}) =>
    run("INSERT INTO posts (id, author_id, parent_id, body, board, visibility, created_at, last_activity_at, pinned_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id, author, parent, body, board, visibility, at, at, pinned);
  const setting = (key, value) => {
    run("INSERT OR REPLACE INTO site_settings (key, value, updated_at) VALUES (?, ?, 1)", key, String(value));
    forgetOwnerConfig();
  };
  const switchOn = (id) => {
    run("INSERT OR REPLACE INTO instance_modules (id, enabled, updated_at) VALUES (?, 1, 1)", id);
    forgetOwnerConfig();
  };
  const askWith = (headers, { isGuest = false, isStaff = false } = {}) =>
    async (path, method = "GET", body = undefined, extra = {}) => {
      const background = [];
      const isRaw = body instanceof FormData || ArrayBuffer.isView(body);
      const reply = await worker.fetch(new Request(ORIGIN + "/api/" + path, {
        method,
        headers: { ...headers, ...(isRaw ? {} : { "Content-Type": "application/json" }), ...extra },
        body: isRaw ? body : body && JSON.stringify(body),
      }), env, { waitUntil: (task) => background.push(task) });
      const isJson = reply.headers.get("Content-Type")?.includes("json");
      const read = isJson ? await reply.json() : new Uint8Array(await reply.arrayBuffer());
      await Promise.all(background);
      const type = reply.headers.get("Content-Type") ?? "";
      const wrong = isStaff ? [] : contractProblems({ method, path: "/api/" + path, status: reply.status, type, body: read, headers: reply.headers, isGuest: isGuest && !extra.Cookie && !extra.Authorization });
      assert.deepEqual(wrong, [], `${method} /api/${path} answers something its document doesn't say`);
      return { status: reply.status, headers: reply.headers, body: read };
    };
  const as = async (userId) => {
    const { setCookie, csrfToken } = await createSession(new Request(ORIGIN), env, userId);
    const headers = { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", Cookie: setCookie.split(";")[0], "X-CSRF-Token": csrfToken };
    const isStaff = userId !== null && run("SELECT role FROM users WHERE id = ?", userId)[0]?.role !== "member";
    return askWith(headers, { isGuest: userId === null, isStaff });
  };
  const withKey = (token) => askWith({ Authorization: "Bearer " + token });
  const [guest, owner, admin, ann, bob, blocked] = await Promise.all([null, OWNER, ADMIN, ANN, BOB, BLOCKED].map(as));
  return { env, run, post, setting, switchOn, as, withKey, guest, owner, admin, ann, bob, blocked };
}
