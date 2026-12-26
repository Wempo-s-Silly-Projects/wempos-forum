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

// Moderation v4: cases. One case per moderation action, with a short public
// id, one or more infractions (each with its saved content), and one outcome:
// removal, warning, ban or permanent_ban. A ban outcome also writes a `bans`
// row carrying case_id, so every existing ban reader (and the visibility law)
// keeps working unchanged. Every case write records its effects and holds in
// the same db.batch that applies them; an overturn undoes only what this
// case owns (see the hold helpers below).
import { banRestriction, endCaseStatements, memberStatement, postStatements, reverseCaseStatements, reversePostStatements,
  type StatementInput, type StatementSource, type TargetKind } from "./core/statements.ts";
import { forumDb, type ForumDb, type ForumStatement } from "./core/forum-db.ts";
import { applyWordFilter } from "./filter.ts";
import { filterWords } from "./filterstore.ts";
import { notifyStatement } from "./notifications.ts";
import { syncSearchPosts } from "./search-index.ts";
import { assertNotBanned, requireSignedInRead, requireStaff, requireUser } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, rateLimit, readJson, requiredText } from "./core/http.ts";
import { publicRole } from "./core/roles.ts";
import { clearSolvedForReply } from "./solved.ts";
import { wroteRow } from "./core/write-result.ts";

// Moderation v4: severity points, the 90-day window and the *suggested*
// escalation ladder. Staff can always pick something else; nothing here
// ever applies an outcome on its own.

export const CASE_REASONS = Object.freeze([
  "spam", "advertising", "harassment", "hate", "nsfw",
  "personal_info", "ban_evasion", "impersonation", "other",
]);
export const SEVERITY_POINTS = Object.freeze({ light: 1, moderate: 3, severe: 6 });
export const POINTS_WINDOW_SECONDS = 90 * 86400;

// [minimum active points after this case, suggested outcome, ban hours]
export const LADDER = Object.freeze([
  [15, "permanent_ban", null],
  [10, "ban", 30 * 24],
  [7, "ban", 7 * 24],
  [5, "ban", 3 * 24],
  [3, "ban", 24],
  [1, "warning", null],
] as const);

type Row = Readonly<Record<string, unknown>>;
type Body = Readonly<Record<string, unknown>>;
// One validated infraction. contentKind is rewritten by contentPlan once the
// row shows whether a post id is really a post or a reply.
export type Infraction = {
  readonly reason: string;
  readonly severity: string;
  readonly points: number;
  readonly details: string | null;
  contentKind: string | null;
  readonly contentId: number | null;
  readonly field: string | null;
};
type ContentPlan = {
  readonly snapshot: string | null;
  readonly statements: ForumStatement[];
  readonly removed: boolean;
  readonly postId?: number;
};
type BanInput = {
  readonly targetId: unknown;
  readonly publicId: unknown;
  readonly actorId: unknown;
  readonly reason: string;
  readonly expiresAt: number | null;
  readonly ipBan: boolean;
  readonly now: number;
  readonly statement: ForumStatement;
};
type EventInput = {
  readonly publicId: unknown;
  readonly actorId: unknown;
  readonly actorKind: string;
  readonly action: string;
  readonly reason?: unknown;
  readonly before?: unknown;
  readonly after?: unknown;
  readonly now: number;
};
export type OpenCaseInput = {
  readonly targetId: unknown;
  readonly actor: { readonly kind: string; readonly id: unknown };
  readonly outcome: string;
  readonly infractions: readonly Infraction[];
  readonly hours?: number | null;
  readonly status?: string;
  readonly suggestedHours?: number | null;
  readonly moderatorNote?: string | null;
  readonly staffNote?: string | null;
  readonly ipBan?: boolean;
  readonly removeContent?: boolean;
};
type AmendInput = {
  readonly actorId: unknown;
  readonly outcome?: unknown;
  readonly hours?: unknown;
  readonly reason: unknown;
  readonly confirm?: boolean;
};

export function suggestOutcome(points: number): { outcome: string; hours: number | null } {
  for (const [min, outcome, hours] of LADDER) {
    if (points >= min) return { outcome, hours };
  }
  return { outcome: "warning", hours: null };
}

// Points that count: infractions in ACTIVE cases created in the last 90
// days. Overturned cases count zero; a pending_review case counts zero until
// staff confirm it (then it counts from its original created_at).
export async function activePoints(db: ForumDb, userId: unknown, now: number): Promise<number> {
  const row = await db.prepare(
    "SELECT ifnull(sum(i.points), 0) AS points FROM mod_infractions i JOIN mod_cases c ON c.id = i.case_id " +
      "WHERE c.user_id = ? AND c.status = 'active' AND c.created_at > ?",
  ).bind(userId, now - POINTS_WINDOW_SECONDS).first();
  return Number(row?.points) || 0;
}

// Moderation v4 holds: the ownership ledger for content restrictions. A
// hidden post or reply, or a cleared profile field, can be wanted by several
// owners at once (two cases, a staff hide, AutoMod, a legacy pre-v4 hide).
// Each owner keeps one live row; the restriction lifts only when the last
// live hold is released. Every path that hides content writes its hold in
// the same batch as the hide (INSERT OR IGNORE against idx_mod_holds_live,
// so a repeat by the same owner is a no-op).

export const HOLDER_KINDS = Object.freeze(["case", "staff", "automod", "wemposclaude", "legacy"]);

// A hold statement for a post or reply, decided by the row itself.
export function postHoldStatement(db: ForumDb, postId: unknown, holderKind: string, holderId: unknown, now: number) {
  return db.prepare(
    "INSERT OR IGNORE INTO mod_holds (target_kind, target_id, target_field, holder_kind, holder_id, created_at) " +
      "SELECT CASE WHEN parent_id IS NULL THEN 'post' ELSE 'reply' END, id, NULL, ?, ?, ? " +
      "FROM posts WHERE id = ? AND visibility = 'hidden' AND staged_at IS NULL",
  ).bind(holderKind, holderId, now, postId);
}

// Live holds on one post or reply, oldest first.
export async function liveHoldsForPost(db: ForumDb, postId: unknown) {
  const rows = (await db.prepare(
    "SELECT h.id, h.holder_kind, h.holder_id, h.created_at, u.username " +
      "FROM mod_holds h LEFT JOIN users u ON h.holder_kind = 'staff' AND u.id = h.holder_id " +
      "WHERE h.target_kind IN ('post', 'reply') AND h.target_id = ? AND h.released_at IS NULL ORDER BY h.id",
  ).bind(postId).all()).results || [];
  return rows.map((row) => ({
    id: Number(row.id),
    holderKind: row.holder_kind,
    holderId: row.holder_id === null || row.holder_id === undefined ? null : Number(row.holder_id),
    holderName: row.username || null,
    createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
  }));
}

export function releaseHoldStatement(db: ForumDb, holdId: unknown, actorId: unknown, reason: unknown, now: number) {
  return db.prepare(
    "UPDATE mod_holds SET released_at = ?, released_by = ?, release_reason = ? WHERE id = ? AND released_at IS NULL",
  ).bind(now, actorId, reason, holdId);
}

// Make a post public again only when no live hold remains on it.
export function restoreIfUnheldStatement(db: ForumDb, postId: unknown) {
  return db.prepare(
    "UPDATE posts SET visibility = 'public' WHERE id = ? AND visibility = 'hidden' AND staged_at IS NULL " +
      "AND NOT EXISTS (SELECT 1 FROM mod_holds h WHERE h.target_kind IN ('post', 'reply') " +
      "AND h.target_id = posts.id AND h.released_at IS NULL)",
  ).bind(postId);
}

export const CASE_OUTCOMES = Object.freeze(["removal", "warning", "ban", "permanent_ban"]);
export const AUTOMOD_CASE_MAX_HOURS = 24;
export const MAX_BAN_HOURS = 366 * 24;
export const MAX_INFRACTIONS = 10;
export const NOTE_MAX = 1000;
export const DETAILS_MAX = 500;
export const SNAPSHOT_MAX = 4750;
const SEVERITIES = Object.keys(SEVERITY_POINTS);
const CONTENT_KINDS = new Set(["post", "reply", "lobby", "dm", "group_dm", "wall", "profile"]);
const PROFILE_FIELDS = new Set(["bio", "status", "custom_css"]);
const PUBLIC_ID = /^[0-9A-F]{10}$/;
const CASE_ROUTE = /^\/api\/admin\/cases\/([0-9A-F]{10})(?:\/(amend|confirm|notes|overturn))?$/;
const MEMBER_CASE_ROUTE = /^\/api\/me\/cases\/([0-9A-F]{10})\/(acknowledge|seen|appeal)$/;
const USER_MOD_ROUTE = /^\/api\/admin\/users\/([0-9]{1,15})\/moderation$/;
const LIST_LIMIT = 100;
const EVENT_LIMIT = 200;

const iso = (seconds: unknown) => (seconds === null || seconds === undefined ? null : new Date(Number(seconds) * 1000).toISOString());
const num = (value: unknown) => (value === null || value === undefined ? null : Number(value));
const isStaffRole = (stored: unknown) => ["owner", "admin"].includes(publicRole(String(stored ?? "")));

export function newPublicId() {
  const bytes = crypto.getRandomValues(new Uint8Array(5));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("").toUpperCase();
}

const caseIdSql = "(SELECT id FROM mod_cases WHERE public_id = ?)";

function optionalNote(value: unknown, field: string, env: Env): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string") throw new HttpError(400, "enter a valid " + field + ".");
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > NOTE_MAX) throw new HttpError(400, `The ${field} must be ${NOTE_MAX} characters or fewer.`);
  return applyWordFilter(trimmed, filterWords(env));
}

function readHours(raw: unknown, max: number): number {
  const hours = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isInteger(hours) || hours < 1 || hours > max) {
    throw new HttpError(400, `Choose a ban length between 1 and ${max} hours.`);
  }
  return hours;
}

export function readInfractions(raw: unknown, env: Env): Infraction[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_INFRACTIONS) {
    throw new HttpError(400, `Add between 1 and ${MAX_INFRACTIONS} infractions.`);
  }
  return (raw as readonly unknown[]).map((rawItem): Infraction => {
    if (!rawItem || typeof rawItem !== "object") throw new HttpError(400, "each infraction needs a reason and a severity.");
    const item = rawItem as Body;
    if (!CASE_REASONS.includes(item.reason as string)) throw new HttpError(400, "pick a valid infraction reason.");
    if (!SEVERITIES.includes(item.severity as string)) throw new HttpError(400, "pick light, moderate or severe.");
    let details: string | null = null;
    if (item.details !== undefined && item.details !== null && String(item.details).trim() !== "") {
      if (typeof item.details !== "string") throw new HttpError(400, "those details don't look right.");
      details = applyWordFilter(item.details.trim().slice(0, DETAILS_MAX), filterWords(env));
    }
    if (item.reason === "other" && !details) throw new HttpError(400, "explain the infraction when the reason is Other.");
    let contentKind: string | null = null;
    let contentId: number | null = null;
    let field: string | null = null;
    if (item.contentKind !== undefined && item.contentKind !== null) {
      if (typeof item.contentKind !== "string" || !CONTENT_KINDS.has(item.contentKind)) throw new HttpError(400, "pick a valid content type.");
      if (typeof item.contentId !== "number" || !Number.isSafeInteger(item.contentId) || item.contentId < 1) throw new HttpError(400, "that content id doesn't look right.");
      contentKind = item.contentKind;
      contentId = item.contentId;
      if (contentKind === "profile") {
        const rawField = item.field === undefined ? "bio" : item.field;
        if (typeof rawField !== "string" || !PROFILE_FIELDS.has(rawField)) throw new HttpError(400, "choose bio, status or custom_css.");
        field = rawField;
      }
    }
    const severity = item.severity as keyof typeof SEVERITY_POINTS;
    return { reason: item.reason as string, severity, points: SEVERITY_POINTS[severity], details, contentKind, contentId, field };
  });
}

const snapshot = (text: unknown) => (typeof text === "string" ? text.slice(0, SNAPSHOT_MAX) : null);

// Read one infraction's content (it must belong to the target) and, when
// the case removes content, the statements that remove it plus its effect.
async function contentPlan(db: ForumDb, inf: Infraction, targetId: number, publicId: unknown, remove: boolean, now: number): Promise<ContentPlan> {
  if (!inf.contentKind) return { snapshot: null, statements: [], removed: false };
  const kind = inf.contentKind;
  if (kind === "post" || kind === "reply") {
    const row = await db.prepare(
      "SELECT id, author_id, parent_id, body, visibility, edited_at, created_at, staged_at FROM posts WHERE id = ? LIMIT 1",
    ).bind(inf.contentId).first();
    if (!row || Number(row.author_id) !== targetId) throw new HttpError(404, "that content isn't this member's.");
    inf.contentKind = row.parent_id === null || row.parent_id === undefined ? "post" : "reply";
    if (!remove || row.staged_at !== null && row.staged_at !== undefined) {
      return { snapshot: snapshot(row.body), statements: [], removed: false };
    }
    const version = String(row.edited_at ?? row.created_at);
    return {
      snapshot: snapshot(row.body),
      removed: true,
      postId: Number(row.id),
      statements: [
        db.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ? AND staged_at IS NULL").bind(row.id),
        db.prepare(
          "INSERT OR IGNORE INTO mod_holds (target_kind, target_id, target_field, holder_kind, holder_id, created_at) " +
            `VALUES (?, ?, NULL, 'case', ${caseIdSql}, ?)`,
        ).bind(inf.contentKind, row.id, publicId, now),
        db.prepare(
          "INSERT INTO mod_case_effects (case_id, hold_id, kind, target_table, target_id, target_field, before_value, target_version, applied_at) " +
            `VALUES (${caseIdSql}, (SELECT id FROM mod_holds WHERE target_kind = ? AND target_id = ? AND holder_kind = 'case' ` +
            `AND holder_id = ${caseIdSql} AND released_at IS NULL), ?, 'posts', ?, NULL, ?, ?, ?)`,
        ).bind(publicId, inf.contentKind, row.id, publicId, inf.contentKind === "post" ? "hide_post" : "hide_reply",
          row.id, row.visibility, version, now),
        db.prepare("UPDATE reports SET status = 'actioned', resolved_at = ? WHERE post_id = ? AND status = 'open'").bind(now, row.id),
        db.prepare("DELETE FROM report_claims WHERE report_id IN (SELECT id FROM reports WHERE post_id = ? AND status <> 'open')").bind(row.id),
      ],
    };
  }
  // Privacy rule (same as 1:1 DMs below): a private message is reachable
  // only through a participant's report. Group DMs have no report path yet,
  // so a case can't attach one (security audit 2026-12-17).
  if (kind === "group_dm") throw new HttpError(404, "only reported messages can be attached.");
  if (kind === "lobby" || kind === "wall") {
    const table = { lobby: "chat_messages", wall: "wall_posts" }[kind];
    const owner = kind === "wall" ? "author_id" : "user_id";
    const row = await db.prepare(`SELECT id, ${owner} AS owner, body FROM ${table} WHERE id = ? LIMIT 1`).bind(inf.contentId).first();
    if (!row || Number(row.owner) !== targetId) throw new HttpError(404, "that content isn't this member's.");
    if (!remove) return { snapshot: snapshot(row.body), statements: [], removed: false };
    return {
      snapshot: snapshot(row.body),
      removed: true,
      statements: [
        db.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(row.id),
        db.prepare(
          "INSERT INTO mod_case_effects (case_id, hold_id, kind, target_table, target_id, target_field, before_value, target_version, applied_at) " +
            `VALUES (${caseIdSql}, NULL, 'remove_message', ?, ?, NULL, ?, NULL, ?)`,
        ).bind(publicId, table, row.id, snapshot(row.body), now),
      ],
    };
  }
  if (kind === "dm") {
    // Privacy rule: a DM is reachable only when a participant reported it.
    const row = await db.prepare(
      "SELECT m.id, m.user_id, m.body FROM dm_messages m WHERE m.id = ? " +
        "AND EXISTS (SELECT 1 FROM dm_reports r WHERE r.thread_id = m.thread_id) LIMIT 1",
    ).bind(inf.contentId).first();
    if (!row || Number(row.user_id) !== targetId) throw new HttpError(404, "only reported messages can be attached.");
    return { snapshot: snapshot(row.body), statements: [], removed: false };
  }
  // profile field
  if (inf.contentId !== targetId) throw new HttpError(404, "that content isn't this member's.");
  const field = inf.field;
  const current = field === "status"
    ? (await db.prepare("SELECT text AS value FROM user_status WHERE user_id = ?").bind(targetId).first())?.value ?? ""
    : (await db.prepare(`SELECT ${field === "bio" ? "bio" : "approved_css"} AS value FROM users WHERE id = ?`).bind(targetId).first())?.value ?? "";
  if (!remove || !current) return { snapshot: snapshot(current), statements: [], removed: false };
  const clear = field === "status"
    ? db.prepare("DELETE FROM user_status WHERE user_id = ?").bind(targetId)
    : db.prepare(`UPDATE users SET ${field === "bio" ? "bio" : "approved_css"} = '' WHERE id = ?`).bind(targetId);
  return {
    snapshot: snapshot(current),
    removed: true,
    statements: [
      clear,
      db.prepare(
        "INSERT OR IGNORE INTO mod_holds (target_kind, target_id, target_field, holder_kind, holder_id, created_at) " +
          `VALUES ('profile_field', ?, ?, 'case', ${caseIdSql}, ?)`,
      ).bind(targetId, field, publicId, now),
      db.prepare(
        "INSERT INTO mod_case_effects (case_id, hold_id, kind, target_table, target_id, target_field, before_value, target_version, applied_at) " +
          `VALUES (${caseIdSql}, (SELECT id FROM mod_holds WHERE target_kind = 'profile_field' AND target_id = ? AND target_field = ? ` +
          `AND holder_kind = 'case' AND holder_id = ${caseIdSql} AND released_at IS NULL), 'clear_profile_field', ?, ?, ?, ?, '', ?)`,
      ).bind(publicId, targetId, field, publicId, field === "status" ? "user_status" : "users", targetId, field, current, now),
    ],
  };
}

function activeBanSql() {
  return "SELECT 1 FROM bans WHERE user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)";
}

// The statements that put a case's ban in force (a fresh bans row with
// case_id, the case's ban_id, its effect row, sessions dropped, opt-in IP rows).
function banStatements(db: ForumDb, { targetId, publicId, actorId, reason, expiresAt, ipBan, now, statement }: BanInput): ForumStatement[] {
  const banIdSql = `(SELECT id FROM bans WHERE case_id = ${caseIdSql} ORDER BY id DESC LIMIT 1)`;
  const statements = [
    db.prepare(
      "UPDATE bans SET revoked_at = ?, revoked_by = ?, revocation_reason = 'Expired automatically' " +
        "WHERE user_id = ? AND revoked_at IS NULL AND expires_at IS NOT NULL AND expires_at <= ?",
    ).bind(now, actorId, targetId, now),
    db.prepare(
      "INSERT INTO bans (user_id, reason, created_at, created_by, expires_at, case_id) " +
        `SELECT ?, ?, ?, ?, ?, ${caseIdSql} WHERE NOT EXISTS (${activeBanSql()})`,
    ).bind(targetId, reason, now, actorId, expiresAt, publicId, targetId, now),
    statement, // chained: only when the ban row really went in
    db.prepare(`UPDATE mod_cases SET ban_id = ${banIdSql} WHERE public_id = ?`).bind(publicId, publicId),
    db.prepare(
      "INSERT INTO mod_case_effects (case_id, hold_id, kind, target_table, target_id, applied_at) " +
        `SELECT ${caseIdSql}, NULL, 'ban', 'bans', ${banIdSql}, ? WHERE ${banIdSql} IS NOT NULL`,
    ).bind(publicId, publicId, now, publicId),
    db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(targetId),
  ];
  if (ipBan) {
    statements.push(
      db.prepare(`INSERT OR IGNORE INTO banned_ips (ip_hash, ban_id, created_at) SELECT ip_hash, ${banIdSql}, ? FROM known_ips WHERE user_id = ?`)
        .bind(publicId, now, targetId),
      db.prepare(
        "INSERT INTO mod_case_effects (case_id, hold_id, kind, target_table, target_id, applied_at) " +
          `SELECT ${caseIdSql}, NULL, 'ip_ban', 'banned_ips', ${banIdSql}, ?`,
      ).bind(publicId, publicId, now),
    );
  }
  return statements;
}

function banReason(
  source: unknown, infractions: readonly { readonly details?: unknown; readonly reason?: unknown }[],
  moderatorNote: unknown, publicId: unknown,
): string {
  const base = moderatorNote || infractions.map((inf) => inf.details || inf.reason).join("; ");
  const prefix = source === "automod" ? "AutoMod: " : "";
  // The case id rides on mod_cases.ban_id / bans.case_id, not in the text.
  void publicId;
  return (prefix + String(base)).slice(0, 500);
}

// Statements of reasons (api/core/statements.ts): which source a case is.
const CASE_SOURCES = Object.freeze({ removal: "case_removal", warning: "case_warning", ban: "case_ban", permanent_ban: "case_ban" } as const);
const AUTOMOD_SOURCES = Object.freeze({ removal: "automod_removal", warning: "automod_warning", ban: "automod_ban", permanent_ban: "automod_ban" } as const);
const CASE_TARGETS: Readonly<Record<string, TargetKind>> = Object.freeze({ lobby: "lobby", wall: "wall", dm: "dm", profile: "profile_field" });
const caseSource = (actorKind: string, outcome: string): StatementSource =>
  (actorKind === "automod" ? AUTOMOD_SOURCES : CASE_SOURCES)[outcome as keyof typeof CASE_SOURCES];

// The member-facing half of a case (never the staff note).
function caseStatementInput(
  infractions: readonly { readonly details?: unknown; readonly reason?: unknown }[],
  { moderatorNote, publicId, actorId, now }: { moderatorNote: unknown; publicId: unknown; actorId: unknown; now: number },
): StatementInput {
  const reasons = [...new Set(infractions.map((inf) => String(inf.reason).replace(/_/g, " ")))].join(", ");
  const details = infractions.map((inf) => inf.details).filter(Boolean).join("; ");
  return {
    now, caseId: String(publicId), decidedBy: actorId === null || actorId === undefined ? null : Number(actorId),
    explanation: String(moderatorNote || details || "") || null, rule: `the house rules (/rules): ${reasons}`,
  };
}

function eventStatement(db: ForumDb, { publicId, actorId, actorKind, action, reason = null, before = null, after = null, now }: EventInput) {
  return db.prepare(
    "INSERT INTO mod_case_events (case_id, actor_id, actor_kind, action, reason, before_json, after_json, created_at) " +
      `VALUES (${caseIdSql}, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(publicId, actorId, actorKind, action, reason ? String(reason).slice(0, 500) : null,
    before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, now);
}

const NOTICE_LABEL = {
  removal: "Some of your content was removed. Open your moderation notice for details.",
  warning: "You received a warning. Open your moderation notice for details.",
};

// Open a case. actor = { kind: 'staff' | 'automod', id }. Returns the case.
export async function openCase(env: Env, request: Request | null, input: OpenCaseInput): Promise<Record<string, unknown>> {
  const db = forumDb(env);
  const now = nowSeconds();
  const { targetId, actor, outcome, infractions } = input;
  if (!CASE_OUTCOMES.includes(outcome)) throw new HttpError(400, "pick removal, warning, ban or permanent ban.");
  const target = await db.prepare("SELECT id, role FROM users WHERE id = ? LIMIT 1").bind(targetId).first();
  if (!target) throw new HttpError(404, "couldn't find that member.");
  if (isStaffRole(target.role)) throw new HttpError(403, "admins and the owner can't be the target of a case. demote them first.");
  if (actor.kind === "staff" && Number(actor.id) === Number(targetId)) throw new HttpError(403, "you can't open a case on yourself, silly.");
  const status = input.status === "pending_review" ? "pending_review" : "active";
  const remove = outcome === "removal" || input.removeContent === true;
  if (outcome === "removal" && !infractions.some((inf) => inf.contentKind && inf.contentKind !== "dm")) {
    throw new HttpError(400, "a removal needs at least one piece of content to remove.");
  }
  const isBan = outcome === "ban" || outcome === "permanent_ban";
  if (isBan) {
    const active = await db.prepare(activeBanSql() + " LIMIT 1").bind(targetId, now).first();
    if (active) throw new HttpError(409, "this member is already banned.");
  }
  const expiresAt = outcome === "ban" ? now + Number(input.hours) * 3600 : null;
  const points = infractions.reduce((sum, inf) => sum + inf.points, 0);
  let publicId = newPublicId();
  for (let tries = 0; tries < 5; tries += 1) {
    const clash = await db.prepare("SELECT 1 FROM mod_cases WHERE public_id = ?").bind(publicId).first();
    if (!clash) break;
    publicId = newPublicId();
  }
  const plans: ContentPlan[] = [];
  for (const inf of infractions) plans.push(await contentPlan(db, inf, Number(targetId), publicId, remove, now));
  const removedAny = plans.some((plan) => plan.removed);
  if (outcome === "removal" && !removedAny) throw new HttpError(409, "that content was already removed.");
  const actorId = actor.kind === "staff" ? Number(actor.id) : null;
  const statements: ForumStatement[] = [
    db.prepare(
      "INSERT INTO mod_cases (public_id, user_id, created_by, source, outcome, removed_content, expires_at, suggested_hours, " +
        "moderator_note, staff_note, points, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ).bind(publicId, targetId, actorId, actor.kind, outcome, removedAny ? 1 : 0, expiresAt, input.suggestedHours ?? null,
      input.moderatorNote ?? null, input.staffNote ?? null, points, status, now),
  ];
  const why = caseStatementInput(infractions, { moderatorNote: input.moderatorNote, publicId, actorId, now });
  const account = { userId: Number(targetId), kind: "account", id: Number(targetId) } as const;
  infractions.forEach((inf, index) => {
    statements.push(db.prepare(
      "INSERT INTO mod_infractions (case_id, reason, severity, points, content_kind, content_id, details, content_snapshot) " +
        `VALUES (${caseIdSql}, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(publicId, inf.reason, inf.severity, inf.points, inf.contentKind, inf.contentId, inf.details, plans[index]?.snapshot ?? null));
    const plan = plans[index];
    if (!plan) return;
    statements.push(...plan.statements);
    if (!plan.removed) return;
    const removal = caseSource(actor.kind, "removal");
    statements.push(...(plan.postId
      ? postStatements(db, removal, [plan.postId], why, "always")
      : [memberStatement(db, removal, { userId: Number(targetId), kind: CASE_TARGETS[inf.contentKind ?? ""] ?? "account", id: String(inf.contentId) }, why)]));
  });
  if (isBan) {
    statements.push(...banStatements(db, {
      targetId, publicId, actorId, expiresAt, now, ipBan: input.ipBan === true,
      reason: banReason(actor.kind, infractions, input.moderatorNote, publicId),
      statement: memberStatement(db, caseSource(actor.kind, outcome), account,
        { ...why, endsAt: expiresAt, restriction: banRestriction(expiresAt) }, { chained: true }),
    }));
  } else if (outcome === "warning") {
    statements.push(memberStatement(db, caseSource(actor.kind, outcome), account, why));
  }
  statements.push(eventStatement(db, {
    publicId, actorId, actorKind: actor.kind, action: "open", now,
    after: { outcome, status, hours: input.hours ?? null, points, suggestedHours: input.suggestedHours ?? null },
  }));
  const noticeLabel = Object.hasOwn(NOTICE_LABEL, outcome) ? NOTICE_LABEL[outcome as keyof typeof NOTICE_LABEL] : undefined;
  if (noticeLabel) statements.push(notifyStatement(db, Number(targetId), noticeLabel));
  await db.batch(statements);
  if (isBan) {
    const row = await db.prepare("SELECT ban_id FROM mod_cases WHERE public_id = ?").bind(publicId).first();
    if (!row || row.ban_id === null) {
      // Lost a race with another ban: the case stands, but say so.
      throw new HttpError(409, "this member is already banned.");
    }
  }
  const hiddenPosts = plans.flatMap((plan) => (plan.postId ? [plan.postId] : []));
  if (hiddenPosts.length && request) void syncSearchPosts(env, request, hiddenPosts);
  return loadCase(db, publicId, { staff: true });
}

async function caseRow(db: ForumDb, publicId: unknown): Promise<Row> {
  if (!PUBLIC_ID.test(String(publicId))) throw new HttpError(404, "couldn't find that case.");
  const row = await db.prepare("SELECT * FROM mod_cases WHERE public_id = ? LIMIT 1").bind(publicId).first();
  if (!row) throw new HttpError(404, "couldn't find that case.");
  return row;
}

function shapeEffect(row: Row) {
  return {
    kind: row.kind,
    targetId: Number(row.target_id),
    field: row.target_field || null,
    reverted: row.reverted_at !== null && row.reverted_at !== undefined,
    skipped: row.revert_skipped_reason || null,
  };
}

export async function loadCase(db: ForumDb, publicId: unknown, { staff }: { readonly staff: boolean }): Promise<Record<string, unknown>> {
  const row = await caseRow(db, publicId);
  const [infractions, effects, appeal, events, user] = await Promise.all([
    db.prepare("SELECT * FROM mod_infractions WHERE case_id = ? ORDER BY id").bind(row.id).all(),
    db.prepare("SELECT * FROM mod_case_effects WHERE case_id = ? ORDER BY id").bind(row.id).all(),
    db.prepare("SELECT id, status, created_at, decided_at FROM appeals WHERE case_id = ? ORDER BY id DESC LIMIT 1").bind(row.id).first(),
    staff
      ? db.prepare(
        "SELECT e.action, e.actor_kind, e.reason, e.before_json, e.after_json, e.created_at, u.username " +
          "FROM mod_case_events e LEFT JOIN users u ON u.id = e.actor_id WHERE e.case_id = ? ORDER BY e.id",
      ).bind(row.id).all()
      : Promise.resolve({ results: [] }),
    db.prepare("SELECT id, username FROM users WHERE id = ?").bind(row.user_id).first(),
  ]);
  const shaped: Record<string, unknown> = {
    id: row.public_id,
    user: user ? { id: Number(user.id), username: user.username } : null,
    source: row.source,
    outcome: row.outcome,
    status: row.status,
    removedContent: Number(row.removed_content) === 1,
    expiresAt: iso(row.expires_at),
    moderatorNote: row.moderator_note,
    points: Number(row.points),
    acknowledgedAt: iso(row.acknowledged_at),
    createdAt: iso(row.created_at),
    overturnedAt: iso(row.overturned_at),
    infractions: (infractions.results || []).map((inf) => ({
      reason: inf.reason,
      severity: inf.severity,
      points: Number(inf.points),
      contentKind: inf.content_kind,
      contentId: num(inf.content_id),
      details: inf.details,
      snapshot: inf.content_snapshot,
    })),
    effects: (effects.results || []).map(shapeEffect),
    appeal: appeal ? { status: appeal.status, createdAt: iso(appeal.created_at), decidedAt: iso(appeal.decided_at) } : null,
  };
  if (staff) {
    shaped.staffNote = row.staff_note;
    shaped.suggestedHours = num(row.suggested_hours);
    shaped.overturnReason = row.overturn_reason;
    shaped.events = (events.results || []).map((ev) => ({
      action: ev.action,
      actor: ev.actor_kind === "automod" ? "AutoMod" : ev.username || null,
      actorKind: ev.actor_kind,
      reason: ev.reason,
      before: ev.before_json ? JSON.parse(String(ev.before_json)) : null,
      after: ev.after_json ? JSON.parse(String(ev.after_json)) : null,
      createdAt: iso(ev.created_at),
    }));
  } else {
    shaped.noticeSeen = row.notice_seen_at !== null && row.notice_seen_at !== undefined;
  }
  return shaped;
}

// Overturn = full undo of THIS case only. Used by staff overturn, an
// approved appeal, and the desk's Unban on a case-linked ban.
export async function overturnCase(
  env: Env, publicId: unknown,
  { actorId, reason, viaAppeal = null, request = null }: {
    actorId: unknown; reason: unknown; viaAppeal?: unknown; request?: Request | null;
  },
) {
  const db = forumDb(env);
  const now = nowSeconds();
  const row = await caseRow(db, publicId);
  if (row.status === "overturned") throw new HttpError(409, "this case was already overturned.");
  const effects = (await db.prepare("SELECT * FROM mod_case_effects WHERE case_id = ? AND reverted_at IS NULL ORDER BY id")
    .bind(row.id).all()).results || [];
  const statements: ForumStatement[] = [
    db.prepare(
      "UPDATE mod_cases SET status = 'overturned', overturned_at = ?, overturned_by = ?, overturn_reason = ? " +
        "WHERE id = ? AND status <> 'overturned'",
    ).bind(now, actorId, String(reason).slice(0, 500), row.id),
  ];
  const restoredPosts: number[] = [];
  const skipped: { kind: unknown; targetId: number; reason: string }[] = [];
  for (const effect of effects) {
    const effectId = Number(effect.id);
    const mark = (skip: string | null) => statements.push(db.prepare(
      "UPDATE mod_case_effects SET reverted_at = ?, revert_skipped_reason = ? WHERE id = ?",
    ).bind(now, skip, effectId));
    if (effect.kind === "ban") {
      statements.push(db.prepare(
        "UPDATE bans SET revoked_at = ?, revoked_by = ?, revocation_reason = ? WHERE id = ? AND revoked_at IS NULL",
      ).bind(now, actorId, ("Case overturned: " + String(reason)).slice(0, 500), effect.target_id));
      mark(null);
    } else if (effect.kind === "ip_ban") {
      // Only this ban's rows; an IP another live ban covers keeps its own row.
      statements.push(db.prepare("DELETE FROM banned_ips WHERE ban_id = ?").bind(effect.target_id));
      mark(null);
    } else if (effect.kind === "remove_message") {
      mark("not_restorable");
      skipped.push({ kind: effect.kind, targetId: Number(effect.target_id), reason: "not_restorable" });
    } else if (effect.kind === "hide_post" || effect.kind === "hide_reply") {
      if (effect.hold_id !== null) statements.push(releaseHoldStatement(db, Number(effect.hold_id), actorId, "case overturned", now));
      const post = await db.prepare("SELECT id, edited_at, created_at, visibility FROM posts WHERE id = ?").bind(effect.target_id).first();
      const others = await db.prepare(
        "SELECT count(*) AS n FROM mod_holds WHERE target_kind IN ('post', 'reply') AND target_id = ? AND released_at IS NULL AND id <> ?",
      ).bind(effect.target_id, effect.hold_id ?? 0).first();
      if (!post || String(post.edited_at ?? post.created_at) !== effect.target_version || post.visibility !== "hidden") {
        mark("changed_since");
        skipped.push({ kind: effect.kind, targetId: Number(effect.target_id), reason: "changed_since" });
      } else if (Number(others?.n) > 0) {
        mark("held_by_other");
        skipped.push({ kind: effect.kind, targetId: Number(effect.target_id), reason: "held_by_other" });
      } else {
        // Restore whenever no live hold is left, even if the post was already
        // hidden when this case acted: whoever hid it first has let go by now
        // (every hide writes a hold), so nobody wants it hidden any more.
        statements.push(clearSolvedForReply(db, Number(effect.target_id)), restoreIfUnheldStatement(db, Number(effect.target_id)));
        restoredPosts.push(Number(effect.target_id));
        mark(null);
      }
    } else if (effect.kind === "clear_profile_field") {
      if (effect.hold_id !== null) statements.push(releaseHoldStatement(db, Number(effect.hold_id), actorId, "case overturned", now));
      const field = effect.target_field;
      const others = await db.prepare(
        "SELECT count(*) AS n FROM mod_holds WHERE target_kind = 'profile_field' AND target_id = ? AND target_field = ? " +
          "AND released_at IS NULL AND id <> ?",
      ).bind(effect.target_id, field, effect.hold_id ?? 0).first();
      const current = field === "status"
        ? (await db.prepare("SELECT text AS value FROM user_status WHERE user_id = ?").bind(effect.target_id).first())?.value ?? ""
        : (await db.prepare(`SELECT ${field === "bio" ? "bio" : "approved_css"} AS value FROM users WHERE id = ?`)
          .bind(effect.target_id).first())?.value ?? "";
      if (current !== "") {
        mark("changed_since");
        skipped.push({ kind: effect.kind, targetId: Number(effect.target_id), reason: "changed_since" });
      } else if (Number(others?.n) > 0) {
        mark("held_by_other");
        skipped.push({ kind: effect.kind, targetId: Number(effect.target_id), reason: "held_by_other" });
      } else {
        if (field === "status") {
          statements.push(db.prepare(
            "INSERT OR REPLACE INTO user_status (user_id, text, emoji, expires_at, updated_at) VALUES (?, ?, '', NULL, ?)",
          ).bind(effect.target_id, effect.before_value ?? "", now));
        } else {
          statements.push(db.prepare(`UPDATE users SET ${field === "bio" ? "bio" : "approved_css"} = ? WHERE id = ?`)
            .bind(effect.before_value ?? "", effect.target_id));
        }
        mark(null);
      }
    }
  }
  statements.push(eventStatement(db, {
    publicId, actorId, actorKind: "staff", action: viaAppeal ? "appeal_approve" : "overturn", reason, now,
    before: { status: row.status, outcome: row.outcome },
    after: { status: "overturned", skipped },
  }));
  const label = skipped.some((item) => item.reason === "not_restorable")
    ? "Your moderation case was overturned. We can't bring back a deleted message, but it no longer counts against you."
    : "Your moderation case was overturned and no longer counts against you.";
  statements.push(notifyStatement(db, Number(row.user_id), label));
  statements.push(
    reverseCaseStatements(db, Number(row.user_id), String(publicId), viaAppeal ? "appeal" : "overturned", now),
    ...restoredPosts.map((id) => reversePostStatements(db, id, "restored", now)),
  );
  // An overturn is the appeal going the member's way, so the case's pending
  // appeal is settled in the same batch (never approved without the undo,
  // never left in the queue after it).
  statements.push(db.prepare(
    "UPDATE appeals SET status = 'approved', decided_at = ?, decided_by = ? WHERE case_id = ? AND status = 'pending'",
  ).bind(now, actorId, row.id));
  const results = await db.batch(statements);
  if (!wroteRow(results[0])) throw new HttpError(409, "this case was already overturned.");
  if (restoredPosts.length && request) void syncSearchPosts(env, request, restoredPosts);
  return { skipped };
}

// Amend any active (or pending) case: outcome and/or ban length, reason required.
export async function amendCase(env: Env, publicId: unknown, { actorId, outcome, hours, reason, confirm = false }: AmendInput) {
  const db = forumDb(env);
  const now = nowSeconds();
  const row = await caseRow(db, publicId);
  if (row.status === "overturned") throw new HttpError(409, "an overturned case can't be changed.");
  if (confirm && row.status !== "pending_review") throw new HttpError(409, "this case isn't waiting for review.");
  if (!confirm && row.status !== "active") throw new HttpError(409, "confirm this case before changing it.");
  const nextOutcome = outcome ?? row.outcome;
  if (!CASE_OUTCOMES.includes(nextOutcome as string)) throw new HttpError(400, "pick removal, warning, ban or permanent ban.");
  if (nextOutcome === "removal" && Number(row.removed_content) !== 1) {
    throw new HttpError(400, "a removal needs removed content. pick another outcome.");
  }
  let nextExpires: number | null = null;
  if (nextOutcome === "ban") {
    const lengthHours = hours ?? (confirm && row.suggested_hours ? Number(row.suggested_hours) : null);
    if (lengthHours === null) {
      if (row.outcome !== "ban") throw new HttpError(400, "pick a ban length.");
      nextExpires = Number(row.expires_at);
    } else {
      nextExpires = Number(row.created_at) + readHours(lengthHours, MAX_BAN_HOURS) * 3600;
      if (nextExpires <= now) throw new HttpError(400, "that ban would already be over. pick a longer one.");
    }
  }
  const wasBan = row.outcome === "ban" || row.outcome === "permanent_ban";
  const isBan = nextOutcome === "ban" || nextOutcome === "permanent_ban";
  // An amended or confirmed account outcome is a new decision, by a person:
  // the old statement is marked replaced and the new one says who decides now.
  const userId = Number(row.user_id);
  const changed = confirm || nextOutcome !== row.outcome || nextExpires !== num(row.expires_at);
  const infractions = nextOutcome === "removal" ? [] : (await db.prepare(
    "SELECT reason, details FROM mod_infractions WHERE case_id = ? ORDER BY id LIMIT ?",
  ).bind(row.id, MAX_INFRACTIONS).all()).results || [];
  const accountStatement = (chained: boolean) => memberStatement(
    db, caseSource("staff", String(nextOutcome)), { userId, kind: "account", id: userId }, {
      ...caseStatementInput(infractions, { moderatorNote: row.moderator_note, publicId, actorId, now }),
      endsAt: nextExpires, automatedDetection: row.source === "automod",
      ...(isBan ? { restriction: banRestriction(nextExpires) } : {}),
    }, { chained },
  );
  const statements: ForumStatement[] = [
    db.prepare(
      "UPDATE mod_cases SET outcome = ?, expires_at = ?, status = 'active', " +
        "acknowledged_at = CASE WHEN ? = 'warning' AND outcome <> 'warning' THEN NULL ELSE acknowledged_at END " +
        "WHERE id = ? AND status = ?",
    ).bind(nextOutcome, nextExpires, nextOutcome, row.id, row.status),
    ...(changed ? [reverseCaseStatements(db, userId, String(publicId), "replaced", now, "account")] : []),
  ];
  const currentBan = row.ban_id === null ? null : await db.prepare(
    "SELECT id FROM bans WHERE id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)",
  ).bind(row.ban_id, now).first();
  if (wasBan && !isBan && row.ban_id !== null) {
    statements.push(db.prepare(
      "UPDATE bans SET revoked_at = ?, revoked_by = ?, revocation_reason = 'Case amended' WHERE id = ? AND revoked_at IS NULL",
    ).bind(now, actorId, row.ban_id));
    statements.push(db.prepare("DELETE FROM banned_ips WHERE ban_id = ?").bind(row.ban_id));
    statements.push(db.prepare(
      "UPDATE mod_case_effects SET reverted_at = ? WHERE case_id = ? AND kind IN ('ban', 'ip_ban') AND reverted_at IS NULL",
    ).bind(now, row.id));
  } else if (isBan && currentBan) {
    statements.push(db.prepare("UPDATE bans SET expires_at = ? WHERE id = ?").bind(nextExpires, currentBan.id));
    if (changed) statements.push(accountStatement(false));
  } else if (isBan) {
    const other = await db.prepare(activeBanSql() + " LIMIT 1").bind(row.user_id, now).first();
    if (other) throw new HttpError(409, "this member is already banned.");
    statements.push(...banStatements(db, {
      targetId: Number(row.user_id), publicId, actorId, expiresAt: nextExpires, now, ipBan: false,
      reason: banReason(row.source, infractions, row.moderator_note, publicId),
      statement: accountStatement(true),
    }));
  }
  statements.push(eventStatement(db, {
    publicId, actorId, actorKind: "staff", action: confirm ? "confirm" : "amend", reason, now,
    before: { outcome: row.outcome, status: row.status, expiresAt: num(row.expires_at) },
    after: { outcome: nextOutcome, status: "active", expiresAt: nextExpires },
  }));
  if (nextOutcome === "warning" && changed) statements.push(accountStatement(false));
  if (nextOutcome === "warning" && row.outcome !== "warning") {
    statements.push(notifyStatement(db, Number(row.user_id), NOTICE_LABEL.warning));
  }
  const results = await db.batch(statements);
  if (!wroteRow(results[0])) throw new HttpError(409, "this case changed while you were editing it. reload and try again.");
  return loadCase(db, publicId, { staff: true });
}

// ---- staff routes ----------------------------------------------------------

// The desk names a member by username; API callers may pass userId.
async function readTarget(db: ForumDb, body: Body | null | undefined): Promise<number> {
  if (typeof body?.username === "string" && body.username.trim()) {
    const row = await db.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE LIMIT 1")
      .bind(body.username.trim()).first();
    if (!row) throw new HttpError(404, "couldn't find that member.");
    return Number(row.id);
  }
  const targetId = Number(body?.userId);
  if (!Number.isSafeInteger(targetId) || targetId < 1) throw new HttpError(404, "couldn't find that member.");
  return targetId;
}

async function handleOpenRoute(request: Request, env: Env) {
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", String(session.user.id));
  const body = await readJson(request);
  const targetId = await readTarget(forumDb(env), body);
  const outcome = body.outcome;
  if (typeof outcome !== "string" || !CASE_OUTCOMES.includes(outcome)) throw new HttpError(400, "pick removal, warning, ban or permanent ban.");
  const infractions = readInfractions(body.infractions, env);
  const hours = outcome === "ban" ? readHours(body.hours, MAX_BAN_HOURS) : null;
  const moderatorNote = optionalNote(body.moderatorNote, "moderator note", env);
  const staffNote = optionalNote(body.staffNote, "staff note", env);
  const ipBan = body.ipBan === true;
  if (ipBan && session.user.role !== "owner") throw new HttpError(403, "only the owner can do that.");
  // Off-ladder picks need one line of staff note.
  const now = nowSeconds();
  const points = (await activePoints(forumDb(env), targetId, now)) + infractions.reduce((sum, inf) => sum + inf.points, 0);
  const suggestion = suggestOutcome(points);
  const matches = outcome === suggestion.outcome && (outcome !== "ban" || hours === suggestion.hours);
  if (!matches && outcome !== "removal" && !staffNote) {
    throw new HttpError(400, "you picked something other than the suggestion. add an admin note saying why.");
  }
  const shaped = await openCase(env, request, {
    targetId, actor: { kind: "staff", id: session.user.id }, outcome, infractions, hours,
    moderatorNote, staffNote, ipBan, removeContent: body.removeContent === true,
  });
  return json({ case: shaped, suggestion }, 201);
}

async function handleListRoute(request: Request, env: Env, url: URL) {
  await requireStaff(request, env, false);
  const status = url.searchParams.get("status") || "pending_review";
  if (!["active", "pending_review", "overturned"].includes(status)) throw new HttpError(400, "choose a valid case status.");
  const rows = (await forumDb(env).prepare(
    "SELECT c.public_id, c.outcome, c.status, c.source, c.points, c.expires_at, c.suggested_hours, c.created_at, u.id AS uid, u.username " +
      "FROM mod_cases c JOIN users u ON u.id = c.user_id WHERE c.status = ? ORDER BY c.created_at DESC LIMIT " + LIST_LIMIT,
  ).bind(status).all()).results || [];
  return json({
    cases: rows.map((row) => ({
      id: row.public_id,
      outcome: row.outcome,
      status: row.status,
      source: row.source,
      points: Number(row.points),
      expiresAt: iso(row.expires_at),
      suggestedHours: num(row.suggested_hours),
      createdAt: iso(row.created_at),
      user: { id: Number(row.uid), username: row.username },
    })),
  });
}

function readReason(body: Body | null | undefined, label = "reason") {
  return requiredText(body?.reason, label, 500);
}

async function handleCaseRoute(request: Request, env: Env, path: string, method: string) {
  const match = path.match(CASE_ROUTE);
  if (!match) return null;
  const publicId = match[1] ?? "";
  const action = match[2];
  const db = forumDb(env);
  if (!action && method === "GET") {
    await requireStaff(request, env, false);
    return json({ case: await loadCase(db, publicId, { staff: true }) });
  }
  if (!action) throw new HttpError(405, "that method isn't supported.");
  const expected = action === "notes" ? "PATCH" : "POST";
  if (method !== expected) throw new HttpError(405, "that method isn't supported.");
  const session = await requireStaff(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write", String(session.user.id));
  const body = await readJson(request);
  const actorId = session.user.id;
  if (action === "notes") {
    const row = await caseRow(db, publicId);
    const moderatorNote = body.moderatorNote === undefined ? row.moderator_note : optionalNote(body.moderatorNote, "moderator note", env);
    const staffNote = body.staffNote === undefined ? row.staff_note : optionalNote(body.staffNote, "staff note", env);
    const now = nowSeconds();
    await db.batch([
      db.prepare("UPDATE mod_cases SET moderator_note = ?, staff_note = ? WHERE id = ?").bind(moderatorNote, staffNote, row.id),
      eventStatement(db, {
        publicId, actorId, actorKind: "staff", action: "notes", now,
        before: { moderatorNote: row.moderator_note, staffNote: row.staff_note },
        after: { moderatorNote, staffNote },
      }),
    ]);
    return json({ case: await loadCase(db, publicId, { staff: true }) });
  }
  if (action === "overturn") {
    const result = await overturnCase(env, publicId, { actorId, reason: readReason(body), request });
    return json({ case: await loadCase(db, publicId, { staff: true }), skipped: result.skipped });
  }
  const outcome = body.outcome === undefined ? undefined : body.outcome;
  const hours = body.hours === undefined || body.hours === null ? undefined : body.hours;
  const shaped = await amendCase(env, publicId, {
    actorId, outcome, hours, reason: readReason(body), confirm: action === "confirm",
  });
  return json({ case: shaped });
}

async function handleUserModerationRoute(request: Request, env: Env, path: string, method: string) {
  const match = path.match(USER_MOD_ROUTE);
  const byName = path === "/api/admin/moderation/member";
  if ((!match && !byName) || method !== "GET") return null;
  await requireStaff(request, env, false);
  const db = forumDb(env);
  const userId = match ? Number(match[1]) : await readTarget(db, { username: new URL(request.url).searchParams.get("username") || "" });
  const user = await db.prepare("SELECT id, username, role FROM users WHERE id = ?").bind(userId).first();
  if (!user) throw new HttpError(404, "couldn't find that member.");
  const now = nowSeconds();
  const [points, cases, archiveBans, archiveAutomod] = await Promise.all([
    activePoints(db, userId, now),
    db.prepare("SELECT public_id FROM mod_cases WHERE user_id = ? ORDER BY created_at DESC LIMIT 100").bind(userId).all(),
    db.prepare(
      "SELECT id, reason, created_at, expires_at, revoked_at, revocation_reason FROM bans WHERE user_id = ? AND case_id IS NULL " +
        "ORDER BY id DESC LIMIT 100",
    ).bind(userId).all(),
    db.prepare(
      "SELECT action, target_type, target_id, reason, ban_hours, created_at FROM automod_actions WHERE target_user_id = ? " +
        "ORDER BY id DESC LIMIT 100",
    ).bind(userId).all(),
  ]);
  const timeline: Record<string, unknown>[] = [];
  for (const row of cases.results || []) timeline.push(await loadCase(db, row.public_id, { staff: true }));
  return json({
    user: { id: Number(user.id), username: user.username, role: publicRole(String(user.role ?? "")) },
    activePoints: points,
    ladder: LADDER.map(([min, outcome, hours]) => ({ min, outcome, hours })),
    cases: timeline,
    archive: {
      bans: (archiveBans.results || []).map((row) => ({
        id: Number(row.id), reason: row.reason, createdAt: iso(row.created_at), expiresAt: iso(row.expires_at),
        revokedAt: iso(row.revoked_at), revocationReason: row.revocation_reason,
      })),
      automod: (archiveAutomod.results || []).map((row) => ({
        action: row.action, type: row.target_type, targetId: Number(row.target_id), reason: row.reason,
        banHours: num(row.ban_hours), createdAt: iso(row.created_at),
      })),
    },
  });
}

async function handleEventsRoute(request: Request, env: Env) {
  await requireStaff(request, env, false);
  const rows = (await forumDb(env).prepare(
    "SELECT e.action, e.actor_kind, e.reason, e.before_json, e.after_json, e.created_at, c.public_id, u.username AS actor, t.username AS target " +
      "FROM mod_case_events e LEFT JOIN mod_cases c ON c.id = e.case_id LEFT JOIN users u ON u.id = e.actor_id " +
      "LEFT JOIN users t ON t.id = c.user_id ORDER BY e.id DESC LIMIT " + EVENT_LIMIT,
  ).all()).results || [];
  return json({
    events: rows.map((row) => ({
      caseId: row.public_id,
      action: row.action,
      actor: row.actor_kind === "automod" ? "AutoMod" : row.actor || null,
      actorKind: row.actor_kind,
      target: row.target || null,
      reason: row.reason,
      before: row.before_json ? JSON.parse(String(row.before_json)) : null,
      after: row.after_json ? JSON.parse(String(row.after_json)) : null,
      createdAt: iso(row.created_at),
    })),
  });
}

// ---- member routes ---------------------------------------------------------

async function memberCases(db: ForumDb, userId: unknown): Promise<Record<string, unknown>[]> {
  const rows = (await db.prepare("SELECT public_id FROM mod_cases WHERE user_id = ? ORDER BY created_at DESC LIMIT 100")
    .bind(userId).all()).results || [];
  const cases: Record<string, unknown>[] = [];
  for (const row of rows) cases.push(await loadCase(db, row.public_id, { staff: false }));
  return cases;
}

async function memberCaseRow(db: ForumDb, publicId: unknown, userId: unknown): Promise<Row> {
  const row = await caseRow(db, publicId);
  if (Number(row.user_id) !== Number(userId)) throw new HttpError(404, "couldn't find that case.");
  return row;
}

async function handleMemberRoutes(request: Request, env: Env, path: string, method: string) {
  const db = forumDb(env);
  if (path === "/api/me/cases" && method === "GET") {
    const session = await requireSignedInRead(request, env);
    const cases = await memberCases(db, session.user.id);
    const blockingWarning = cases.find((item) => item.outcome === "warning" && item.status === "active" && !item.acknowledgedAt) || null;
    const notices = cases.filter((item) => item.status === "active" && item.outcome === "removal" && !item.noticeSeen);
    return json({ cases, blockingWarning: blockingWarning ? blockingWarning.id : null, notices: notices.map((item) => item.id) });
  }
  const match = path.match(MEMBER_CASE_ROUTE);
  if (!match) return null;
  if (method !== "POST") throw new HttpError(405, "that method isn't supported.");
  const session = await requireUser(request, env);
  await rateLimit(request, env, "write", String(session.user.id));
  const row = await memberCaseRow(db, match[1], session.user.id);
  const now = nowSeconds();
  const publicId = row.public_id;
  if (match[2] === "acknowledge") {
    if (row.outcome !== "warning" || row.status !== "active") throw new HttpError(409, "there's nothing to acknowledge on this case.");
    if (row.acknowledged_at === null || row.acknowledged_at === undefined) {
      await db.batch([
        db.prepare("UPDATE mod_cases SET acknowledged_at = ?, notice_seen_at = ? WHERE id = ? AND acknowledged_at IS NULL")
          .bind(now, now, row.id),
        endCaseStatements(db, Number(session.user.id), String(publicId), now),
        eventStatement(db, { publicId, actorId: session.user.id, actorKind: "member", action: "acknowledge", now }),
      ]);
    }
    return json({ ok: true });
  }
  if (match[2] === "seen") {
    await db.prepare("UPDATE mod_cases SET notice_seen_at = ? WHERE id = ? AND notice_seen_at IS NULL").bind(now, row.id).run();
    return json({ ok: true });
  }
  // Signed-in appeal (warnings and removals; ban appeals use the ban screen).
  if (row.status !== "active") throw new HttpError(409, "only an active case can be appealed.");
  const body = await readJson(request);
  const text = applyWordFilter(requiredText(body.body, "appeal", 1000), filterWords(env));
  const existing = await db.prepare("SELECT status FROM appeals WHERE user_id = ? AND case_id = ? LIMIT 1")
    .bind(session.user.id, row.id).first();
  if (existing) {
    throw new HttpError(409, existing.status === "pending"
      ? "An appeal for this case is already waiting for review."
      : "This case was already appealed and reviewed.");
  }
  await db.batch([
    db.prepare(
      "INSERT INTO appeals (user_id, action_id, ban_id, case_id, kind, body, status, created_at) VALUES (?, NULL, ?, ?, 'case', ?, 'pending', ?)",
    ).bind(session.user.id, row.ban_id, row.id, text, now),
    eventStatement(db, { publicId, actorId: session.user.id, actorKind: "member", action: "appeal", now }),
  ]);
  return json({ appeal: { status: "pending" } }, 201);
}

export async function handleCaseRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path === "/api/admin/cases") {
    if (method === "POST") return handleOpenRoute(request, env);
    if (method === "GET") return handleListRoute(request, env, url);
    throw new HttpError(405, "that method isn't supported.");
  }
  if (path === "/api/admin/case-events" && method === "GET") return handleEventsRoute(request, env);
  return (await handleCaseRoute(request, env, path, method))
    ?? (await handleUserModerationRoute(request, env, path, method))
    ?? (await handleMemberRoutes(request, env, path, method));
}
