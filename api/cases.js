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

// Moderation cases: the desk's side and the member's own.
//
//   POST  /api/admin/cases                      open one
//   GET   /api/admin/cases?status=              the newest 100 with that status
//   GET   /api/admin/cases/:id
//   POST  /api/admin/cases/:id/amend            { outcome?, hours?, reason }
//   POST  /api/admin/cases/:id/confirm          the same, for one that waits for review
//   POST  /api/admin/cases/:id/overturn         { reason }
//   PATCH /api/admin/cases/:id/notes            { moderatorNote?, staffNote? }
//   GET   /api/admin/case-events                the log of all cases, newest first
//   GET   /api/admin/users/:id/moderation       a member's whole history
//   GET   /api/admin/moderation/member?username=  the same, by name
//   GET   /api/me/cases
//   POST  /api/me/cases/:id/acknowledge         "i understand" on a warning
//   POST  /api/me/cases/:id/seen                the notice was opened
//   POST  /api/me/cases/:id/appeal              { body }, for a member who can sign in
//
// What a case does and how it is undone: core/case-store.js.
import { fileCaseAppeal } from "./appeals.js";
import { requireSignedInRead, requireStaff, requireUser } from "./core/auth.js";
import { LADDER, banHours, caseNote, pointsOf, suggestedOutcome, validInfractions, validOutcome } from "./core/case-rules.js";
import { activePoints, amendCase, caseEvent, caseRow, casesOf, eventShape, openCase, overturnCase, staffCase } from "./core/case-store.js";
import { db, isoTime, nowSeconds, rows } from "./core/db.js";
import { HttpError, fail, json, rateLimit, readJson, requiredText } from "./core/http.js";
import { publicRole } from "./core/roles.js";
import { routesFrom } from "./core/routes.js";
import { userByUsernameKey } from "./core/shapers.js";
import { startStaffWrite } from "./core/writers.js";
import { updateSearchIndex } from "./search-index.js";

const LIST_LIMIT = 100;
const EVENT_LIMIT = 200;
const MAX_REASON = 500;
const STATUSES = Object.freeze(["active", "pending_review", "overturned"]);

const orNull = (value, shape) => (value === null || value === undefined ? null : shape(value));

async function memberIdByName(env, username) {
  const name = typeof username === "string" ? username.trim() : "";
  const user = name ? await userByUsernameKey(env, name.toLowerCase()) : null;
  return user ? Number(user.id) : fail(404, "member_not_found");
}

// The desk names a member; other callers may send the id.
function targetId(env, { username, userId }) {
  if (typeof username === "string" && username.trim()) return memberIdByName(env, username);
  const id = Number(userId);
  return Number.isSafeInteger(id) && id > 0 ? id : fail(404, "member_not_found");
}

// ---- staff --------------------------------------------------------------------------

async function open(request, env, ctx) {
  const user = await startStaffWrite(request, env, "");
  const body = await readJson(request);
  const userId = await targetId(env, body);
  const outcome = validOutcome(body.outcome);
  const infractions = validInfractions(env, body.infractions);
  const hours = outcome === "ban" ? banHours(body.hours) : null;
  const moderatorNote = caseNote(env, body.moderatorNote, "moderator note");
  const staffNote = caseNote(env, body.staffNote, "staff note");
  const networks = body.ipBan === true;
  if (networks && user.role !== "owner") throw new HttpError(403, "only the owner can do that.");
  const suggestion = suggestedOutcome(await activePoints(db(env), userId, nowSeconds()) + pointsOf(infractions));
  const asSuggested = outcome === suggestion.outcome && hours === suggestion.hours;
  if (!asSuggested && outcome !== "removal" && !staffNote) {
    throw new HttpError(400, "you picked something other than the suggestion. add an admin note saying why.");
  }
  const { publicId, hiddenPosts } = await openCase(env, {
    userId, actor: { kind: "staff", id: user.id }, outcome, infractions, hours, moderatorNote, staffNote, networks, removeContent: body.removeContent === true,
  });
  updateSearchIndex(env, request, ctx, hiddenPosts);
  return json({ case: await staffCase(db(env), publicId), suggestion }, 201);
}

async function list(request, env) {
  await requireStaff(request, env, false);
  const status = new URL(request.url).searchParams.get("status") || "pending_review";
  if (!STATUSES.includes(status)) throw new HttpError(400, "choose a valid case status.");
  const cases = await rows(db(env).prepare(
    "SELECT c.*, u.username FROM mod_cases c JOIN users u ON u.id = c.user_id WHERE c.status = ? " +
      `ORDER BY c.created_at DESC, c.id LIMIT ${LIST_LIMIT}`,
  ).bind(status));
  return json({
    cases: cases.map((row) => ({
      id: row.public_id, outcome: row.outcome, status: row.status, source: row.source, points: Number(row.points),
      expiresAt: isoTime(row.expires_at), suggestedHours: orNull(row.suggested_hours, Number), createdAt: isoTime(row.created_at),
      user: { id: Number(row.user_id), username: row.username },
    })),
  });
}

async function read(request, env, ctx, publicId) {
  await requireStaff(request, env, false);
  return json({ case: await staffCase(db(env), publicId) });
}

const reasonIn = (body) => requiredText(body.reason, "reason", MAX_REASON);

const change = (confirm) => async (request, env, ctx, publicId) => {
  const user = await startStaffWrite(request, env, "");
  const body = await readJson(request);
  await amendCase(env, publicId, { staffId: user.id, outcome: body.outcome, hours: body.hours, reason: reasonIn(body), confirm });
  return json({ case: await staffCase(db(env), publicId) });
};

// A second pair of eyes: an admin doesn't undo a case they made, or one about themselves. The owner can.
async function assertSomebodyElses(env, publicId, staffId) {
  const own = await db(env).prepare("SELECT 1 FROM mod_cases WHERE public_id = ?1 AND (created_by = ?2 OR user_id = ?2)").bind(publicId, staffId).first();
  if (own) throw new HttpError(403, "you made this case or it's about you. ask another admin or the owner to undo it.");
}

async function overturn(request, env, ctx, publicId) {
  const user = await startStaffWrite(request, env, "");
  const reason = reasonIn(await readJson(request));
  if (user.role !== "owner") await assertSomebodyElses(env, publicId, user.id);
  const { skipped, restoredPosts } = await overturnCase(env, publicId, { staffId: user.id, reason });
  updateSearchIndex(env, request, ctx, restoredPosts);
  return json({ case: await staffCase(db(env), publicId), skipped });
}

async function editNotes(request, env, ctx, publicId) {
  const user = await startStaffWrite(request, env, "");
  const body = await readJson(request);
  const database = db(env);
  const { id, moderator_note: oldModeratorNote, staff_note: oldStaffNote } = await caseRow(database, publicId);
  const before = { moderatorNote: oldModeratorNote, staffNote: oldStaffNote };
  const after = {
    moderatorNote: body.moderatorNote === undefined ? before.moderatorNote : caseNote(env, body.moderatorNote, "moderator note"),
    staffNote: body.staffNote === undefined ? before.staffNote : caseNote(env, body.staffNote, "staff note"),
  };
  const kept = (note) => (body[note] === undefined ? 1 : 0);
  await database.batch([
    // Only what was sent, so two admins who each edit one note keep both.
    database.prepare("UPDATE mod_cases SET moderator_note = CASE WHEN ? THEN moderator_note ELSE ? END, staff_note = CASE WHEN ? THEN staff_note ELSE ? END WHERE id = ?")
      .bind(kept("moderatorNote"), after.moderatorNote, kept("staffNote"), after.staffNote, id),
    caseEvent(database, publicId, { actorId: user.id, action: "notes", before, after }, nowSeconds()),
  ]);
  return json({ case: await staffCase(database, publicId) });
}

async function log(request, env) {
  await requireStaff(request, env, false);
  const events = await rows(db(env).prepare(
    "SELECT e.*, c.public_id, u.username, t.username AS target FROM mod_case_events e LEFT JOIN mod_cases c ON c.id = e.case_id " +
      `LEFT JOIN users u ON u.id = e.actor_id LEFT JOIN users t ON t.id = c.user_id ORDER BY e.id DESC LIMIT ${EVENT_LIMIT}`,
  ));
  return json({ events: events.map((row) => ({ caseId: row.public_id, target: row.target || null, ...eventShape(row) })) });
}

async function history(env, userId) {
  const database = db(env);
  const user = await database.prepare("SELECT id, username, role FROM users WHERE id = ?").bind(userId).first();
  if (!user) fail(404, "member_not_found");
  const [points, cases, bans, automod] = await Promise.all([
    activePoints(database, userId, nowSeconds()),
    casesOf(database, userId, { staff: true }),
    // From before there were cases, and bans given by hand.
    rows(database.prepare(`SELECT * FROM bans WHERE user_id = ? AND case_id IS NULL ORDER BY id DESC LIMIT ${LIST_LIMIT}`).bind(userId)),
    rows(database.prepare(`SELECT * FROM automod_actions WHERE target_user_id = ? ORDER BY id DESC LIMIT ${LIST_LIMIT}`).bind(userId)),
  ]);
  return json({
    user: { id: Number(user.id), username: user.username, role: publicRole(user.role) },
    activePoints: points,
    ladder: LADDER,
    cases,
    archive: {
      bans: bans.map((row) => ({
        id: Number(row.id), reason: row.reason, createdAt: isoTime(row.created_at), expiresAt: isoTime(row.expires_at),
        revokedAt: isoTime(row.revoked_at), revocationReason: row.revocation_reason,
      })),
      automod: automod.map((row) => ({
        action: row.action, type: row.target_type, targetId: Number(row.target_id), reason: row.reason,
        banHours: orNull(row.ban_hours, Number), createdAt: isoTime(row.created_at),
      })),
    },
  });
}

async function historyById(request, env, ctx, idText) {
  await requireStaff(request, env, false);
  return history(env, Number(idText));
}

async function historyByName(request, env) {
  await requireStaff(request, env, false);
  return history(env, await memberIdByName(env, new URL(request.url).searchParams.get("username")));
}

// ---- the member's own ---------------------------------------------------------------

async function myCases(request, env) {
  const { user } = await requireSignedInRead(request, env);
  const cases = await casesOf(db(env), user.id, { staff: false });
  const active = cases.filter(({ status }) => status === "active");
  return json({
    cases,
    blockingWarning: active.find(({ outcome, acknowledgedAt }) => outcome === "warning" && !acknowledgedAt)?.id ?? null,
    notices: active.filter(({ outcome, noticeSeen }) => outcome === "removal" && !noticeSeen).map(({ id }) => id),
  });
}

// Someone else's case answers like one that doesn't exist. No ban check: these
// are how a member gets past a warning.
async function myCase(request, env, publicId) {
  const { user } = await requireUser(request, env);
  await rateLimit(request, env, "write", String(user.id));
  const found = await caseRow(db(env), publicId);
  if (Number(found.user_id) !== user.id) throw new HttpError(404, "couldn't find that case.");
  return found;
}

async function acknowledge(request, env, ctx, publicId) {
  const found = await myCase(request, env, publicId);
  if (found.outcome !== "warning" || found.status !== "active") throw new HttpError(409, "there's nothing to acknowledge on this case.");
  if (found.acknowledged_at === null) {
    const database = db(env);
    const now = nowSeconds();
    await database.batch([
      database.prepare("UPDATE mod_cases SET acknowledged_at = ?, notice_seen_at = ? WHERE id = ? AND acknowledged_at IS NULL").bind(now, now, found.id),
      caseEvent(database, publicId, { actorId: found.user_id, actorKind: "member", action: "acknowledge" }, now),
    ]);
  }
  return json({ ok: true });
}

async function seen(request, env, ctx, publicId) {
  const found = await myCase(request, env, publicId);
  await db(env).prepare("UPDATE mod_cases SET notice_seen_at = ? WHERE id = ? AND notice_seen_at IS NULL").bind(nowSeconds(), found.id).run();
  return json({ ok: true });
}

async function appeal(request, env, ctx, publicId) {
  const found = await myCase(request, env, publicId);
  if (found.status !== "active") throw new HttpError(409, "only an active case can be appealed.");
  await fileCaseAppeal(env, found, (await readJson(request)).body);
  return json({ appeal: { status: "pending" } }, 201);
}

const CASE = "([0-9A-F]{10})";

export const handleCaseRoutes = routesFrom([
  { path: /^\/api\/admin\/cases$/, POST: open, GET: list, strict: true },
  { path: new RegExp(`^/api/admin/cases/${CASE}$`), GET: read, strict: true },
  { path: new RegExp(`^/api/admin/cases/${CASE}/amend$`), POST: change(false), strict: true },
  { path: new RegExp(`^/api/admin/cases/${CASE}/confirm$`), POST: change(true), strict: true },
  { path: new RegExp(`^/api/admin/cases/${CASE}/overturn$`), POST: overturn, strict: true },
  { path: new RegExp(`^/api/admin/cases/${CASE}/notes$`), PATCH: editNotes, strict: true },
  { path: /^\/api\/admin\/case-events$/, GET: log },
  { path: /^\/api\/admin\/users\/(\d{1,15})\/moderation$/, GET: historyById },
  { path: /^\/api\/admin\/moderation\/member$/, GET: historyByName },
  { path: /^\/api\/me\/cases$/, GET: myCases },
  { path: new RegExp(`^/api/me/cases/${CASE}/acknowledge$`), POST: acknowledge, strict: true },
  { path: new RegExp(`^/api/me/cases/${CASE}/seen$`), POST: seen, strict: true },
  { path: new RegExp(`^/api/me/cases/${CASE}/appeal$`), POST: appeal, strict: true },
]);
