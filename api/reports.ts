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

// v4.0 plan 3, Task 4: the "who reviews" module — every queue. Post reports
// (create / queue / resolve), profile reports (create + admin desk — moved
// here from profiles.mjs so both report families sit together, per the
// spec's seam), and the two review-desk post actions ruled into this module
// (thread pin/unpin and the hidden-posts desk page — see the plan's
// rulings). All bodies moved verbatim from their sources.
import { postStatements, reversePostStatements, type StatementInput } from "./core/statements.ts";
import { readStatementReason } from "./statements.ts";
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { clearPinRows } from "./core/pin-options.ts";
import { applyWordFilter } from "./filter.ts";
import { filterWords } from "./filterstore.ts";
import { assertNotBanned, requireStaff, requireUser } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson, requireMutationApplied, requiredText } from "./core/http.ts";
import { postById } from "./core/shapers.ts";
import { getSetting } from "./core/site-settings.ts";
import { canViewPost } from "./core/visibility.ts";
import { DSA_JOIN_SQL, finishIllegalReport, illegalDetailsFrom, illegalFromRow, recordIllegalReport } from "./dsa-reports.ts";
import { syncSearchPosts } from "./search-index.ts";
import { autoHideFlaggedPost, releaseFlagHoldStatements } from "./flag-auto-hide.ts";
import { wroteRow } from "./core/write-result.ts";

async function handleReportCreateRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  const reportMatch = path.match(/^\/api\/posts\/([0-9]+)\/reports$/);
  if (reportMatch && method === "POST") {
    const session = await requireUser(request, env);
    await assertNotBanned(env, session.user.id);
    await rateLimit(request, env, "report", String(session.user.id));
    const postId = Number(reportMatch[1]);
    if (!Number.isSafeInteger(postId) || postId < 1) throw new HttpError(404, "couldn't find that post.");
    const post = await postById(env, postId, session.user.id);
    if (!post || !(await canViewPost(env, post, session.user))) throw new HttpError(404, "couldn't find that post.");
    if (Number(post.author_id) === session.user.id) throw new HttpError(400, "you can't report your own post.");
    const body = await readJson(request);
    const reason = applyWordFilter(requiredText(body.reason, "report reason", 500), filterWords(env));
    // Illegal-content reports (F9, opt-in): checked before the write.
    const illegal = await illegalDetailsFrom(env, body, request);
    let reportId;
    try {
      const result = await db.prepare(
        "INSERT INTO reports (post_id, reporter_id, reason, status, created_at) " +
          "SELECT ?, ?, ?, 'open', ? WHERE NOT EXISTS (" +
          "SELECT 1 FROM bans WHERE user_id = ? AND revoked_at IS NULL " +
          "AND (expires_at IS NULL OR expires_at > ?))",
      ).bind(postId, session.user.id, reason, nowSeconds(), session.user.id, nowSeconds()).run();
      requireMutationApplied(result);
      reportId = Number(result.meta?.last_row_id);
    } catch (error) {
      const duplicate = await db.prepare(
        "SELECT id FROM reports WHERE post_id = ? AND reporter_id = ? AND status = 'open' LIMIT 1",
      ).bind(postId, session.user.id).first();
      if (duplicate) throw new HttpError(409, "you already have an open report on this post.");
      throw error;
    }
    if (illegal && reportId > 0) {
      await recordIllegalReport(env, { reportId, postId, reporterId: session.user.id }, illegal);
    }
    // Auto-hide after flags (F3): best-effort; the report already stands.
    try {
      if (await autoHideFlaggedPost(env, request, postId, nowSeconds())) void syncSearchPosts(env, request, [postId]);
    } catch (error) {
      console.error("Flag auto-hide failed; the report stands:", { postId, error });
    }
    return json({ ok: true }, 201);
  }
  return null;
}

async function handleReportQueueRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  if (path === "/api/admin/reports" && method === "GET") {
    await requireStaff(request, env, false);
    const claiming = await getSetting(env, "reviewable_claiming", request);
    const result = await db.prepare(
      "SELECT r.id, r.reason, r.created_at, reporter.username AS reporter_username, " +
        "p.id AS post_id, p.body AS post_body, p.visibility AS post_visibility, author.id AS author_id, author.username AS author_username, " +
        // Report claiming (v5.43, migration 0069): who holds the report, if anyone.
        "c.staff_id AS claim_staff_id, c.claimed_at AS claim_claimed_at, claimer.username AS claim_username, " +
        // Illegal-content reports (F9): their details row, and they sort first.
        "d.value AS dsa_value " +
        "FROM reports r JOIN users reporter ON reporter.id = r.reporter_id " +
        "JOIN posts p ON p.id = r.post_id JOIN users author ON author.id = p.author_id " +
        "LEFT JOIN report_claims c ON c.report_id = r.id LEFT JOIN users claimer ON claimer.id = c.staff_id " +
        DSA_JOIN_SQL + " " +
        "WHERE r.status = 'open' ORDER BY (d.value IS NOT NULL) DESC, r.created_at ASC LIMIT 100",
    ).all();
    return json({
      reports: (result.results || []).map((row) => ({
        id: Number(row.id),
        reason: row.reason,
        createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
        reporter: { username: row.reporter_username },
        post: {
          id: Number(row.post_id),
          // mod-only desk (v3.0.1): the queue is behind requireStaff,
          // and the nuke rule leaves mods as the only viewers of hidden
          // content — so the body shows here instead of a withheld marker.
          body: row.post_body,
          hidden: row.post_visibility !== "public",
          author: { id: Number(row.author_id), username: row.author_username },
        },
        // Illegal-content report details (F9), or null.
        illegal: illegalFromRow(row.dsa_value),
        // reviewable_claiming (F8): the desk hides or requires claiming.
        claiming,
        claim: row.claim_staff_id === null || row.claim_staff_id === undefined
          ? null
          : {
            staffId: Number(row.claim_staff_id),
            username: row.claim_username ?? null,
            claimedAt: new Date(Number(row.claim_claimed_at) * 1000).toISOString(),
          },
      })),
    });
  }
  return null;
}

type HideReason = Pick<StatementInput, "explanation" | "rule" | "law" | "facts">;

async function hidePostForOpenReport(db: ForumDb, reportId: number, postId: number, modId: number, now: number, reason: HideReason = {}) {
  const results = await db.batch([
    db.prepare(
      "UPDATE posts SET visibility = 'hidden' WHERE id = (" +
        "SELECT post_id FROM reports WHERE id = ? AND status = 'open')",
    ).bind(reportId),
    // Moderation v4: the hiding moderator's hold, in the same batch.
    db.prepare(
      "INSERT OR IGNORE INTO mod_holds (target_kind, target_id, target_field, holder_kind, holder_id, created_at) " +
        "SELECT CASE WHEN p.parent_id IS NULL THEN 'post' ELSE 'reply' END, p.id, NULL, 'staff', ?, ? " +
        "FROM posts p WHERE p.id = (SELECT post_id FROM reports WHERE id = ? AND status = 'open') AND p.visibility = 'hidden'",
    ).bind(modId, now, reportId),
    db.prepare(
      "UPDATE reports SET status = 'actioned', resolved_at = ?, resolved_by = ? " +
        "WHERE id = ? AND status = 'open'",
    ).bind(now, modId, reportId),
    // The author's statement of reasons; never says who reported it.
    ...postStatements(db, "report_hide", [postId], { ...reason, decidedBy: modId, now }, "chained"),
    // v5.43: a resolved report keeps no claim.
    db.prepare("DELETE FROM report_claims WHERE report_id = ?").bind(reportId),
  ]);
  if (!wroteRow(results[2])) {
    throw new HttpError(409, "another admin already resolved this report.");
  }
}

async function dismissOpenReport(db: ForumDb, reportId: number, postId: number, modId: number, now: number) {
  const [result] = await db.batch([
    db.prepare(
      "UPDATE reports SET status = 'dismissed', resolved_at = ?, resolved_by = ? " +
        "WHERE id = ? AND status = 'open'",
    ).bind(now, modId, reportId),
    // v5.43: a dismissed report keeps no claim.
    db.prepare("DELETE FROM report_claims WHERE report_id = ?").bind(reportId),
    // Auto-hide after flags (F3): the last dismissed report lifts the flag hold.
    ...releaseFlagHoldStatements(db, reportId, modId, now),
    reversePostStatements(db, postId, "restored", now),
  ]);
  if (!wroteRow(result)) {
    throw new HttpError(409, "another admin already resolved this report.");
  }
}

// An illegal-content report (F9) that names a law makes it a legal ground. The
// law text is the reporter's own words, so it's dropped when it could name
// them (their username or an email address); an admin can always type `law`.
function legalReason(report: Readonly<Record<string, unknown>>, given: HideReason): HideReason {
  const details = illegalFromRow(report.dsa_details);
  if (!details) return {};
  const reported = details.law.trim();
  const namesReporter = reported.includes("@") || reported.toLowerCase().includes(String(report.reporter_name).toLowerCase());
  const law = given.law || (namesReporter ? "" : reported);
  return {
    law: law || null,
    facts: "we got a report that this is illegal, an admin looked at it and hid it.",
    ...(law && !given.explanation ? { explanation: "an admin decided this is illegal content under the law named here." } : {}),
  };
}

async function handleReportResolveRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const match = path.match(/^\/api\/admin\/reports\/([0-9]+)\/resolve$/);
  if (!match || method !== "POST") return null;

  const session = await requireStaff(request, env);
  const reportId = Number(match[1]);
  if (!Number.isSafeInteger(reportId) || reportId < 1) {
    throw new HttpError(404, "couldn't find that report.");
  }
  const body = await readJson(request);
  if (body.action !== "dismiss" && body.action !== "hide_post") {
    throw new HttpError(400, "pick dismiss or hide post.");
  }
  const db = forumDb(env);
  const report = await db.prepare(
    "SELECT r.id, r.post_id, r.reporter_id, p.author_id, d.value AS dsa_details, reporter.username AS reporter_name " +
      "FROM reports r JOIN posts p ON p.id = r.post_id JOIN users reporter ON reporter.id = r.reporter_id " + DSA_JOIN_SQL + " " +
      "WHERE r.id = ? AND r.status = 'open' LIMIT 1",
  ).bind(reportId).first();
  if (!report) throw new HttpError(404, "couldn't find that open report.");
  // reviewable_claiming (F8): "required" means only the admin holding the
  // claim can resolve it.
  if ((await getSetting(env, "reviewable_claiming", request)) === "required") {
    const claim = await db.prepare("SELECT staff_id FROM report_claims WHERE report_id = ? LIMIT 1").bind(reportId).first();
    if (!claim || Number(claim.staff_id) !== Number(session.user.id)) {
      throw new HttpError(409, "claim this report first, so nobody doubles up.");
    }
  }

  const now = nowSeconds();
  if (body.action === "hide_post") {
    const reason = readStatementReason(body, env);
    await hidePostForOpenReport(db, reportId, Number(report.post_id), session.user.id, now, {
      ...reason, ...legalReason(report, reason),
    });
    void syncSearchPosts(env, request, [report.post_id]);
  } else {
    await dismissOpenReport(db, reportId, Number(report.post_id), session.user.id, now);
    // F3: a dismissal can restore an auto-hidden post.
    void syncSearchPosts(env, request, [report.post_id]);
  }
  // Illegal-content reports (F9): audit the decision; the reporter hears
  // the outcome and, when hidden, the author hears why.
  await finishIllegalReport(env, report, body.action, session.user.id, report.author_id);
  return json({ ok: true });
}

// Thread pinning (C5): POST /api/admin/threads/:id/pin|unpin — any staff
// member, the desk idiom (requireStaff mutating + changes-checked UPDATE
// with a SQL guard). Root-only like boards/subscriptions; the write-time WHERE
// clauses are also the idempotency-conflict detector, turning a double pin or
// an unpin of an unpinned thread into a 409 instead of a silent no-op.
const THREAD_PIN_ROUTE = /^\/api\/admin\/threads\/([0-9]+)\/(pin|unpin)$/;

async function handleThreadPinRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  const match = path.match(THREAD_PIN_ROUTE);
  if (!match || method !== "POST") return null;

  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  const threadId = Number(match[1]);
  if (!Number.isSafeInteger(threadId) || threadId < 1) {
    throw new HttpError(404, "that post doesn't seem to exist anymore.");
  }
  const thread = await db.prepare(
    "SELECT id, parent_id, pinned_at FROM posts WHERE id = ? LIMIT 1",
  ).bind(threadId).first();
  if (!thread) throw new HttpError(404, "that post doesn't seem to exist anymore.");
  // Root-only: a reply has no pin of its own.
  if (thread.parent_id !== null && thread.parent_id !== undefined) {
    throw new HttpError(400, "only a post can be pinned, not a reply.");
  }
  const now = nowSeconds();
  if (match[2] === "pin") {
    // The pinned_at guard turns an already-pinned thread (or a thread deleted
    // between the read and the write) into a 0-change update. Fix round 1: the
    // old `thread ? 409 : 404` was dead (the existence 404 already ran), so the
    // ambiguous 0-change re-reads the row: gone → 404, still there → 409.
    const result = await db.prepare(
      "UPDATE posts SET pinned_at = ? WHERE id = ? AND parent_id IS NULL AND pinned_at IS NULL",
    ).bind(now, threadId).run();
    if (!wroteRow(result)) {
      if (!(await db.prepare("SELECT id FROM posts WHERE id = ? LIMIT 1").bind(threadId).first())) {
        throw new HttpError(404, "that post doesn't seem to exist anymore.");
      }
      throw new HttpError(409, "this post is already pinned.");
    }
    return json({ ok: true, pinned: true });
  }
  const result = await db.prepare(
    "UPDATE posts SET pinned_at = NULL WHERE id = ? AND parent_id IS NULL AND pinned_at IS NOT NULL",
  ).bind(threadId).run();
  if (!wroteRow(result)) {
    // Same 0-change ambiguity as the pin above.
    if (!(await db.prepare("SELECT id FROM posts WHERE id = ? LIMIT 1").bind(threadId).first())) {
      throw new HttpError(404, "that post doesn't seem to exist anymore.");
    }
    throw new HttpError(409, "this post isn't pinned.");
  }
  // Pin options (A4): an unpin drops the end date, board scope and every
  // "unpin for me", so a later pin starts clean.
  await clearPinRows(db, threadId);
  return json({ ok: true, pinned: false });
}
// Hidden posts (v3.0.1, the nuke): the mod-only page. Lists every post
// normal surfaces never carry — a hidden row or ANY row by an actively
// banned author — bodies included, since mods ARE the only in-app door now.
async function handleHiddenPostsRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  if (path !== "/api/admin/hidden" || method !== "GET") return null;
  await requireStaff(request, env, false);
  const result = await db.prepare(
    "SELECT p.id, p.body, p.visibility, p.board, p.created_at, p.parent_id, p.staged_at, " +
      "author.id AS author_id, author.username AS author_username, " +
      "(SELECT b.reason FROM bans b WHERE b.user_id = p.author_id AND b.revoked_at IS NULL " +
      "AND (b.expires_at IS NULL OR b.expires_at > CAST(strftime('%s','now') AS INTEGER)) LIMIT 1) AS ban_reason, " +
      "(SELECT b.expires_at FROM bans b WHERE b.user_id = p.author_id AND b.revoked_at IS NULL " +
      "AND (b.expires_at IS NULL OR b.expires_at > CAST(strftime('%s','now') AS INTEGER)) LIMIT 1) AS ban_expires_at, " +
      // Root link: a reply links to its thread (level-2 replies walk to the
      // level-1 parent's parent); roots link to themselves.
      "(SELECT CASE WHEN parent.parent_id IS NOT NULL THEN parent.parent_id ELSE parent.id END " +
      "FROM posts parent WHERE parent.id = p.parent_id) AS thread_root_id, " +
      // v5.18: the latest AutoMod hide reason, so the desk labels its hides.
      "(SELECT a.reason FROM automod_actions a WHERE a.action = 'hide' AND a.target_type = 'post' " +
      "AND a.target_id = p.id ORDER BY a.id DESC LIMIT 1) AS automod_reason " +
      "FROM posts p JOIN users author ON author.id = p.author_id " +
      "WHERE p.visibility <> 'public' " +
      "OR EXISTS (SELECT 1 FROM bans b WHERE b.user_id = p.author_id AND b.revoked_at IS NULL " +
      "AND (b.expires_at IS NULL OR b.expires_at > CAST(strftime('%s','now') AS INTEGER))) " +
      "ORDER BY p.created_at DESC LIMIT 100",
  ).all();
  return json({
    hidden: (result.results || []).map((row) => ({
      id: Number(row.id),
      body: row.body,
      visibility: row.visibility,
      // Staged uploads publish on their own path; the desk offers Restore only
      // for moderator-hidden rows (wave 2026-11-21-9).
      staged: row.staged_at !== null && row.staged_at !== undefined,
      board: row.board || "general",
      createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
      threadId: row.parent_id !== null && row.parent_id !== undefined
        ? Number(row.thread_root_id ?? row.parent_id)
        : Number(row.id),
      author: { id: Number(row.author_id), username: row.author_username },
      banReason: row.ban_reason || null,
      autoModReason: row.visibility === "hidden" && row.automod_reason ? row.automod_reason : null,
      banExpiresAt: row.ban_expires_at === null || row.ban_expires_at === undefined
        ? null
        : new Date(Number(row.ban_expires_at) * 1000).toISOString(),
    })),
  });
}
// Report-a-profile (v2.5): members report another member's profile surface
// (bio/flair/banner/custom CSS) — the moderation desk handles the queue
// (open first, resolve mirrors the post-reports route).
async function handleProfileReportRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  const reportMatch = path.match(/^\/api\/users\/([0-9]+)\/reports$/);
  if (reportMatch && method === "POST") {
    const session = await requireUser(request, env);
    await assertNotBanned(env, session.user.id);
    await rateLimit(request, env, "write");
    await rateLimit(request, env, "report", String(session.user.id));
    const profileUserId = Number(reportMatch[1]);
    if (!Number.isSafeInteger(profileUserId) || profileUserId < 1 || profileUserId === Number(session.user.id)) {
      throw new HttpError(400, "you can't report that profile.");
    }
    const target = await db.prepare(
      "SELECT id FROM users WHERE id = ? LIMIT 1",
    ).bind(profileUserId).first();
    if (!target) throw new HttpError(404, "couldn't find that member.");
    const body = await readJson(request);
    const reason = applyWordFilter(requiredText(body.reason, "report", 500), filterWords(env));
    const results = await db.batch([
      db.prepare(
        "INSERT INTO profile_reports (profile_user_id, reporter_id, reason, status, created_at) " +
        "VALUES (?, ?, ?, 'open', ?)",
      ).bind(profileUserId, session.user.id, reason, nowSeconds()),
    ]);
    requireMutationApplied(results[0]);
    return json({ id: Number(results[0]?.meta.last_row_id) }, 201);
  }
  return null;
}

async function handleProfileReportAdminRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  if (path === "/api/admin/profile-reports" && method === "GET") {
    await requireStaff(request, env, false);
    const result = await db.prepare(
      "SELECT pr.id, pr.profile_user_id, pr.reason, pr.created_at, u.username AS profileUsername, r2.username AS reporter " +
      "FROM profile_reports pr " +
      "JOIN users u ON u.id = pr.profile_user_id " +
      "JOIN users r2 ON r2.id = pr.reporter_id " +
      "WHERE pr.status = 'open' ORDER BY pr.created_at ASC LIMIT 100",
    ).all();
    return json({
      profileReports: (result.results || []).map((row) => ({
        id: Number(row.id),
        profileUserId: Number(row.profile_user_id),
        profileUsername: row.profileUsername,
        reporter: row.reporter,
        reason: row.reason,
        createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
      })),
    });
  }
  const resolveMatch = path.match(/^\/api\/admin\/profile-reports\/([0-9]+)\/resolve$/);
  if (resolveMatch && method === "POST") {
    const session = await requireStaff(request, env);
    await assertNotBanned(env, session.user.id);
    const resolved = await db.batch([
      db.prepare(
        "UPDATE profile_reports SET status = 'resolved', resolved_at = ? " +
        "WHERE id = ? AND status = 'open'",
      ).bind(nowSeconds(), Number(resolveMatch[1])),
    ]);
    if (!wroteRow(resolved[0])) throw new HttpError(404, "couldn't find that.");
    return json({ resolved: true, id: Number(resolveMatch[1]) });
  }
  return null;
}

export {
  dismissOpenReport,
  handleHiddenPostsRoute,
  handleProfileReportAdminRoute,
  handleProfileReportRoute,
  handleReportCreateRoute,
  handleReportQueueRoute,
  handleReportResolveRoute,
  handleThreadPinRoute,
  hidePostForOpenReport,
};
