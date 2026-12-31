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

// Set-up for the removal clock's tests: a forum database with people and
// posts put straight into it, and requests as one of them.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import worker from "../../worker.js";
import { forgetOwnerConfig } from "../../api/core/owner-config.js";
import { testEnv } from "./d1.js";

export const ORIGIN = "https://wempos-forum.com";
const DAY = 86400;

export const now = () => Math.floor(Date.now() / 1000);

const MIGRATIONS = new URL("../../migrations/", import.meta.url);
const CLOCK_MIGRATION = 180;

function migrateWithoutClock(database) {
  database.migrate(CLOCK_MIGRATION - 1);
  const later = readdirSync(MIGRATIONS).filter((name) => /^\d{4}_.*\.sql$/.test(name) && Number(name.slice(0, 4)) > CLOCK_MIGRATION).sort();
  for (const name of later) database.database.exec(readFileSync(new URL(name, MIGRATIONS), "utf8"));
}

/** A test env on the full schema with the clock switched on; env.sqlite is the database itself. `clock: false` leaves migration 0180 out. */
export function makeEnv(extra = {}, { clock = true } = {}) {
  const env = testEnv();
  if (clock) env.FORUM_DB.migrate();
  else migrateWithoutClock(env.FORUM_DB);
  forgetOwnerConfig();
  return Object.assign(env, { sqlite: env.FORUM_DB.database, REMOVAL_CLOCK: "on" }, extra);
}

export function seedUser(sqlite, { username, role = "member", facts = true }) {
  const { lastInsertRowid } = sqlite.prepare(
    "INSERT INTO users (username, username_key, password_salt, password_hash, role, created_at, totp_enabled) VALUES (?, ?, 's', 'h', ?, ?, ?)",
  ).run(username, username.toLowerCase(), role, now(), role === "member" ? 0 : 1);
  const id = Number(lastInsertRowid);
  if (facts) sqlite.prepare("INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'US', 'FL', '18+', ?)").run(id, now());
  return id;
}

export function seedPost(sqlite, { authorId, body, parentId = null, visibility = "public" }) {
  return Number(sqlite.prepare(
    "INSERT INTO posts (author_id, parent_id, body, visibility, created_at, last_activity_at, board) VALUES (?, ?, ?, ?, ?, ?, 'general')",
  ).run(authorId, parentId, body, visibility, now(), now()).lastInsertRowid);
}

/** A signed-in browser: what makeRequest needs to be this member. Null is a guest. */
export function forgeSession(sqlite, userId) {
  const token = randomBytes(33).toString("base64url");
  const csrf = randomBytes(24).toString("base64url");
  sqlite.prepare("INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, ?, ?, ?, ?)")
    .run(createHash("sha256").update(token).digest("hex"), userId, csrf, now(), now() + DAY);
  return { cookie: `__Host-wempo_session=${token}`, csrf };
}

export function makeRequest(path, { method = "GET", body, session } = {}) {
  const headers = {
    ...(session ? { Cookie: session.cookie } : {}),
    ...(session && method !== "GET" ? { Origin: ORIGIN, "X-CSRF-Token": session.csrf } : {}),
    ...(body === undefined ? {} : { "Content-Type": "application/json" }),
  };
  return new Request(ORIGIN + path, { method, headers, body: body === undefined ? null : JSON.stringify(body) });
}

/** One request through the whole Worker, its background work included. */
export async function call(env, path, options) {
  const background = [];
  const answer = await worker.fetch(makeRequest(path, options), env, { waitUntil: (work) => background.push(work) });
  await Promise.all(background);
  return answer;
}
