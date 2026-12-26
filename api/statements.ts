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

// Statements of reasons, the reading side (the writing side and the map of
// decision sources are in api/core/statements.ts):
//   GET /api/me/statements?before=<id>      the member's own, newest first
//   GET /api/admin/statements?user=&kind=&restriction=&before=   staff only
// Admins see who decided; the member never does. Kept for 6 months after the
// restriction ends (time to appeal, complain or go to court) and 3 years at
// most, so an open-ended one doesn't stay forever; pruneStatements runs on
// the daily cron.
import { forumDb } from "./core/forum-db.ts";
import { requireSignedInRead, requireStaff } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { applyWordFilter } from "./filter.ts";
import { filterWords } from "./filterstore.ts";
import { LEGAL_CONTACT } from "./legal.ts";
import type { StatementInput } from "./core/statements.ts";

type Row = Readonly<Record<string, unknown>>;

export const STATEMENTS_PATH = "/api/me/statements";
export const ADMIN_STATEMENTS_PATH = "/api/admin/statements";
export const STATEMENTS_PAGE = 20;
export const KEEP_AFTER_END_SECONDS = 183 * 86400;
export const KEEP_AT_MOST_SECONDS = 3 * 365 * 86400;
const PRUNE_BATCH = 5000;
const NO_STORE = { "Cache-Control": "private, no-store" };
const PUBLIC_ID = /^[0-9a-f]{16}$/;
const TARGET_KINDS = new Set(["post", "reply", "account", "avatar", "profile_field", "profile_css", "image", "gif", "emoji", "lobby", "dm", "wall"]);
const RESTRICTIONS = new Set(["removal", "visibility", "account_suspension", "account_termination", "feature_limit"]);
const REASON_LIMITS = Object.freeze({ memberReason: 1000, rule: 200, law: 200 });

// What staff may add to a restricting request, all optional: memberReason
// (what the member reads), rule (which house rule) and law (makes it a legal
// ground). Absent fields fall back to the source's truthful default.
export function readStatementReason(body: unknown, env: Env): Pick<StatementInput, "explanation" | "rule" | "law"> {
  const read = (name: keyof typeof REASON_LIMITS): string | null => {
    const value: unknown = body && typeof body === "object" ? Reflect.get(body, name) : null;
    if (value === undefined || value === null || value === "") return null;
    const max = REASON_LIMITS[name];
    if (typeof value !== "string" || value.length > max) throw new HttpError(400, `${name} has to be text, up to ${max} characters.`);
    return applyWordFilter(value.normalize("NFC").trim(), filterWords(env)) || null;
  };
  return { explanation: read("memberReason"), rule: read("rule"), law: read("law") };
}

// For routes that never needed a body: none at all is fine, a broken one isn't.
export async function optionalStatementReason(request: Request, env: Env): Promise<ReturnType<typeof readStatementReason>> {
  const hasBody = request.body !== null && request.headers.get("Content-Type") !== null && request.headers.get("Content-Length") !== "0";
  return readStatementReason(hasBody ? await readJson(request) : {}, env);
}

const iso = (seconds: unknown): string | null =>
  (seconds === null || seconds === undefined ? null : new Date(Number(seconds) * 1000).toISOString());

const MEMBER_COLUMNS =
  "s.public_id, s.target_kind, s.target_id, s.restriction, s.starts_at, s.ends_at, s.territory, s.facts, s.origin, " +
  "s.automated_detection, s.automated_decision, s.ground, s.ground_ref, s.explanation, s.redress, s.case_id, s.created_at, " +
  "s.reversed_at, s.reversal";

export const EXPORT_STATEMENTS_SQL =
  `SELECT ${MEMBER_COLUMNS} FROM moderation_statements s WHERE s.user_id = ? ORDER BY s.id DESC`;

// Every field the member gets. decided_by and source are left out on purpose.
export function shapeStatement(row: Row, now: number = nowSeconds()): Record<string, unknown> {
  const reversed = row.reversed_at !== null && row.reversed_at !== undefined;
  const ended = row.ends_at !== null && row.ends_at !== undefined && Number(row.ends_at) <= now;
  return {
    id: row.public_id,
    status: reversed ? "reversed" : ended ? "ended" : "active",
    target: { kind: row.target_kind, id: row.target_id },
    restriction: row.restriction,
    startsAt: iso(row.starts_at),
    endsAt: iso(row.ends_at),
    territory: row.territory,
    facts: row.facts,
    origin: row.origin,
    automatedDetection: Number(row.automated_detection) === 1,
    automatedDecision: Number(row.automated_decision) === 1,
    ground: { kind: row.ground, reference: row.ground_ref },
    explanation: row.explanation,
    redress: { kind: row.redress, caseId: row.case_id ?? null, contact: LEGAL_CONTACT, court: true },
    createdAt: iso(row.created_at),
    reversedAt: iso(row.reversed_at),
    reversal: row.reversal ?? null,
  };
}

function readCursor(url: URL): string | null {
  const before = url.searchParams.get("before");
  if (before === null || before === "") return null;
  if (!PUBLIC_ID.test(before)) throw new HttpError(400, "that page link is broken. go back and try again.");
  return before;
}

function page(rows: readonly Row[]): { rows: readonly Row[]; nextBefore: unknown } {
  const shown = rows.slice(0, STATEMENTS_PAGE);
  return { rows: shown, nextBefore: rows.length > STATEMENTS_PAGE ? shown.at(-1)?.public_id ?? null : null };
}

async function listOwn(request: Request, env: Env, url: URL): Promise<Response> {
  const session = await requireSignedInRead(request, env);
  await rateLimit(request, env, "read");
  const me = Number(session.user.id);
  const before = readCursor(url);
  const { results = [] } = await forumDb(env).prepare(
    `SELECT ${MEMBER_COLUMNS} FROM moderation_statements s WHERE s.user_id = ?` +
      (before ? " AND s.id < (SELECT id FROM moderation_statements WHERE public_id = ? AND user_id = ?)" : "") +
      " ORDER BY s.id DESC LIMIT ?",
  ).bind(me, ...(before ? [before, me] : []), STATEMENTS_PAGE + 1).all<Row>();
  const { rows, nextBefore } = page(results);
  return json({ statements: rows.map((row) => shapeStatement(row)), nextBefore }, 200, NO_STORE);
}

async function listForStaff(request: Request, env: Env, url: URL): Promise<Response> {
  await requireStaff(request, env, false);
  await rateLimit(request, env, "read");
  const where: string[] = [];
  const binds: unknown[] = [];
  const choice = (name: string, column: string, allowed: ReadonlySet<string>): void => {
    const value = url.searchParams.get(name);
    if (!value) return;
    if (!allowed.has(value)) throw new HttpError(400, `pick a valid ${name}.`);
    where.push(`s.${column} = ?`);
    binds.push(value);
  };
  const user = url.searchParams.get("user")?.trim();
  if (user) {
    where.push("s.user_id = (SELECT id FROM users WHERE username = ? COLLATE NOCASE LIMIT 1)");
    binds.push(user.slice(0, 64));
  }
  choice("kind", "target_kind", TARGET_KINDS);
  choice("restriction", "restriction", RESTRICTIONS);
  const before = readCursor(url);
  if (before) {
    where.push("s.id < (SELECT id FROM moderation_statements WHERE public_id = ?)");
    binds.push(before);
  }
  const { results = [] } = await forumDb(env).prepare(
    `SELECT ${MEMBER_COLUMNS}, s.source, s.user_id, u.username, d.username AS decider FROM moderation_statements s ` +
      "JOIN users u ON u.id = s.user_id LEFT JOIN users d ON d.id = s.decided_by" +
      (where.length ? " WHERE " + where.join(" AND ") : "") + " ORDER BY s.id DESC LIMIT ?",
  ).bind(...binds, STATEMENTS_PAGE + 1).all<Row>();
  const { rows, nextBefore } = page(results);
  return json({
    statements: rows.map((row) => ({
      ...shapeStatement(row),
      source: row.source,
      user: { id: Number(row.user_id), username: row.username },
      decidedBy: row.decider ?? null,
    })),
    nextBefore,
  }, 200, NO_STORE);
}

export async function handleStatementRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path !== STATEMENTS_PATH && path !== ADMIN_STATEMENTS_PATH) return null;
  if (method !== "GET") throw new HttpError(405, "that method isn't supported.");
  return path === STATEMENTS_PATH ? listOwn(request, env, url) : listForStaff(request, env, url);
}

// Daily: 6 months after the restriction ended or was reversed, 3 years at most.
export async function pruneStatements(env: Env, now: number = nowSeconds()): Promise<number> {
  const ended = now - KEEP_AFTER_END_SECONDS;
  const result = await forumDb(env).prepare(
    "DELETE FROM moderation_statements WHERE id IN (SELECT id FROM moderation_statements " +
      "WHERE reversed_at < ? OR ends_at < ? OR created_at < ? LIMIT ?) RETURNING id",
  ).bind(ended, ended, now - KEEP_AT_MOST_SECONDS, PRUNE_BATCH).all();
  return result.results?.length ?? 0;
}
