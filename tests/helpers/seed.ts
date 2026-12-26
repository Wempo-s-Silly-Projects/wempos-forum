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

// Seeding + request helpers shared by the suites. Rows go straight into the
// node:sqlite referee; sessions are FORGED the way api/core/auth.ts reads
// them (sessions.token_hash = sha256(token), cookie __Host-wempo_session).
import { createHash, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { LibsqlForumDb } from "../../api/core/forum-db-libsql.ts";
import { hashPassword } from "../../api/core/passwords.ts";
import worker from "../../worker.ts";
import type { DatabaseSync } from "node:sqlite";
import { TEST_PEPPER } from "./d1.ts";
import type { TestEnv } from "./d1.ts";

export const ORIGIN = "https://wempos-forum.com";
const DAY = 86400;

export const now = () => Math.floor(Date.now() / 1000);
export const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

// facts: the member facts quick check (0131) is answered by default, so a
// seeded member can post; pass facts: false for a member who hasn't answered.
export interface SeedUserOptions { username: string; role?: string; password?: string | null; facts?: boolean }
export async function seedUser(sqlite: DatabaseSync, { username, role = "member", password = null, facts = true }: SeedUserOptions): Promise<number> {
  const hashed = password
    ? await hashPassword(password, TEST_PEPPER)
    : { salt: "0".repeat(32), hash: "0".repeat(64), version: 1 };
  const info = sqlite.prepare(
    "INSERT INTO users (username, username_key, password_salt, password_hash, password_version, role, created_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(username, username.toLowerCase(), hashed.salt, hashed.hash, hashed.version, role, now());
  const id = Number(info.lastInsertRowid);
  if (facts) seedFacts(sqlite, id);
  return id;
}

export function seedFacts(sqlite: DatabaseSync, userId: number, { country = "US", region = "FL", ageBracket = "18+" } = {}): void {
  sqlite.prepare(
    "INSERT OR REPLACE INTO member_facts (user_id, country, region, age_bracket, updated_at) VALUES (?, ?, ?, ?, ?)",
  ).run(userId, country, region, ageBracket, now());
}

export interface SeedPostOptions {
  authorId: number;
  body: string;
  parentId?: number | null;
  visibility?: string;
  board?: string;
}
export function seedPost(sqlite: DatabaseSync, { authorId, body, parentId = null, visibility = "public", board = "general" }: SeedPostOptions): number {
  const at = now();
  const info = sqlite.prepare(
    "INSERT INTO posts (author_id, parent_id, body, visibility, created_at, last_activity_at, board) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(authorId, parentId, body, visibility, at, at, board);
  return Number(info.lastInsertRowid);
}

// expiresIn: seconds from now (negative = already expired), null = permanent.
export function seedBan(sqlite: DatabaseSync, userId: number, expiresIn: number | null = null): void {
  const expires = expiresIn === null ? null : now() + expiresIn;
  sqlite.prepare("INSERT INTO bans (user_id, reason, created_at, expires_at) VALUES (?, ?, ?, ?)")
    .run(userId, "test", now() - DAY, expires);
}

export interface ForgedSession { cookie: string; csrf: string }
// userId null forges a guest session (no account), as sign-up and login use.
export function forgeSession(sqlite: DatabaseSync, userId: number | null): ForgedSession {
  const token = randomBytes(33).toString("base64url"); // 44 chars, matches /^[A-Za-z0-9_-]{40,50}$/
  const csrf = randomBytes(24).toString("base64url");
  sqlite.prepare("INSERT INTO sessions (token_hash, user_id, csrf_token, created_at, expires_at) VALUES (?, ?, ?, ?, ?)")
    .run(sha256(token), userId, csrf, now(), now() + DAY);
  return { cookie: "__Host-wempo_session=" + token, csrf };
}

// Builds a request; a session adds the cookie, and for mutations the
// same-origin + CSRF headers requireUser() demands.
export interface RequestOptions {
  method?: string;
  body?: unknown;
  headers?: HeadersInit;
  session?: ForgedSession | null;
  host?: string;
  // Where waitUntil work goes; the default drops it.
  context?: ExecutionContext;
}
export function makeRequest(path: string, { method = "GET", body, headers = {}, session, host = ORIGIN }: RequestOptions = {}): Request {
  const finalHeaders = new Headers(headers);
  if (session) {
    finalHeaders.set("Cookie", session.cookie);
    if (method !== "GET") {
      finalHeaders.set("Origin", host);
      finalHeaders.set("X-CSRF-Token", session.csrf);
    }
  }
  let payload = body as BodyInit | undefined;
  if (body !== undefined && typeof body !== "string") {
    payload = JSON.stringify(body);
    finalHeaders.set("Content-Type", "application/json");
  }
  return new Request(host + path, { method, headers: finalHeaders, body: payload ?? null });
}

const TEST_CONTEXT = { waitUntil() {} } as unknown as ExecutionContext;

// With FORUM_TEST_DRIVER=libsql, the most database round trips any request
// made, per route (ids folded to :id). FORUM_DB_BUDGET_REPORT=<file> writes
// it as JSON on exit; tests/db-round-trip-budget.test.ts reads the live map.
export const roundTripsByRoute = new Map<string, number>();
if (process.env.FORUM_DB_BUDGET_REPORT) {
  const file = process.env.FORUM_DB_BUDGET_REPORT;
  process.once("exit", () => {
    const existing: Record<string, number> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) as Record<string, number> : {};
    for (const [route, count] of roundTripsByRoute) existing[route] = Math.max(existing[route] ?? 0, count);
    writeFileSync(file, JSON.stringify(existing, null, 1));
  });
}

export function routeKey(method: string, path: string): string {
  return method + " " + (path.split("?")[0] ?? path).replace(/\/(?:\d+|[0-9A-F]{10})(?=\/|$)/g, "/:id");
}

// Workers Free allows 50 subrequests per invocation and every Turso query is
// one. 40 leaves room for the other fetches a request makes (AI, previews).
export const DB_ROUND_TRIP_BUDGET = 40;

export async function call(env: TestEnv, path: string, options?: RequestOptions): Promise<Response> {
  const db = env.FORUM_DB as unknown;
  if (!(db instanceof LibsqlForumDb)) return worker.fetch(makeRequest(path, options), env, options?.context ?? TEST_CONTEXT);
  // A view of its own, so concurrent calls in one test don't add up.
  const view = LibsqlForumDb.requestView(db);
  const response = await worker.fetch(makeRequest(path, options), { ...env, FORUM_DB: view } as unknown as TestEnv, options?.context ?? TEST_CONTEXT);
  const key = routeKey(options?.method ?? "GET", path);
  roundTripsByRoute.set(key, Math.max(roundTripsByRoute.get(key) ?? 0, view.roundTrips));
  if (view.roundTrips > DB_ROUND_TRIP_BUDGET) {
    throw new Error(`${key} made ${view.roundTrips} database calls; the Turso budget is ${DB_ROUND_TRIP_BUDGET} per request`);
  }
  return response;
}
