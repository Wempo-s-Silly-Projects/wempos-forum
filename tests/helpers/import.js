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

// What the import tests share: an empty forum with an owner, requests to the
// whole Worker, and the timer. scripts/import-score.js uses it too.
import worker from "../../worker.js";
import { randomToken, sha256Hex } from "../../api/core/crypto.js";
import { AnubisRuntime } from "../../api/core/anubis.js";
import { forgetOwnerConfig } from "../../api/core/owner-config.js";
import { ARGON2_NAME } from "../../api/import/argon2.js";
import { runImportTick } from "../../api/import/tick.js";
import { testEnv } from "./d1.js";

export const ORIGIN = "https://wempos-forum.com";
export const NOW_MS = Date.UTC(2026, 11, 26, 12, 0, 0);
const DAY = 86_400;
const CTX = { waitUntil() {} };
// The page every address without a file of its own gets.
const ASSETS = { fetch: async () => new Response('<!doctype html><html lang="en"><head><title>forum</title></head><body></body></html>', { headers: { "Content-Type": "text/html; charset=utf-8" } }) };
const now = () => Math.floor(Date.now() / 1000);

/** The first row of a query, read straight from the database. */
export const row = (env, sql, ...values) => env.FORUM_DB.prepare(sql).bind(...values).runSync().results[0];
export const all = (env, sql, ...values) => env.FORUM_DB.prepare(sql).bind(...values).runSync().results;
export const count = (env, sql, ...values) => Number(row(env, sql, ...values).n);

export function makeEnv(extra = {}) {
  forgetOwnerConfig();
  const env = testEnv({ PASSWORD_PEPPER: "p".repeat(40), CAPTCHA: "off", ASSETS, ...extra });
  env.FORUM_DB.migrate();
  switchImport(env, true);
  return env;
}

/** The owner's switch for the whole import. It ships off. */
export function switchImport(env, isOn) {
  row(env, "INSERT INTO instance_modules (id, enabled, updated_at) VALUES ('community-import', ?, ?) ON CONFLICT(id) DO UPDATE SET enabled = excluded.enabled", isOn ? 1 : 0, now());
  forgetOwnerConfig();
}

export function seedUser(env, { username, role = "member" }) {
  const { id } = row(env, "INSERT INTO users (username, username_key, password_salt, password_hash, role, created_at, totp_enabled) VALUES (?, ?, 's', 'h', ?, ?, ?) RETURNING id",
    username, username.toLowerCase(), role, now(), role === "member" ? 0 : 1);
  row(env, "INSERT INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, 'US', 'FL', '18+', ?)", id, now());
  return id;
}

export function seedPost(env, { authorId, body, parentId = null, visibility = "public" }) {
  return row(env, "INSERT INTO posts (author_id, parent_id, body, visibility, created_at, last_activity_at, board) VALUES (?, ?, ?, ?, ?, ?, 'general') RETURNING id",
    authorId, parentId, body, visibility, now(), now()).id;
}

/** A signed-in browser's headers. Without a user id, a guest's. */
export async function session(env, userId = null) {
  const [token, csrf] = [randomToken(), randomToken()];
  row(env, "INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, ?, ?, ?, ?)", await sha256Hex(token), userId, csrf, now(), now() + DAY);
  return { Cookie: `__Host-wempo_session=${token}`, "X-CSRF-Token": csrf, Origin: ORIGIN };
}

export const send = (env, request) => worker.fetch(request, env, CTX);

/** Asks the whole Worker. A plain object goes as JSON, bytes go as they are. */
export function call(env, path, { method = "GET", as = {}, headers = {}, body } = {}) {
  const isRaw = body === undefined || typeof body === "string" || ArrayBuffer.isView(body);
  return send(env, new Request(ORIGIN + path, {
    method, body: isRaw ? body : JSON.stringify(body), headers: { ...as, ...(isRaw ? {} : { "Content-Type": "application/json" }), ...headers },
  }));
}

export async function answer(response) {
  const body = await response.json();
  if (!response.ok) throw Object.assign(new Error(JSON.stringify(body)), { status: response.status, code: body.code });
  return body;
}

/** The Durable Object binding, with only the object that checks old argon2 passwords. */
export const PASSWORD_OBJECT = { getByName: (name) => (name === ARGON2_NAME ? new AnubisRuntime(null, {}) : undefined) };

/** A forum with an owner. `io` is what the import page hands to runUpload. */
export async function importWorld() {
  const env = makeEnv({ ANUBIS: PASSWORD_OBJECT });
  const owner = await session(env, seedUser(env, { username: "owner", role: "admin" }));
  const io = {
    json: async (path, body) => answer(await call(env, path, { method: "POST", as: owner, body })),
    put: async (path, body) => answer(await call(env, path, { method: "PUT", as: owner, body: Uint8Array.from(body) })),
    sleep: async () => {},
  };
  const post = (path, body = {}) => call(env, `/api/admin/import/${path}`, { method: "POST", as: owner, body });
  const job = () => row(env, "SELECT * FROM import_jobs ORDER BY id DESC LIMIT 1");
  return { env, owner, io, post, job };
}

const notFound = async () => new Response("no", { status: 404 });
export const tick = (env, fetch = notFound, { nowMs = NOW_MS, requestCap } = {}) =>
  runImportTick(env, nowMs, { fetch, sleep: async () => {}, ...(requestCap ? { requestCap } : {}) });

/** Ticks until the job says `want`. Answers how many it took. */
export async function tickUntil(env, want, fetch, { max = 200, ...options } = {}) {
  for (let ticks = 1; ticks <= max; ticks += 1) if ((await tick(env, fetch, options)).status === want) return ticks;
  const { status, last_error: error } = row(env, "SELECT status, last_error FROM import_jobs ORDER BY id DESC LIMIT 1");
  throw new Error(`never ${want}: ${status} ${error}`);
}

export const fileOf = (bytes) => ({ size: bytes.length, stream: () => new Blob([Uint8Array.from(bytes)]).stream() });

/** Takes the log of changed pages away, or puts an empty one there that only the code writes to, not the database's own triggers. */
export function pageChanges(env, { isThere }) {
  for (const { name } of all(env, "SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'page\\_changes%' ESCAPE '\\'")) row(env, `DROP TRIGGER ${name}`);
  row(env, "DROP TABLE IF EXISTS page_changes");
  if (isThere) row(env, "CREATE TABLE page_changes (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT, ref INTEGER, root INTEGER, word TEXT, bumps INTEGER DEFAULT 0, at INTEGER)");
}
