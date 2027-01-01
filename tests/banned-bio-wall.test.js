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

// Owner decision (2026-12-31 "Hide them" card): while a member is actively
// banned, their profile bio and their wall hide from everyone but staff and
// the member themselves, and come back the moment the ban ends. A read-time
// gate (an unban restores with no write). Pronouns, name, avatar, role and the
// ban banner stay — only the bio and the wall hide.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createSession } from "../api/core/auth.js";
import { HttpError } from "../api/core/errors.js";
import { handleProfileRoutes } from "../api/profiles.js";
import { handleSearchRoutes } from "../api/search.js";
import { handleWallRoutes } from "../api/wall.js";
import { testEnv } from "./helpers/d1.js";

const NOW = Math.floor(Date.now() / 1000);
const ORIGIN = "https://forum.test";
const HANDLERS = [handleProfileRoutes, handleWallRoutes, handleSearchRoutes];

// 1 Ann and 2 Ben are members; 2 Ben is the one who gets banned. 4 Olu is the
// owner (staff). Ben keeps a bio and a wall note left by Ann.
async function forum() {
  const env = testEnv({ PASSWORD_PEPPER: "p".repeat(40) });
  env.FORUM_DB.migrate();
  const run = (sql, ...binds) => env.FORUM_DB.prepare(sql).bind(...binds).runSync();
  for (const [id, name, role] of [[1, "Ann", "member"], [2, "Ben", "member"], [4, "Olu", "admin"]]) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role, totp_enabled, bio) VALUES (?, ?, ?, 's', 'h', ?, ?, ?, ?)",
      id, name, name.toLowerCase(), NOW - 86400, role, role === "member" ? 0 : 1, id === 2 ? "secretword bio" : "");
    run("INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'CA', '', '18+', ?)", id, NOW);
  }
  run("INSERT INTO wall_posts (owner_id, author_id, body, created_at) VALUES (2, 1, 'a friendly note', ?)", NOW);
  return { env, run };
}

const banBen = (run) => run("INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (2, 'spam', 4, ?)", NOW);

async function caller(env, userId = null) {
  const minted = userId ? await createSession(new Request(ORIGIN), env, userId) : null;
  const headers = { Origin: ORIGIN, "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" };
  if (minted) Object.assign(headers, { Cookie: minted.setCookie.split(";")[0], "X-CSRF-Token": minted.csrfToken });
  return async (method, path) => {
    const request = new Request(ORIGIN + path, { method, headers });
    const url = new URL(request.url);
    for (const handler of HANDLERS) {
      const response = await handler(request, env, url, url.pathname, method);
      if (response) return response.headers.get("Content-Type")?.startsWith("application/json") ? response.json() : response;
    }
    return null;
  };
}

const rejects = (promise, status) =>
  assert.rejects(promise, (e) => e instanceof HttpError && e.status === status);

test("a banned member's bio blanks on their profile; staff and self still see it", async () => {
  const { env, run } = await forum();
  assert.equal((await (await caller(env))("GET", "/api/users/ben")).bio, "secretword bio"); // before the ban
  banBen(run);
  for (const viewer of [null, 1]) {
    const profile = await (await caller(env, viewer))("GET", "/api/users/ben");
    assert.equal(profile.banned, true, "the ban banner still shows");
    assert.equal(profile.bio, "", "a banned member's bio leaked");
  }
  assert.equal((await (await caller(env, 4))("GET", "/api/users/ben")).bio, "secretword bio", "staff still see it");
  assert.equal((await (await caller(env, 2))("GET", "/api/users/ben")).bio, "secretword bio", "the member still sees their own");
});

test("a banned member's wall 403s for others; staff and self read it", async () => {
  const { env, run } = await forum();
  assert.ok((await (await caller(env))("GET", "/api/users/2/wall")).wall.length >= 1); // readable before the ban
  banBen(run);
  await rejects((await caller(env))("GET", "/api/users/2/wall"), 403); // guest
  await rejects((await caller(env, 1))("GET", "/api/users/2/wall"), 403); // another member
  assert.ok((await (await caller(env, 4))("GET", "/api/users/2/wall")).wall.length >= 1, "staff still read it");
  assert.ok((await (await caller(env, 2))("GET", "/api/users/2/wall")).wall.length >= 1, "the member still reads their own");
});

test("member search blanks a banned bio and never matches it; the name still lists", async () => {
  const { env, run } = await forum();
  banBen(run);
  for (const viewer of [null, 1]) {
    const byBio = await (await caller(env, viewer))("GET", "/api/search?q=secretword");
    assert.equal(byBio.users.some((u) => u.id === 2), false, "matched on a banned bio");
    const byName = (await (await caller(env, viewer))("GET", "/api/search?q=ben")).users.find((u) => u.id === 2);
    assert.ok(byName, "the name still matches");
    assert.equal(byName.bio, "", "a banned bio leaked in search");
  }
  const staff = (await (await caller(env, 4))("GET", "/api/search?q=ben")).users.find((u) => u.id === 2);
  assert.equal(staff?.bio, "secretword bio", "staff still see it in search");
});

test("an unban restores the bio and the wall (read-time, no write to content)", async () => {
  const { env, run } = await forum();
  banBen(run);
  assert.equal((await (await caller(env))("GET", "/api/users/ben")).bio, "");
  await rejects((await caller(env))("GET", "/api/users/2/wall"), 403);
  run("UPDATE bans SET revoked_at = ? WHERE user_id = 2", NOW);
  assert.equal((await (await caller(env))("GET", "/api/users/ben")).bio, "secretword bio", "unban restores the bio");
  assert.ok((await (await caller(env))("GET", "/api/users/2/wall")).wall.length >= 1, "unban restores the wall");
});
