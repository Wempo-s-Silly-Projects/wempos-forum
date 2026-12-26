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

// The owner's side: which requests wait for a signed form, and saying yes or no.
//
//   GET  /api/admin/kid-requests               the newest 100
//   POST /api/admin/kid-requests/:id/approve   { code }  code: the one on the form
//   POST /api/admin/kid-requests/:id/refuse    { code }
//
// Approving again sends a fresh setup link, and the old one stops working.
import { requireAdmin } from "../core/auth.js";
import { db, isoTime, nowSeconds, rows } from "../core/db.js";
import { HttpError, json, readJson } from "../core/http.js";
import { kidAccountsActive } from "../core/kid-switch.js";
import { sendMail } from "../core/mailer.js";
import { siteName } from "../branding.js";
import { REQUEST_SECONDS, requireKidAccountsOn } from "./joining.js";
import { approvedLetter } from "./letters.js";
import { makeToken } from "./links.js";
import { openEmail, requestRow } from "./sealed-email.js";

const LIST_LIMIT = 100;
export const SETUP_SECONDS = REQUEST_SECONDS;

const parentEmail = (env, { code, parent_email: stored }) => openEmail(env, requestRow(code), stored);

export async function listRequests(request, env) {
  await requireAdmin(request, env, false);
  const found = await rows(db(env).prepare(
    "SELECT id, code, parent_email, region, status, public_posts_ok, dms_ok, created_at, ticked_at, approved_at FROM kid_requests " +
      `ORDER BY created_at DESC LIMIT ${LIST_LIMIT}`,
  ));
  const requests = await Promise.all(found.map(async (row) => ({
    id: Number(row.id), code: row.code, status: row.status, region: row.region,
    // To compare with whoever sent the signed form.
    parentEmail: await parentEmail(env, row),
    publicPostsOk: Number(row.public_posts_ok) === 1, dmsOk: Number(row.dms_ok) === 1,
    createdAt: isoTime(row.created_at), tickedAt: isoTime(row.ticked_at), approvedAt: isoTime(row.approved_at),
  })));
  return json({ requests, active: await kidAccountsActive(env, request) }, 200, { "Cache-Control": "private, no-store" });
}

// The owner types the code off the form, so a slip on the list can't say yes
// to somebody else.
async function requestOnForm(request, env, idText) {
  const { user } = await requireAdmin(request, env);
  const { code } = await readJson(request);
  const row = await db(env).prepare("SELECT id, code, parent_email, status, public_posts_ok, dms_ok FROM kid_requests WHERE id = ?")
    .bind(Number(idText)).first();
  if (!row) throw new HttpError(404, "couldn't find that request. it may have expired.");
  if (typeof code !== "string" || code.trim().toUpperCase() !== row.code) {
    throw new HttpError(400, "type the request code from the signed form to confirm.");
  }
  return { row, reviewerId: Number(user.id) };
}

export async function refuse(request, env, ctx, idText) {
  const { row } = await requestOnForm(request, env, idText);
  await db(env).batch([
    db(env).prepare("UPDATE parental_consents SET closed_at = ? WHERE request_code = ? AND user_id IS NULL AND closed_at IS NULL").bind(nowSeconds(), row.code),
    db(env).prepare("DELETE FROM kid_requests WHERE id = ?").bind(row.id),
  ]);
  return json({ refused: true });
}

const recordConsent = (env, row, reviewerId, now) => db(env).batch([
  db(env).prepare(
    "INSERT INTO parental_consents (request_code, method, public_posts_ok, dms_ok, reviewer_id, consented_at) VALUES (?, 'signed_form', ?, ?, ?, ?)",
  ).bind(row.code, Number(row.public_posts_ok), Number(row.dms_ok), reviewerId, now),
  db(env).prepare("UPDATE kid_requests SET status = 'approved', approved_at = ?, reviewer_id = ? WHERE id = ? AND status = 'parent_ticked'")
    .bind(now, reviewerId, row.id),
]);

export async function approve(request, env, ctx, idText) {
  const { row, reviewerId } = await requestOnForm(request, env, idText);
  await requireKidAccountsOn(request, env);
  if (row.status === "waiting") {
    throw new HttpError(409, "the parent hasn't ticked the consent page yet, so there's no matching form to approve.");
  }
  if (row.status === "parent_ticked") await recordConsent(env, row, reviewerId, nowSeconds());
  const to = await parentEmail(env, row);
  if (!to) throw new HttpError(500, "couldn't open the parent's address.");
  await db(env).prepare("DELETE FROM kid_tokens WHERE request_id = ? AND purpose = 'setup'").bind(row.id).run();
  const token = await makeToken(env, "setup", { requestId: Number(row.id) }, SETUP_SECONDS);
  const sent = await sendMail(env, {
    to,
    subject: `kid account approved (code ${row.code})`,
    text: approvedLetter({ site: await siteName(env), link: `${new URL(request.url).origin}/kids/setup#token=${token}` }),
  });
  if (!sent) throw new HttpError(502, "approved, but the setup email didn't send. approve again to resend it.");
  return json({ approved: true });
}
