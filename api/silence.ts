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

// Silence (Discourse-parity F2; Discourse's `silence`, rebuilt for this forum
// with no Discourse code): a member who can still READ, react and follow but
// cannot publish. Module user-silence, off by default, admin/owner only.
//   GET    /api/admin/silence             -> { silences, maxHours }
//   POST   /api/admin/silence             { username, hours, reason } -> 201
//   DELETE /api/admin/silence/<userId>    lifts it
// Never against an admin, the owner or yourself. Every silence and lift is
// written to mod_staff_events (the mod log); the member reads the reason in
// their statement of reasons (api/statements.ts). Enforcement is assertNotSilenced,
// called from assertCanPublish: ONE indexed row lookup, and the module flag is
// only consulted when a row is found. The 403 names the end date, not the
// reason (that's in the member's statement).
import { memberStatement, reverseStatements } from "./core/statements.ts";
import { readStatementReason } from "./statements.ts";
import { forumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireStaff } from "./core/auth.ts";
export { assertNotSilenced } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { wroteRow } from "./core/write-result.ts";
import { applyWordFilter } from "./filter.ts";
import { filterWords } from "./filterstore.ts";

export const SILENCE_MODULE = "user-silence"; // keep in step with SILENCE_MODULE_ID in core/auth.ts
export const SILENCE_PATH = "/api/admin/silence";
export const MAX_SILENCE_HOURS = 366 * 24;
export const MAX_SILENCE_REASON = 500;
const NO_STORE = { "Cache-Control": "no-store" };
const ACTIVE_LIMIT = 100;

export function parseSilenceHours(raw: unknown): number | null {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 1 && raw <= MAX_SILENCE_HOURS ? raw : null;
}

export function parseSilenceReason(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const reason = raw.normalize("NFC").trim();
  return reason && reason.length <= MAX_SILENCE_REASON ? reason : null;
}

async function listSilences(request: Request, env: Env): Promise<Response> {
  await requireStaff(request, env, false);
  await rateLimit(request, env, "read");
  const { results = [] } = await forumDb(env).prepare(
    "SELECT s.user_id, s.reason, s.created_at, s.expires_at, u.username, c.username AS by_name " +
    "FROM user_silences s JOIN users u ON u.id = s.user_id LEFT JOIN users c ON c.id = s.created_by " +
    "WHERE s.revoked_at IS NULL AND s.expires_at > ? ORDER BY s.expires_at DESC LIMIT ?",
  ).bind(nowSeconds(), ACTIVE_LIMIT).all<Record<string, unknown>>();
  return json({
    silences: results.map((row) => ({
      userId: Number(row.user_id), username: String(row.username), reason: String(row.reason),
      by: row.by_name ? String(row.by_name) : null,
      createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
      expiresAt: new Date(Number(row.expires_at) * 1000).toISOString(),
    })),
    maxHours: MAX_SILENCE_HOURS,
  }, 200, NO_STORE);
}

async function createSilence(request: Request, env: Env): Promise<Response> {
  const session = await requireStaff(request, env);
  const me = Number(session.user.id);
  await assertNotBanned(env, me);
  await rateLimit(request, env, "write", "silence:" + me);
  const input = ((await readJson(request)) ?? {}) as { username?: unknown; hours?: unknown; reason?: unknown };
  const hours = parseSilenceHours(input.hours);
  const reason = parseSilenceReason(input.reason);
  if (hours === null) throw new HttpError(400, `pick a length between 1 and ${MAX_SILENCE_HOURS} hours.`);
  if (reason === null) throw new HttpError(400, `give a reason, up to ${MAX_SILENCE_REASON} characters.`);
  const { rule = null, law = null } = readStatementReason(input, env);
  const name = typeof input.username === "string" ? input.username.trim() : "";
  const target = name ? await forumDb(env).prepare("SELECT id, role FROM users WHERE username = ? COLLATE NOCASE LIMIT 1").bind(name).first<{ id: number; role: string }>() : null;
  if (!target) throw new HttpError(404, "couldn't find that member.");
  if (Number(target.id) === me || target.role !== "member") throw new HttpError(403, "admins and the owner can't be silenced.");
  const now = nowSeconds();
  const expires = now + hours * 3600;
  const db = forumDb(env);
  // One active silence per member, decided inside the INSERT.
  const [inserted] = await db.batch([
    db.prepare(
      "INSERT INTO user_silences (user_id, reason, created_by, created_at, expires_at) " +
      "SELECT ?, ?, ?, ?, ? WHERE NOT EXISTS (SELECT 1 FROM user_silences WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?)",
    ).bind(target.id, reason, me, now, expires, target.id, now),
    memberStatement(db, "silence", { userId: Number(target.id), kind: "account", id: Number(target.id) }, {
      rule, law, explanation: applyWordFilter(reason, filterWords(env)), decidedBy: me, endsAt: expires, now,
    }, { chained: true }),
  ]);
  if (!wroteRow(inserted)) throw new HttpError(409, "that member is already silenced. lift it first to change it.");
  await db.prepare(
    "INSERT INTO mod_staff_events (actor_id, action, reason, before_json, after_json, created_at) VALUES (?, 'silence', ?, NULL, ?, ?)",
  ).bind(me, reason, JSON.stringify({ userId: Number(target.id), hours, expiresAt: expires }), now).run();
  return json({ ok: true, userId: Number(target.id), expiresAt: new Date(expires * 1000).toISOString() }, 201);
}

async function liftSilence(request: Request, env: Env, userId: number): Promise<Response> {
  const session = await requireStaff(request, env);
  const me = Number(session.user.id);
  await assertNotBanned(env, me);
  await rateLimit(request, env, "write", "silence:" + me);
  const now = nowSeconds();
  const db = forumDb(env);
  const [done] = await db.batch([
    db.prepare(
      "UPDATE user_silences SET revoked_at = ?, revoked_by = ? WHERE user_id = ? AND revoked_at IS NULL AND expires_at > ?",
    ).bind(now, me, userId, now),
    reverseStatements(db, ["silence"], "account", userId, "lifted", now),
  ]);
  if (!wroteRow(done)) throw new HttpError(404, "that member isn't silenced.");
  await forumDb(env).prepare(
    "INSERT INTO mod_staff_events (actor_id, action, reason, before_json, after_json, created_at) VALUES (?, 'unsilence', NULL, ?, NULL, ?)",
  ).bind(me, JSON.stringify({ userId }), now).run();
  return json({ ok: true });
}

export async function handleSilenceRoutes(request: Request, env: Env, url: URL): Promise<Response | null> {
  const path = url.pathname;
  if (path === SILENCE_PATH) {
    if (request.method === "GET") return listSilences(request, env);
    if (request.method === "POST") return createSilence(request, env);
    throw new HttpError(405, "that doesn't work here.");
  }
  const match = path.match(/^\/api\/admin\/silence\/([0-9]{1,12})$/);
  if (!match) return null;
  if (request.method !== "DELETE") throw new HttpError(405, "that doesn't work here.");
  return liftSilence(request, env, Number(match[1]));
}
