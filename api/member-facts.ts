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

// Member facts routes (2026-12-21, 0131; rules and COPPA notes in
// api/core/member-facts.ts).
// GET  /api/me/facts               what's still missing + the US state list
// POST /api/me/facts               the quick check: fills blanks only
// POST /api/admin/users/:id/age-hold  owner only: after a person checked, end
//                                   a lock by setting the confirmed group
// An answer below the minimum age locks posting and files ONE profile report
// so it lands in the staff queue. Nothing is deleted by code.
import { forumDb } from "./core/forum-db.ts";
import { requireAdmin, requireSignedInRead, requireUser } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { AGE_REQUIRED_MESSAGE } from "./core/age-check.ts";
import { errorCodeFor } from "./core/error-codes.ts";
import {
  AGE_HOLD_MESSAGE, AGE_HOLD_REPORT_REASON, COUNTRY_REQUIRED_MESSAGE, STATE_REQUIRED_MESSAGE, US_STATES,
  mergeFactsAnswer, readFactsStatus,
  readMemberFacts, storeMemberFacts, type AgeBracket,
} from "./core/member-facts.ts";

const NO_STORE = { "Cache-Control": "private, no-store" };
const CONFIRMABLE_GROUPS: readonly AgeBracket[] = ["13-15", "16-17", "18+"];
const AGE_HOLD_CLEAR_400 = "pick the age group you checked: 13-15, 16-17 or 18+.";

// The body fields each refusal is about, for API callers (the page has its own
// form). The message and code stay what they were.
const REFUSED_FIELDS: Readonly<Record<string, readonly string[]>> = {
  [COUNTRY_REQUIRED_MESSAGE]: ["country"],
  [STATE_REQUIRED_MESSAGE]: ["region"],
  [AGE_REQUIRED_MESSAGE]: ["age.birthYear", "age.birthMonth"],
};

function withRefusedFields(error: unknown): unknown {
  const fields = error instanceof HttpError && error.status === 400 ? REFUSED_FIELDS[error.message] : undefined;
  if (!(error instanceof HttpError) || !fields) return error;
  return new HttpError(400, error.message, error.headers, { error: error.message, code: errorCodeFor(error.message), fields });
}

function readFactsAnswer(...args: Parameters<typeof mergeFactsAnswer>): ReturnType<typeof mergeFactsAnswer> {
  try {
    return mergeFactsAnswer(...args);
  } catch (error: unknown) {
    throw withRefusedFields(error);
  }
}

async function handleOwnFactsRoute(request: Request, env: Env, method: string): Promise<Response | null> {
  if (method === "GET") {
    const session = await requireSignedInRead(request, env);
    const status = await readFactsStatus(forumDb(env), session.user.id);
    return json({ missing: status.missing, held: status.held, usStates: US_STATES }, 200, NO_STORE);
  }
  if (method !== "POST") return null;
  const session = await requireUser(request, env);
  await rateLimit(request, env, "write", String(session.user.id));
  const db = forumDb(env);
  const current = await readMemberFacts(db, session.user.id);
  if (current.ageBracket === "under") throw new HttpError(403, AGE_HOLD_MESSAGE);
  const next = readFactsAnswer(current, await readJson(request), request);
  await storeMemberFacts(env, session.user.id, next);
  if (next.ageBracket === "under") {
    await db.prepare(
      "INSERT INTO profile_reports (profile_user_id, reporter_id, reason, status, created_at) VALUES (?, ?, ?, 'open', ?)",
    ).bind(Number(session.user.id), Number(session.user.id), AGE_HOLD_REPORT_REASON, nowSeconds()).run();
  }
  const status = await readFactsStatus(db, session.user.id);
  return json({ missing: status.missing, held: status.held }, 200, NO_STORE);
}

async function handleAgeHoldClearRoute(request: Request, env: Env, path: string, method: string): Promise<Response | null> {
  const match = path.match(/^\/api\/admin\/users\/([0-9]+)\/age-hold$/);
  if (!match || method !== "POST") return null;
  await requireAdmin(request, env);
  const targetId = Number(match[1]);
  const body = await readJson(request);
  const group = String(body.ageGroup ?? "") as AgeBracket;
  if (!CONFIRMABLE_GROUPS.includes(group)) throw new HttpError(400, AGE_HOLD_CLEAR_400);
  const db = forumDb(env);
  const current = await readMemberFacts(db, targetId);
  if (current.ageBracket !== "under") throw new HttpError(404, "couldn't find that member.");
  await storeMemberFacts(env, targetId, { ...current, ageBracket: group });
  await db.prepare(
    "UPDATE profile_reports SET status = 'resolved', resolved_at = ? WHERE profile_user_id = ? AND reason = ? AND status = 'open'",
  ).bind(nowSeconds(), targetId, AGE_HOLD_REPORT_REASON).run();
  return json({ cleared: true });
}

export async function handleMemberFactsRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path === "/api/me/facts") return handleOwnFactsRoute(request, env, method);
  return handleAgeHoldClearRoute(request, env, path, method);
}
