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

// Old members back in: the owner makes a one-use link for one imported
// account, the member opens it and picks a password. Works for every
// source, Discord included, and needs none of their old passwords.
//
//   GET  /api/admin/import/members?q=          unclaimed imported accounts
//   POST /api/admin/import/claim-link {jobId, sourceId}   owner only
//   POST /api/auth/claim {token, password}     the member
//
// The link holds the whole token; import_members keeps only its SHA-256, so
// a database copy can't open an account. The expiry sits inside the token
// and is covered by that hash. A new link replaces the last one. Only an
// account that still has the placeholder password can be claimed: never one
// already claimed, a bot, the shared "former member", or someone made staff
// since. Claiming signs nobody in: bans and 2FA run on the sign-in that
// follows, and the age and country questions (api/member-facts.ts) still
// come before they can post, like for any member who never answered them.
import { requireAdmin, requireCsrf, assertNetworkNotBanned, assertNotBanned } from "../core/auth.ts";
import { nowSeconds, randomToken, sha256Hex } from "../core/crypto.ts";
import { forumDb } from "../core/forum-db.ts";
import { HttpError, json, rateLimit, readJson } from "../core/http.ts";
import { assertPasswordPolicy } from "../core/password-policy.ts";
import { hashPassword, isValidPassword } from "../core/passwords.ts";
import { configuredOrigin } from "../core/site.ts";
import { wroteRow } from "../core/write-result.ts";
import { FORMER_MEMBER_SOURCE, PLACEHOLDER_SECRET } from "./batch.ts";

const NO_STORE = { "Cache-Control": "no-store" };
const LINK_INVALID = "that link expired or was already used. ask for a new one.";
const LINK_DAYS = 14;
const DAY_SECONDS = 86_400;
const MAX_RESULTS = 20;
const MAX_QUERY = 24;
const MAX_TOKEN = 400;
const MAX_SOURCE_ID = 200;
const TOKEN = /^(\d{1,12})\.([A-Za-z0-9_-]{1,300})\.(\d{10,11})\.[A-Za-z0-9_-]{20,64}$/;

/** The rows a claim may touch: real people, still on the placeholder. A
 *  hidden member's own row points at the shared "former member" account, so
 *  the check is on the account, not only on that account's own row. */
const CLAIMABLE = "m.is_bot = 0 AND NOT EXISTS (SELECT 1 FROM import_members f " +
  "WHERE f.job_id = m.job_id AND f.source_id = ? AND f.user_id = m.user_id) AND u.role = 'member' AND u.password_hash = ?";
const claimableBinds = [FORMER_MEMBER_SOURCE, PLACEHOLDER_SECRET] as const;

const toBase64Url = (text: string): string =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_");

function fromBase64Url(text: string): string | null {
  try {
    const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
    return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
  } catch {
    return null;
  }
}

export interface ClaimToken { readonly jobId: number; readonly sourceId: string; readonly expiresAt: number }

export function parseClaimToken(value: unknown): ClaimToken | null {
  if (typeof value !== "string" || value.length > MAX_TOKEN) return null;
  const parts = TOKEN.exec(value);
  const sourceId = parts ? fromBase64Url(parts[2] as string) : null;
  return parts && sourceId ? { jobId: Number(parts[1]), sourceId, expiresAt: Number(parts[3]) } : null;
}

async function listMembers(request: Request, env: Env, url: URL): Promise<Response> {
  await requireAdmin(request, env, false);
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase().slice(0, MAX_QUERY);
  if (q === "") return json({ members: [] }, 200, NO_STORE);
  const { results } = await forumDb(env).prepare(
    "SELECT m.job_id, m.source_id, u.username FROM import_members m JOIN users u ON u.id = m.user_id " +
      `WHERE ${CLAIMABLE} AND instr(u.username_key, ?) > 0 ORDER BY u.username_key LIMIT ?`,
  ).bind(...claimableBinds, q, MAX_RESULTS).all();
  const members = (results ?? []).map((row) => ({ jobId: Number(row.job_id), sourceId: String(row.source_id), username: String(row.username) }));
  return json({ members }, 200, NO_STORE);
}

async function makeLink(request: Request, env: Env, url: URL): Promise<Response> {
  const session = await requireAdmin(request, env, true);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", "import-claim:" + session.user.id);
  const body = await readJson(request);
  const jobId = Number(body.jobId);
  const sourceId = typeof body.sourceId === "string" && body.sourceId.length <= MAX_SOURCE_ID ? body.sourceId : "";
  if (!Number.isSafeInteger(jobId) || jobId < 1 || sourceId === "") throw new HttpError(404, "couldn't find that.");
  const expiresAt = nowSeconds() + LINK_DAYS * DAY_SECONDS;
  const token = [jobId, toBase64Url(sourceId), expiresAt, randomToken()].join(".");
  const saved = await forumDb(env).prepare(
    "UPDATE import_members AS m SET claim_code_hash = ? WHERE m.job_id = ? AND m.source_id = ? AND EXISTS (" +
      `SELECT 1 FROM users u WHERE u.id = m.user_id AND ${CLAIMABLE})`,
  ).bind(await sha256Hex(token), jobId, sourceId, ...claimableBinds).run();
  if (!wroteRow(saved)) throw new HttpError(404, "couldn't find that.");
  // Always the forum's own address: this route is called from the admin host.
  const origin = configuredOrigin((env as { SITE_ORIGIN?: unknown }).SITE_ORIGIN) || url.origin;
  return json({ link: `${origin}/signin#claim=${token}`, expiresAt }, 201, NO_STORE);
}

async function claim(request: Request, env: Env): Promise<Response> {
  await assertNetworkNotBanned(request, env);
  await requireCsrf(request, env);
  await rateLimit(request, env, "login");
  const body = await readJson(request);
  const parsed = parseClaimToken(body.token);
  if (!parsed || parsed.expiresAt <= nowSeconds()) throw new HttpError(400, LINK_INVALID);
  const hash = await sha256Hex(body.token as string);
  const db = forumDb(env);
  const found = await db.prepare(
    "SELECT u.id, u.username FROM import_members m JOIN users u ON u.id = m.user_id " +
      `WHERE m.job_id = ? AND m.source_id = ? AND m.claim_code_hash = ? AND ${CLAIMABLE} LIMIT 1`,
  ).bind(parsed.jobId, parsed.sourceId, hash, ...claimableBinds).first();
  if (!found) throw new HttpError(400, LINK_INVALID);
  // Checked after the link, so a typo doesn't use it up.
  if (!isValidPassword(body.password)) throw new HttpError(400, "password must be 12–128 characters long.");
  await assertPasswordPolicy(env, request, body.password);
  const password = await hashPassword(body.password, env.PASSWORD_PEPPER);
  // The placeholder guard makes this first-come: a second tab changes nothing.
  const results = await db.batch([
    db.prepare(
      "UPDATE users SET password_salt = ?, password_hash = ?, password_version = ? WHERE id = ? AND role = 'member' AND password_hash = ? AND EXISTS (" +
        "SELECT 1 FROM import_members WHERE job_id = ? AND source_id = ? AND claim_code_hash = ?)",
    ).bind(password.salt, password.hash, password.version, Number(found.id), PLACEHOLDER_SECRET, parsed.jobId, parsed.sourceId, hash),
    db.prepare("UPDATE import_members SET claim_code_hash = NULL WHERE job_id = ? AND source_id = ? AND claim_code_hash = ?")
      .bind(parsed.jobId, parsed.sourceId, hash),
  ]);
  if (!wroteRow(results[0])) throw new HttpError(400, LINK_INVALID);
  return json({ username: String(found.username) }, 200, NO_STORE);
}

export async function handleClaimRoutes(request: Request, env: Env, url: URL, path: string, method: string): Promise<Response | null> {
  if (path === "/api/admin/import/members" && method === "GET") return listMembers(request, env, url);
  if (path === "/api/admin/import/claim-link" && method === "POST") return makeLink(request, env, url);
  if (path === "/api/auth/claim" && method === "POST") return claim(request, env);
  return null;
}
