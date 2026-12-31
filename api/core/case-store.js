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

// Moderation cases. A case is what staff (or AutoMod) did about a member: one
// or more infractions, one outcome (removal, warning, ban, permanent_ban) and
// a log. Everything a case does happens in one batch, all of it or nothing,
// and overturning a case undoes just what that case did.
import { CASE_ID_SQL, activeBan, banStatements, liftBanStatements } from "./bans.js";
import { EFFECTS_NOW_SQL, contentPlan, undoContent } from "./case-content.js";
import { POINTS_WINDOW_SECONDS, banHours, isBan, pointsOf, validOutcome } from "./case-rules.js";
import { db, isoTime, nowSeconds, parsedRow, rows } from "./db.js";
import { HttpError } from "./errors.js";
import { ROLE_MEMBER_DB } from "./roles.js";
import { ACTIVE_BAN_SQL } from "./visibility.js";
import { notifyStatement } from "../notifications.js";

const PUBLIC_ID_BYTES = 5;
const MAX_REASON = 500;
const LIST_LIMIT = 100;
const NOTICES = Object.freeze({
  removal: "Some of your content was removed. Open your moderation notice for details.",
  warning: "You received a warning. Open your moderation notice for details.",
});
const OVERTURNED = "Your moderation case was overturned and no longer counts against you.";
const OVERTURNED_PARTLY = "Your moderation case was overturned. We can't bring back a deleted message, but it no longer counts against you.";
const ALREADY_BANNED = "this member is already banned.";
const ALREADY_OVERTURNED = "this case was already overturned.";
const CHANGED_MEANWHILE = "this case changed while you were editing it. reload and try again.";

const conflict = (message) => new HttpError(409, message);
const numberOrNull = (value) => (value === null || value === undefined ? null : Number(value));
const jsonOrNull = (value) => (value ? parsedRow(value) : null);

// The table refuses a second case with the same id, and with it the batch.
const newPublicId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(PUBLIC_ID_BYTES)), (byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();

/** A line in a case's log. */
export const caseEvent = (database, publicId, event, now) => logEvent(database, publicId, event, now, "?");

/** The same, for a batch that must not run twice: refused, with the whole batch, unless the statement right before it changed a row. */
const decidingEvent = (database, publicId, event, now) => logEvent(database, publicId, event, now, "CASE WHEN changes() > 0 THEN ? END");

const logEvent = (database, publicId, { actorId, actorKind = "staff", action, reason = null, before = null, after = null }, now, actionSql) =>
  database.prepare(
    "INSERT INTO mod_case_events (case_id, actor_id, actor_kind, action, reason, before_json, after_json, created_at) " +
      `VALUES (${CASE_ID_SQL}, ?, ?, ${actionSql}, ?, ?, ?, ?)`,
  ).bind(publicId, actorId, actorKind, action, reason?.slice(0, MAX_REASON) || null, before && JSON.stringify(before), after && JSON.stringify(after), now);

// Runs a batch with a decidingEvent in it: someone else being first is a 409.
async function runOnce(database, statements, message) {
  try {
    await database.batch(statements);
  } catch (error) {
    if (String(error?.message).includes("mod_case_events.action")) throw conflict(message);
    throw error;
  }
}

// ---- reading ------------------------------------------------------------------------

/** The points that count for a member: active cases of the last 90 days. */
export async function activePoints(database, userId, now) {
  const row = await database.prepare(
    "SELECT SUM(i.points) AS points FROM mod_infractions i JOIN mod_cases c ON c.id = i.case_id WHERE c.user_id = ? AND c.status = 'active' AND c.created_at > ?",
  ).bind(userId, now - POINTS_WINDOW_SECONDS).first();
  return Number(row?.points) || 0;
}

export async function caseRow(database, publicId) {
  const row = await database.prepare("SELECT * FROM mod_cases WHERE public_id = ?").bind(publicId).first();
  if (!row) throw new HttpError(404, "couldn't find that case.");
  return row;
}

const infractionShape = (row) => ({
  reason: row.reason, severity: row.severity, points: Number(row.points), contentKind: row.content_kind, contentId: numberOrNull(row.content_id),
  details: row.details, snapshot: row.content_snapshot,
});

const effectShape = (row) => ({
  kind: row.kind, targetId: Number(row.target_id), field: row.target_field || null, reverted: row.reverted_at !== null, skipped: row.revert_skipped_reason || null,
});

/** A row of the log, with the actor's name as `username`. */
export const eventShape = (row) => ({
  action: row.action,
  actor: row.actor_kind === "automod" ? "AutoMod" : row.username || null,
  actorKind: row.actor_kind,
  reason: row.reason,
  before: jsonOrNull(row.before_json),
  after: jsonOrNull(row.after_json),
  createdAt: isoTime(row.created_at),
});

const caseShape = (row, { infractions, effects, events }, staff) => ({
  id: row.public_id,
  user: { id: Number(row.user_id), username: row.username },
  source: row.source,
  outcome: row.outcome,
  status: row.status,
  removedContent: Number(row.removed_content) === 1,
  expiresAt: isoTime(row.expires_at),
  moderatorNote: row.moderator_note,
  points: Number(row.points),
  acknowledgedAt: isoTime(row.acknowledged_at),
  createdAt: isoTime(row.created_at),
  overturnedAt: isoTime(row.overturned_at),
  infractions: infractions.map(infractionShape),
  effects: effects.map(effectShape),
  appeal: row.appeal_status ? { status: row.appeal_status, createdAt: isoTime(row.appeal_created_at), decidedAt: isoTime(row.appeal_decided_at) } : null,
  ...(staff
    ? { staffNote: row.staff_note, createdBy: numberOrNull(row.created_by), suggestedHours: numberOrNull(row.suggested_hours), overturnReason: row.overturn_reason, events: events.map(eventShape) }
    : { noticeSeen: row.notice_seen_at !== null }),
});

// Always four queries, however many cases there are.
async function loadCases(database, where, bind, staff) {
  const cases = await rows(database.prepare(
    "SELECT c.*, u.username, a.status AS appeal_status, a.created_at AS appeal_created_at, a.decided_at AS appeal_decided_at FROM mod_cases c " +
      "JOIN users u ON u.id = c.user_id LEFT JOIN appeals a ON a.id = (SELECT MAX(id) FROM appeals WHERE case_id = c.id) " +
      `WHERE ${where} ORDER BY c.created_at DESC, c.id LIMIT ${LIST_LIMIT}`,
  ).bind(bind));
  const ids = JSON.stringify(cases.map((row) => Number(row.id)));
  const partsOf = async (sql) => {
    const byCase = Object.groupBy(await rows(database.prepare(`${sql} WHERE t.case_id IN (SELECT value FROM json_each(?)) ORDER BY t.id`).bind(ids)), (row) => row.case_id);
    return (row) => byCase[row.id] ?? [];
  };
  const [infractions, effects, events] = await Promise.all([
    partsOf("SELECT t.* FROM mod_infractions t"),
    partsOf("SELECT t.* FROM mod_case_effects t"),
    staff ? partsOf("SELECT t.*, u.username FROM mod_case_events t LEFT JOIN users u ON u.id = t.actor_id") : () => [],
  ]);
  return cases.map((row) => caseShape(row, { infractions: infractions(row), effects: effects(row), events: events(row) }, staff));
}

/** One case as staff see it. */
export async function staffCase(database, publicId) {
  const [found] = await loadCases(database, "c.public_id = ?", publicId, true);
  if (!found) throw new HttpError(404, "couldn't find that case.");
  return found;
}

/** A member's cases, newest first: with the staff notes and the log, or as the member sees them. */
export const casesOf = (database, userId, { staff }) => loadCases(database, "c.user_id = ?", userId, staff);

// ---- writing ------------------------------------------------------------------------

const LATEST_BAN_SQL = `(SELECT id FROM bans WHERE case_id = ${CASE_ID_SQL} ORDER BY id DESC LIMIT 1)`;

// What the member reads on the ban screen.
const banReason = (source, infractions, moderatorNote) =>
  ((source === "automod" ? "AutoMod: " : "") + (moderatorNote || infractions.map(({ details, reason }) => details || reason).join("; "))).slice(0, MAX_REASON);

const caseBanStatements = (database, ban, now) => [
  ...banStatements(database, ban, now),
  database.prepare(`UPDATE mod_cases SET ban_id = ${LATEST_BAN_SQL} WHERE public_id = ?`).bind(ban.publicId, ban.publicId),
  ...[{ kind: "ban", table: "bans" }, ...(ban.networks ? [{ kind: "ip_ban", table: "banned_ips" }] : [])].map(({ kind, table }) => database.prepare(
    "INSERT INTO mod_case_effects (case_id, kind, target_table, target_id, applied_at) " +
      `SELECT id, ?, ?, ban_id, ? FROM mod_cases WHERE public_id = ? AND ban_id IS NOT NULL`,
  ).bind(kind, table, now, ban.publicId)),
];

async function requireTarget(database, userId, actor) {
  const target = await database.prepare("SELECT role FROM users WHERE id = ?").bind(userId).first();
  if (!target) throw new HttpError(404, "couldn't find that member.");
  if (target.role !== ROLE_MEMBER_DB) throw new HttpError(403, "admins and the owner can't be the target of a case. demote them first.");
  if (actor.kind === "staff" && actor.id === userId) throw new HttpError(403, "you can't open a case on yourself, silly.");
}

/**
 * Opens a case and does what it says. `actor` is { kind: "staff", id } or
 * { kind: "automod", id: null }. Returns the public id and the posts it hid.
 */
export async function openCase(env, {
  userId, actor, outcome, infractions, hours = null, status = "active", suggestedHours = null, moderatorNote = null, staffNote = null,
  networks = false, removeContent = false,
}) {
  const database = db(env);
  const now = nowSeconds();
  await requireTarget(database, userId, actor);
  if (outcome === "removal" && !infractions.some(({ contentKind }) => contentKind && contentKind !== "dm")) {
    throw new HttpError(400, "a removal needs at least one piece of content to remove.");
  }
  const banning = isBan(outcome);
  if (banning && await activeBan(database, userId)) throw conflict(ALREADY_BANNED);
  const publicId = newPublicId();
  const about = { database, userId, publicId, remove: outcome === "removal" || removeContent, now };
  const plans = [];
  // One after the other, so the first one that is wrong is the one we name.
  for (const infraction of infractions) plans.push(await contentPlan(about, infraction));
  const removed = plans.some((plan) => plan.removed);
  if (outcome === "removal" && !removed) throw conflict("that content was already removed.");
  const expiresAt = outcome === "ban" ? now + hours * 3600 : null;
  const points = pointsOf(infractions);
  await runOnce(database, [
    database.prepare(
      "INSERT INTO mod_cases (public_id, user_id, created_by, source, outcome, removed_content, expires_at, suggested_hours, moderator_note, staff_note, " +
        `points, status, created_at) SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? ${banning ? `WHERE NOT ${ACTIVE_BAN_SQL("?")}` : ""}`,
    ).bind(publicId, userId, actor.id, actor.kind, outcome, removed ? 1 : 0, expiresAt, suggestedHours, moderatorNote, staffNote, points, status, now, ...(banning ? [userId] : [])),
    decidingEvent(database, publicId, { actorId: actor.id, actorKind: actor.kind, action: "open", after: { outcome, status, hours, points, suggestedHours } }, now),
    ...infractions.flatMap(({ reason, severity, points: worth, contentId, details }, index) => [
      database.prepare(
        "INSERT INTO mod_infractions (case_id, reason, severity, points, content_kind, content_id, details, content_snapshot) " +
          `VALUES (${CASE_ID_SQL}, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(publicId, reason, severity, worth, plans[index].contentKind, contentId, details, plans[index].snapshot),
      ...plans[index].statements,
    ]),
    ...(banning ? caseBanStatements(database, {
      userId, staffId: actor.id, expiresAt, networks, publicId, reason: banReason(actor.kind, infractions, moderatorNote),
    }, now) : []),
    ...(Object.hasOwn(NOTICES, outcome) ? [notifyStatement(database, userId, NOTICES[outcome])] : []),
  ], ALREADY_BANNED);
  return { publicId, hiddenPosts: plans.map((plan) => plan.postId).filter(Boolean) };
}

/**
 * Overturns a case: undoes what it did, tells the member and settles their
 * appeal. Returns the posts that came back and what couldn't. With `appealId`
 * it happens only while that appeal still waits. What gets undone was read
 * before, so it is refused when the case changed since.
 */
export async function overturnCase(env, publicId, { staffId, reason, appealId = null }) {
  const database = db(env);
  const now = nowSeconds();
  const found = await caseRow(database, publicId);
  if (found.status === "overturned") throw conflict(ALREADY_OVERTURNED);
  const effects = await rows(database.prepare(EFFECTS_NOW_SQL).bind(found.id));
  const undone = effects.map((row) => {
    if (row.kind !== "ban" && row.kind !== "ip_ban") return { row, ...undoContent(database, row, staffId, now) };
    const lifted = { banId: Number(row.target_id), staffId, reason: `Case overturned: ${reason}`.slice(0, MAX_REASON) };
    return { row, skipped: null, postId: null, statements: row.kind === "ban" ? liftBanStatements(database, lifted, now) : [] };
  });
  const skipped = undone.filter((item) => item.skipped).map((item) => ({ kind: item.row.kind, targetId: Number(item.row.target_id), reason: item.skipped }));
  await runOnce(database, [
    database.prepare("UPDATE mod_cases SET status = 'overturned', overturned_at = ?, overturned_by = ?, overturn_reason = ? WHERE id = ? AND status = ? AND outcome = ? AND ban_id IS ? " +
      "AND (? IS NULL OR EXISTS (SELECT 1 FROM appeals WHERE id = ? AND status = 'pending'))")
      .bind(now, staffId, reason.slice(0, MAX_REASON), found.id, found.status, found.outcome, found.ban_id, appealId, appealId),
    decidingEvent(database, publicId, {
      actorId: staffId, action: appealId === null ? "overturn" : "appeal_approve", reason,
      before: { status: found.status, outcome: found.outcome }, after: { status: "overturned", skipped },
    }, now),
    ...undone.flatMap((item) => [
      ...item.statements,
      database.prepare("UPDATE mod_case_effects SET reverted_at = ?, revert_skipped_reason = ? WHERE id = ?").bind(now, item.skipped, item.row.id),
    ]),
    notifyStatement(database, Number(found.user_id), skipped.some((item) => item.reason === "not_restorable") ? OVERTURNED_PARTLY : OVERTURNED),
    database.prepare("UPDATE appeals SET status = 'approved', decided_at = ?, decided_by = ? WHERE case_id = ? AND status = 'pending'").bind(now, staffId, found.id),
  ], CHANGED_MEANWHILE);
  return { skipped, restoredPosts: undone.map((item) => item.postId).filter(Boolean) };
}

// When the ban of a changed case ends, counted from the day the case was opened.
function newBanEnd(found, { hours, confirm }, now) {
  const length = hours ?? (confirm && found.suggested_hours ? found.suggested_hours : null);
  if (length === null) {
    if (found.outcome !== "ban") throw new HttpError(400, "pick a ban length.");
    return Number(found.expires_at);
  }
  const end = Number(found.created_at) + banHours(length) * 3600;
  if (end <= now) throw new HttpError(400, "that ban would already be over. pick a longer one.");
  return end;
}

// The statements, and whether they put a new ban in force.
async function changeBan(database, found, { outcome, expiresAt, staffId }, now) {
  if (!isBan(outcome)) {
    if (!isBan(found.outcome) || found.ban_id === null) return { statements: [] };
    return { statements: [
      ...liftBanStatements(database, { banId: found.ban_id, staffId, reason: "Case amended" }, now),
      database.prepare("UPDATE mod_case_effects SET reverted_at = ? WHERE case_id = ? AND kind IN ('ban', 'ip_ban') AND reverted_at IS NULL").bind(now, found.id),
    ] };
  }
  const current = await activeBan(database, found.user_id);
  if (current && current.id === found.ban_id) return { statements: [database.prepare("UPDATE bans SET expires_at = ? WHERE id = ?").bind(expiresAt, current.id)] };
  if (current) throw conflict(ALREADY_BANNED);
  const infractions = await rows(database.prepare("SELECT reason, details FROM mod_infractions WHERE case_id = ? ORDER BY id").bind(found.id));
  return { newBan: true, statements: caseBanStatements(database, {
    userId: Number(found.user_id), staffId, expiresAt, publicId: found.public_id, reason: banReason(found.source, infractions, found.moderator_note),
  }, now) };
}

/** Changes an active case's outcome or ban length; with `confirm`, puts a case that waits for review in force. */
export async function amendCase(env, publicId, { staffId, outcome: wanted, hours = null, reason, confirm }) {
  const database = db(env);
  const now = nowSeconds();
  const found = await caseRow(database, publicId);
  if (found.status === "overturned") throw conflict("an overturned case can't be changed.");
  if (confirm && found.status !== "pending_review") throw conflict("this case isn't waiting for review.");
  if (!confirm && found.status !== "active") throw conflict("confirm this case before changing it.");
  const outcome = validOutcome(wanted ?? found.outcome);
  if (outcome === "removal" && Number(found.removed_content) !== 1) throw new HttpError(400, "a removal needs removed content. pick another outcome.");
  const expiresAt = outcome === "ban" ? newBanEnd(found, { hours, confirm }, now) : null;
  const banChange = await changeBan(database, found, { outcome, expiresAt, staffId }, now);
  const newWarning = outcome === "warning" && found.outcome !== "warning";
  await runOnce(database, [
    database.prepare(
      "UPDATE mod_cases SET outcome = ?, expires_at = ?, status = 'active', acknowledged_at = CASE WHEN ? THEN NULL ELSE acknowledged_at END " +
        `WHERE id = ? AND status = ? AND outcome = ? AND ban_id IS ? ${banChange.newBan ? `AND NOT ${ACTIVE_BAN_SQL("mod_cases.user_id")}` : ""}`,
    ).bind(outcome, expiresAt, newWarning ? 1 : 0, found.id, found.status, found.outcome, found.ban_id),
    decidingEvent(database, publicId, {
      actorId: staffId, action: confirm ? "confirm" : "amend", reason,
      before: { outcome: found.outcome, status: found.status, expiresAt: numberOrNull(found.expires_at) }, after: { outcome, status: "active", expiresAt },
    }, now),
    ...banChange.statements,
    ...(newWarning ? [notifyStatement(database, Number(found.user_id), NOTICES.warning)] : []),
  ], CHANGED_MEANWHILE);
}
