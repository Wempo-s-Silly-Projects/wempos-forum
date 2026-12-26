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

// The quick check: what a member still has to tell us (country, U.S. state,
// age group), and the owner's way to end an age lock. The rules are in
// core/member-facts.js.
//
//   GET  /api/me/facts                    what is missing, and the states to pick from
//   POST /api/me/facts                    { country?, region?, age? } fills blanks only
//   POST /api/admin/users/:id/age-hold    { ageGroup } owner only, after checking the member
//
// An answer below the minimum age locks posting and puts one line in the
// profile reports, for a person to look at. Nothing is deleted.
import { requireAdmin, requireSignedInRead, requireUser } from "./core/auth.js";
import { db, nowSeconds, wroteRow } from "./core/db.js";
import { HttpError, json, rateLimit, readJson } from "./core/http.js";
import {
  AGE_HOLD_MESSAGE, AGE_HOLD_REPORT_REASON, US_STATES, fillFactsStatement, mergeFactsAnswer, readFactsStatus, readMemberFacts,
} from "./core/member-facts.js";
import { routesFrom } from "./core/routes.js";

const CHECKED_GROUPS = ["13-15", "16-17", "18+"];

const ownFacts = async (env, userId, more = {}) => {
  const { missing, held } = await readFactsStatus(db(env), userId);
  return json({ missing, held, ...more }, 200, { "Cache-Control": "private, no-store" });
};

async function read(request, env) {
  const { user } = await requireSignedInRead(request, env);
  return ownFacts(env, user.id, { usStates: US_STATES });
}

// What a refused answer still needs, for programs; the page has its own form.
const FIELDS_BY_CODE = Object.freeze({
  country_required: ["country"], state_required: ["region"], age_required: ["age.birthYear", "age.birthMonth"],
});

function mergeAnswer(current, body, request) {
  try {
    return mergeFactsAnswer(current, body, request);
  } catch (error) {
    const fields = FIELDS_BY_CODE[error?.code];
    if (!fields) throw error;
    throw new HttpError(error.status, error.message, { payload: { error: error.message, code: error.code, fields } });
  }
}

async function answer(request, env) {
  const { user } = await requireUser(request, env);
  await rateLimit(request, env, "write", String(user.id));
  const current = await readMemberFacts(db(env), user.id);
  if (current.ageBracket === "under") throw new HttpError(403, AGE_HOLD_MESSAGE);
  const facts = mergeAnswer(current, await readJson(request), request);
  const statements = [fillFactsStatement(db(env), user.id, facts, current.ageBracket)];
  if (facts.ageBracket === "under") {
    // Only when the answer above was the one that counted.
    statements.push(db(env).prepare(
      "INSERT INTO profile_reports (profile_user_id, reporter_id, reason, status, created_at) SELECT ?1, ?1, ?2, 'open', ?3 WHERE changes() > 0",
    ).bind(user.id, AGE_HOLD_REPORT_REASON, nowSeconds()));
  }
  await db(env).batch(statements);
  return ownFacts(env, user.id);
}

async function endHold(request, env, ctx, idText) {
  await requireAdmin(request, env);
  const { ageGroup } = await readJson(request);
  if (!CHECKED_GROUPS.includes(ageGroup)) throw new HttpError(400, "pick the age group you checked: 13-15, 16-17 or 18+.");
  const [ended] = await db(env).batch([
    db(env).prepare("UPDATE member_facts SET age_bracket = ?, updated_at = ? WHERE user_id = ? AND age_bracket = 'under'")
      .bind(ageGroup, nowSeconds(), Number(idText)),
    db(env).prepare(
      "UPDATE profile_reports SET status = 'resolved', resolved_at = ? WHERE profile_user_id = ? AND reason = ? AND status = 'open' AND changes() > 0",
    ).bind(nowSeconds(), Number(idText), AGE_HOLD_REPORT_REASON),
  ]);
  if (!wroteRow(ended)) throw new HttpError(404, "couldn't find that member.");
  return json({ cleared: true });
}

export const handleMemberFactsRoutes = routesFrom([
  { path: /^\/api\/me\/facts$/, GET: read, POST: answer },
  { path: /^\/api\/admin\/users\/([0-9]+)\/age-hold$/, POST: endHold },
]);
