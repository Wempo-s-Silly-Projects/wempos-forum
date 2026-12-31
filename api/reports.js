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

// Reporting a post, and the desk's queue of open reports.
//
//   POST   /api/posts/:id/reports             { reason, illegal? }
//   GET    /api/admin/reports                 the 100 oldest, illegal-content ones first
//   POST   /api/admin/reports/:id/claim       "I'm on it"
//   DELETE /api/admin/reports/:id/claim       any admin can let go of a claim
//   POST   /api/admin/reports/:id/resolve     { action: "dismiss" | "hide_post" }
//
// Reports of profiles have a queue of their own (profile-reports.js). The
// reviewable_claiming setting can switch claiming off, or make it a must.
import { assertNotBanned, requireStaff } from "./core/auth.js";
import { db, isoTime, nowSeconds, rows, wroteRow } from "./core/db.js";
import { hidePosts } from "./core/holds.js";
import { HttpError, fail, json, readJson, requiredText } from "./core/http.js";
import { requireViewablePost } from "./core/post-access.js";
import { routesFrom } from "./core/routes.js";
import { getSetting } from "./core/settings.js";
import { ACTIVE_BAN_SQL } from "./core/visibility.js";
import { startMemberWrite, startStaffWrite } from "./core/writers.js";
import { applyWordFilter } from "./filter.js";
import { filterWords } from "./filterstore.js";
import { hideIfOftenReported, letReportedPostGo } from "./flag-auto-hide.js";
import {
  ILLEGAL_DETAILS_JOIN, illegalDetails, illegalDetailsIn, saveIllegalDetails, tellAboutDecision,
} from "./dsa-reports.js";
import { descriptionsIn, descriptionsSql, pictureWordsSql } from "./core/described.js";
import { withWords } from "./picture-words.js";
import { updateSearchIndex } from "./search-index.js";
import { callAboutReport } from "./webhook-calls.js";

const MAX_REASON = 500;
const QUEUE_LIMIT = 100;
const CLAIMING = "reviewable_claiming";

async function report(request, env, ctx, idText) {
  const user = await startMemberWrite(request, env, "", "report");
  const post = await requireViewablePost(env, idText, user);
  if (Number(post.author_id) === user.id) fail(400, "report_own_post");
  const body = await readJson(request);
  const reason = applyWordFilter(requiredText(body.reason, "report reason", MAX_REASON), filterWords(env));
  const illegal = await illegalDetails(env, body, request);
  const postId = Number(post.id);
  const now = nowSeconds();
  const database = db(env);
  const [saved] = await database.batch([
    // A second open report by the same member is the one the table refuses.
    database.prepare(
      `INSERT OR IGNORE INTO reports (post_id, reporter_id, reason, status, created_at) SELECT ?, ?, ?, 'open', ? WHERE NOT ${ACTIVE_BAN_SQL("?")}`,
    ).bind(postId, user.id, reason, now, user.id),
    ...(illegal ? saveIllegalDetails(database, { ...illegal, postId, reporterId: user.id }, now) : []),
  ]);
  if (!wroteRow(saved)) {
    await assertNotBanned(env, user.id);
    fail(409, "report_duplicate");
  }
  callAboutReport(env, request, ctx, saved.meta.last_row_id);
  try {
    if (await hideIfOftenReported(env, request, postId, now)) updateSearchIndex(env, request, ctx, [postId]);
  } catch (error) {
    console.error("hiding a reported post failed; the report stands:", postId, error instanceof Error ? error.name : "unknown");
  }
  return json({ ok: true }, 201);
}

const claimOf = (row) => (row.claim_staff_id === null ? null : {
  staffId: Number(row.claim_staff_id), username: row.claim_username ?? null, claimedAt: isoTime(row.claimed_at),
});

async function queue(request, env) {
  await requireStaff(request, env, false);
  const claiming = await getSetting(env, CLAIMING, request);
  const open = await withWords((there) => rows(db(env).prepare(
    `SELECT r.id, r.reason, r.created_at, reporter.username AS reporter, p.id AS post_id, p.body, ${descriptionsSql("p.id")} AS pictures, ${pictureWordsSql("p.id", there)} AS picture_words, p.visibility, p.author_id, author.username AS author, ` +
      "c.staff_id AS claim_staff_id, c.claimed_at, claimer.username AS claim_username, d.value AS illegal " +
      "FROM reports r JOIN users reporter ON reporter.id = r.reporter_id JOIN posts p ON p.id = r.post_id JOIN users author ON author.id = p.author_id " +
      `LEFT JOIN report_claims c ON c.report_id = r.id LEFT JOIN users claimer ON claimer.id = c.staff_id ${ILLEGAL_DETAILS_JOIN} ` +
      `WHERE r.status = 'open' ORDER BY d.value IS NULL, r.created_at LIMIT ${QUEUE_LIMIT}`,
  )));
  return json({
    reports: open.map((row) => ({
      id: Number(row.id),
      reason: row.reason,
      createdAt: isoTime(row.created_at),
      reporter: { username: row.reporter },
      post: {
        id: Number(row.post_id), body: row.body, pictureDescriptions: descriptionsIn(row.pictures), pictureWords: descriptionsIn(row.picture_words), hidden: row.visibility !== "public",
        author: { id: Number(row.author_id), username: row.author },
      },
      illegal: illegalDetailsIn(row.illegal),
      claiming,
      claim: claimOf(row),
    })),
  });
}

// ---- claims ---------------------------------------------------------------------

async function claim(request, env, ctx, idText) {
  const user = await startStaffWrite(request, env, "");
  if (await getSetting(env, CLAIMING, request) === "disabled") throw new HttpError(409, "report claiming is turned off.");
  const reportId = Number(idText);
  const claimed = await db(env).prepare(
    "INSERT INTO report_claims (report_id, staff_id, claimed_at) SELECT id, ?, ? FROM reports WHERE id = ? AND status = 'open' ON CONFLICT(report_id) DO NOTHING",
  ).bind(user.id, nowSeconds(), reportId).run();
  if (!wroteRow(claimed)) {
    const open = await db(env).prepare(
      "SELECT c.staff_id FROM reports r LEFT JOIN report_claims c ON c.report_id = r.id WHERE r.id = ? AND r.status = 'open'",
    ).bind(reportId).first();
    if (!open) throw new HttpError(404, "couldn't find that open report.");
    if (Number(open.staff_id) !== user.id) throw new HttpError(409, "another admin already claimed this report.");
  }
  return json({ ok: true, claimed: true });
}

// Works with claiming switched off too, so an old claim never gets stuck.
async function letGo(request, env, ctx, idText) {
  await startStaffWrite(request, env, "");
  const gone = await db(env).prepare("DELETE FROM report_claims WHERE report_id = ?").bind(Number(idText)).run();
  if (!wroteRow(gone)) throw new HttpError(409, "this report isn't claimed.");
  return json({ ok: true, claimed: false });
}

// ---- deciding -------------------------------------------------------------------

const STATUS = Object.freeze({ dismiss: "dismissed", hide_post: "actioned" });

async function resolve(request, env, ctx, idText) {
  const { user } = await requireStaff(request, env);
  await assertNotBanned(env, user.id);
  const reportId = Number(idText);
  const { action } = await readJson(request);
  if (!Object.hasOwn(STATUS, action)) throw new HttpError(400, "pick dismiss or hide post.");
  const database = db(env);
  const report = await database.prepare(
    "SELECT r.id, r.post_id, r.reporter_id, p.author_id, c.staff_id AS claimed_by, d.value AS illegal FROM reports r JOIN posts p ON p.id = r.post_id " +
      `LEFT JOIN report_claims c ON c.report_id = r.id ${ILLEGAL_DETAILS_JOIN} WHERE r.id = ? AND r.status = 'open'`,
  ).bind(reportId).first();
  if (!report) throw new HttpError(404, "couldn't find that open report.");
  if (await getSetting(env, CLAIMING, request) === "required" && Number(report.claimed_by) !== user.id) {
    throw new HttpError(409, "claim this report first, so nobody doubles up.");
  }
  const now = nowSeconds();
  const postId = Number(report.post_id);
  // Only while the report is still open: if two admins decide at once, the
  // second one changes nothing.
  const itsPost = { sql: "SELECT post_id FROM reports WHERE id = ? AND status = 'open'", binds: [reportId] };
  const hiding = action === "hide_post" ? hidePosts(database, itsPost, { kind: "staff", id: user.id }, now) : [];
  const results = await database.batch([
    ...hiding,
    database.prepare("UPDATE reports SET status = ?, resolved_at = ?, resolved_by = ? WHERE id = ? AND status = 'open'").bind(STATUS[action], now, user.id, reportId),
    database.prepare("DELETE FROM report_claims WHERE report_id = ?").bind(reportId),
    ...(action === "dismiss" ? letReportedPostGo(database, postId, user.id, now) : []),
  ]);
  if (!wroteRow(results[hiding.length])) throw new HttpError(409, "another admin already resolved this report.");
  updateSearchIndex(env, request, ctx, [postId]);
  await tellAboutDecision(database, report, action, user.id, now);
  return json({ ok: true });
}

export const handleReportRoutes = routesFrom([
  { path: /^\/api\/posts\/(\d+)\/reports$/, POST: report },
  { path: /^\/api\/admin\/reports$/, GET: queue },
  { path: /^\/api\/admin\/reports\/(\d+)\/resolve$/, POST: resolve },
  { path: /^\/api\/admin\/reports\/(\d{1,15})\/claim$/, POST: claim, DELETE: letGo, strict: true },
]);
