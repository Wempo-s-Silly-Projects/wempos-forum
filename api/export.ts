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

// Download my data (v4.23): GET /api/me/export hands the signed-in member a
// JSON file of what THEY wrote and set here — nothing more. Every query is
// keyed on the caller's own id and selects an explicit column list (never
// SELECT *), so credential columns (password hash/salt, TOTP secrets, backup
// code hashes), session tokens, CSRF tokens, IP data, avatar bytes and
// idempotency keys can never ride along.
//
// Scope decisions:
// - Own posts/replies are exported as written (spoilers unmasked, hidden
//   ones included): the text is the author's, so the excerpt masking law for
//   previews does not apply to a member reading back their own words.
// - Bookmarks and followed threads carry post ids only — never the other
//   member's text — so the visibility law has nothing to filter here.
// - Blocks carry only the caller's OWN direction; who blocked the caller is
//   the other member's record.
// - Private notes (v5.47): only notes the caller WROTE (subject username,
//   body, time). Notes other members keep about the caller are theirs.
// - Saved searches (v5.48): the caller's OWN saved searches (name, q, by,
//   in, time), owner-keyed.
// - Thread TL;DRs (v5.50): only summaries the caller WROTE (post id, body,
//   time) — on their own threads or, for staff, on others'. A summary staff
//   wrote on the caller's thread is the writer's record.
// - Phone notification devices (0134): the label the member's browser gave
//   and the added/last-delivered times. The push endpoint URL and the
//   browser's encryption keys stay out: they are delivery plumbing that
//   would let whoever holds the file push to that phone, and the member
//   can't use them anywhere else. Push prefs ride in `settings`.
// - Direct messages: only messages the caller AUTHORED (1:1 and group), with
//   the conversation's other username / group name for context. Replies
//   written by others belong to them and stay out.
import { readMemberFactsForExport } from "./core/member-facts.ts";
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { requireSignedInRead } from "./core/auth.ts";
import { json, rateLimit } from "./core/http.ts";
import { socialsFromRow, SOCIAL_PLATFORMS } from "./core/shapers.ts";
import { normalizeTotpAlgorithm } from "./core/totp.ts";
import { readProfileHeader } from "./profiles.ts";
import { readPronouns } from "./pronouns.ts";
import { EXPORT_SECTION_CAPS } from "../constants.ts";
import { readSignupConsentRecord } from "./core/signup-consent.ts";
import { recoveryEmailForExport } from "./recovery-email.ts";
import { EXPORT_STATEMENTS_SQL, shapeStatement } from "./statements.ts";


const EXPORT_FORMAT = "wempos-forum-export";
const EXPORT_FORMAT_VERSION = 1;

type Row = Readonly<Record<string, unknown>>;
type SectionResult = { rows: Row[]; truncated: boolean };
type SectionReader = (db: ForumDb, id: unknown, cap: number) => Promise<SectionResult>;

const isoOrNull = (seconds: unknown): string | null =>
  seconds === null || seconds === undefined ? null : new Date(Number(seconds) * 1000).toISOString();

const PROFILE_COLUMNS = [
  "id", "username", "role", "bio", "profile_accent", "banner_color", "banner_text", "flair",
  "approved_css", "pending_css", "css_status", "polytoria_username", "avatar_status",
  "created_at", "totp_enabled", ...SOCIAL_PLATFORMS.map((platform) => platform.column),
].join(", ");

async function rowsCapped(db: ForumDb, sql: string, binds: readonly unknown[], cap: number): Promise<SectionResult> {
  const rows = (await db.prepare(sql + " LIMIT ?").bind(...binds, cap + 1).all()).results || [];
  return { rows: rows.slice(0, cap), truncated: rows.length > cap };
}

async function readProfile(db: ForumDb, userId: unknown) {
  const row = await db.prepare(`SELECT ${PROFILE_COLUMNS} FROM users WHERE id = ? LIMIT 1`).bind(userId).first();
  const presence = await db.prepare("SELECT invisible FROM presence WHERE user_id = ? LIMIT 1").bind(userId).first();
  // v5.20.0: the 2FA algorithm name only (never the secret); no row = SHA1.
  const totpAlgorithm = await db.prepare("SELECT algorithm FROM totp_algorithms WHERE user_id = ? LIMIT 1")
    .bind(userId).first();
  if (!row) throw new Error("export: the member's own row is missing");
  const twoFactorEnabled = Boolean(Number(row.totp_enabled));
  const profile = {
    id: Number(row.id),
    username: row.username,
    role: row.role,
    bio: row.bio,
    flair: row.flair,
    profileAccent: row.profile_accent,
    bannerColor: row.banner_color,
    bannerText: row.banner_text,
    approvedCss: row.approved_css,
    pendingCss: row.pending_css,
    cssStatus: row.css_status,
    polytoriaUsername: row.polytoria_username,
    avatarStatus: row.avatar_status,
    socials: socialsFromRow(row),
    // v5.23.0: opt-in pronouns; null when the member never set any.
    pronouns: (await readPronouns(db, userId)) || null,
    // Batch I: the member's own header pick ("" = plain, never picked).
    profileHeader: await readProfileHeader(db, userId),
    joinedAt: isoOrNull(row.created_at),
  };
  const settings = {
    twoFactorEnabled,
    twoFactorAlgorithm: twoFactorEnabled ? normalizeTotpAlgorithm(totpAlgorithm?.algorithm) : null,
    invisibleOnline: Boolean(Number(presence?.invisible)),
    pushPrefs: await readPushPrefsForExport(db, userId),
  };
  return { profile, settings };
}

// Phone notification choices (0134); null = never changed (all on, no DM preview).
async function readPushPrefsForExport(db: ForumDb, userId: unknown) {
  try {
    const row = await db.prepare("SELECT reply, mention, dm, dm_preview FROM push_prefs WHERE user_id = ? LIMIT 1").bind(userId).first();
    return row ? { reply: Number(row.reply) === 1, mention: Number(row.mention) === 1, dm: Number(row.dm) === 1, dmPreview: row.dm_preview } : null;
  } catch (error) {
    if (/no such table: push_prefs/.test(String((error as Error)?.message ?? error))) return null;
    throw error;
  }
}

const SECTION_READERS: Readonly<Record<string, SectionReader>> = {
  posts: (db, id, cap) => rowsCapped(db,
    "SELECT id, parent_id, board, body, visibility, created_at, edited_at FROM posts " +
    "WHERE author_id = ? ORDER BY id DESC", [id], cap),
  bookmarks: (db, id, cap) => rowsCapped(db,
    "SELECT post_id, created_at FROM bookmarks WHERE user_id = ? ORDER BY created_at DESC, post_id DESC", [id], cap),
  followedThreads: (db, id, cap) => rowsCapped(db,
    "SELECT post_id, created_at FROM thread_subscriptions WHERE user_id = ? " +
    "ORDER BY created_at DESC, post_id DESC", [id], cap),
  blocks: (db, id, cap) => rowsCapped(db,
    "SELECT u.id, u.username, b.created_at FROM blocks b JOIN users u ON u.id = b.blocked_id " +
    "WHERE b.blocker_id = ? ORDER BY b.created_at DESC, u.id DESC", [id], cap),
  wallPosts: (db, id, cap) => rowsCapped(db,
    "SELECT w.id, w.body, w.created_at, u.username AS wall_owner FROM wall_posts w " +
    "LEFT JOIN users u ON u.id = w.owner_id WHERE w.author_id = ? ORDER BY w.id DESC", [id], cap),
  directMessages: readAuthoredMessages,
  // v5.44: the caller's OWN reactions on 1:1 DM messages — message ids and
  // values only, never the other participant's text.
  dmReactions: (db, id, cap) => rowsCapped(db,
    "SELECT message_id, emoji, created_at FROM dm_message_reactions WHERE user_id = ? " +
    "ORDER BY created_at DESC, message_id DESC", [id], cap),
  // v5.47: the caller's OWN private notes (migration 0072), owner-keyed.
  privateNotes: (db, id, cap) => rowsCapped(db,
    "SELECT u.username AS subject, n.body, n.updated_at FROM private_notes n JOIN users u ON u.id = n.subject_id " +
    "WHERE n.owner_id = ? ORDER BY n.updated_at DESC, n.subject_id DESC", [id], cap),
  // v5.48: the caller's OWN saved searches (migration 0073), owner-keyed.
  savedSearches: (db, id, cap) => rowsCapped(db,
    "SELECT name, q, by_username, in_scope, created_at FROM saved_searches WHERE owner_id = ? " +
    "ORDER BY created_at DESC, id DESC", [id], cap),
  // v5.50: TL;DR summaries the caller WROTE (migration 0074), writer-keyed.
  threadSummaries: (db, id, cap) => rowsCapped(db,
    "SELECT post_id, body, updated_at FROM thread_summaries WHERE updated_by = ? " +
    "ORDER BY updated_at DESC, post_id DESC", [id], cap),
  // Batch K: post images the caller UPLOADED (ids + mime only, never bytes;
  // the client fetches each through the normal attachment route into the
  // ZIP). Marketplace GIF picks are someone else's image and stay out.
  uploads: (db, id, cap) => rowsCapped(db,
    "SELECT id, post_id, status, mime, created_at FROM attachments " +
    "WHERE created_by = ? AND source_kind <> 'gif' AND status <> 'rejected' " +
    "ORDER BY created_at DESC, id DESC", [id], cap),
  // A23: the caller's OWN server-side drafts (migration 0114), owner-keyed.
  drafts: readDrafts,
  // D7: the caller's OWN "about me" answers (migration 0117), with the field
  // name, public and private alike: it's their data.
  aboutMe: readAboutMe,
  policies: readPolicies,
  boardWatches: readBoardWatches,
  menuLinks: readMenuLinks,
  pushDevices: readPushDevicesForExport,
  // 0251: what was decided about them and why; never which admin decided.
  moderationStatements: readModerationStatements,
  // Kid accounts (0132): the account's own limits and the consent record's
  // dates. The parent's email stays sealed and out of the file.
  kidAccount: (db, id, cap) => readBefore0132(db,
    "SELECT status, dms_allowed, created_at, updated_at FROM kid_accounts WHERE user_id = ? LIMIT 1", [id], cap),
  parentalConsents: (db, id, cap) => readBefore0132(db,
    "SELECT method, public_posts_ok, dms_ok, consented_at, revoked_at, closed_at FROM parental_consents " +
    "WHERE user_id = ? ORDER BY consented_at DESC, id DESC", [id], cap),
};

// Before 0132 there are no kid tables: an empty section, never a failed export.
async function readBefore0132(db: ForumDb, sql: string, binds: unknown[], cap: number): Promise<SectionResult> {
  try {
    return await rowsCapped(db, sql, binds, cap);
  } catch (error) {
    if (/no such table: (kid_accounts|parental_consents)/.test(String((error as Error)?.message ?? error))) return { rows: [], truncated: false };
    throw error;
  }
}

// A database that hasn't had 0114 yet (production before the migration) has
// no user_drafts table: that's an empty section, never a failed export.
async function readDrafts(db: ForumDb, id: unknown, cap: number): Promise<SectionResult> {
  try {
    return await rowsCapped(db,
      "SELECT draft_key, body, updated_at FROM user_drafts WHERE user_id = ? " +
      "ORDER BY updated_at DESC, draft_key DESC", [id], cap);
  } catch (error) {
    if (String((error as Error)?.message ?? error).includes("no such table: user_drafts")) return { rows: [], truncated: false };
    throw error;
  }
}

// Same as drafts: no user_field_values table yet (before 0117) is an empty section.
async function readAboutMe(db: ForumDb, id: unknown, cap: number): Promise<SectionResult> {
  try {
    return await rowsCapped(db,
      "SELECT f.label, v.value, v.updated_at FROM user_field_values v JOIN user_fields f ON f.id = v.field_id " +
      "WHERE v.user_id = ? ORDER BY f.position, f.id", [id], cap);
  } catch (error) {
    if (/no such table: user_field/.test(String((error as Error)?.message ?? error))) return { rows: [], truncated: false };
    throw error;
  }
}

// Policies the member accepted (0118); a database without it is empty.
async function readPolicies(db: ForumDb, id: unknown, cap: number): Promise<SectionResult> {
  try {
    return await rowsCapped(db,
      "SELECT post_id, version, accepted_at FROM policy_acceptances WHERE user_id = ? " +
      "ORDER BY accepted_at DESC, post_id DESC", [id], cap);
  } catch (error) {
    if (/no such table: policy_acceptances/.test(String((error as Error)?.message ?? error))) return { rows: [], truncated: false };
    throw error;
  }
}

// Boards the member watches or muted (0119); a database without it is empty.
async function readBoardWatches(db: ForumDb, id: unknown, cap: number): Promise<SectionResult> {
  try {
    return await rowsCapped(db, "SELECT board, level, updated_at FROM board_watches WHERE user_id = ? ORDER BY board", [id], cap);
  } catch (error) {
    if (/no such table: board_watches/.test(String((error as Error)?.message ?? error))) return { rows: [], truncated: false };
    throw error;
  }
}

// Statements of reasons (0251). The columns leave out decided_by.
async function readModerationStatements(db: ForumDb, id: unknown, cap: number): Promise<SectionResult> {
  try {
    return await rowsCapped(db, EXPORT_STATEMENTS_SQL, [id], cap);
  } catch (error) {
    if (/no such table: moderation_statements/.test(String((error as Error)?.message ?? error))) return { rows: [], truncated: false };
    throw error;
  }
}

// Your own custom menu links (G4, 0120); community links aren't yours.
async function readMenuLinks(db: ForumDb, id: unknown, cap: number): Promise<SectionResult> {
  try {
    return await rowsCapped(db, "SELECT label, href, created_at FROM sidebar_links WHERE user_id = ? ORDER BY position, id", [id], cap);
  } catch (error) {
    if (/no such table: sidebar_links/.test(String((error as Error)?.message ?? error))) return { rows: [], truncated: false };
    throw error;
  }
}

// Phone notification devices (0134); a database without it is empty.
async function readPushDevicesForExport(db: ForumDb, id: unknown, cap: number): Promise<SectionResult> {
  try {
    return await rowsCapped(db, "SELECT label, created_at, last_success_at FROM push_subscriptions WHERE user_id = ? ORDER BY id", [id], cap);
  } catch (error) {
    if (/no such table: push_subscriptions/.test(String((error as Error)?.message ?? error))) return { rows: [], truncated: false };
    throw error;
  }
}

// Both DM stores, caller-authored rows only, merged newest first under one cap.
async function readAuthoredMessages(db: ForumDb, id: unknown, cap: number): Promise<SectionResult> {
  const direct = await rowsCapped(db,
    "SELECT m.id, m.body, m.created_at, u.username AS with_username FROM dm_messages m " +
    "JOIN dm_threads t ON t.id = m.thread_id " +
    "LEFT JOIN users u ON u.id = CASE WHEN t.user_a = ? THEN t.user_b ELSE t.user_a END " +
    "WHERE m.user_id = ? ORDER BY m.id DESC", [id, id], cap);
  const group = await rowsCapped(db,
    "SELECT m.id, m.body, m.created_at, g.name AS group_name FROM dm_group_messages m " +
    "LEFT JOIN dm_groups g ON g.id = m.group_id WHERE m.user_id = ? ORDER BY m.id DESC", [id], cap);
  const merged: Row[] = [
    ...direct.rows.map((row): Row => ({ ...row, kind: "direct" })),
    ...group.rows.map((row): Row => ({ ...row, kind: "group" })),
  ].sort((a, b) => Number(b.created_at) - Number(a.created_at));
  return {
    rows: merged.slice(0, cap),
    truncated: direct.truncated || group.truncated || merged.length > cap,
  };
}

const SECTION_SHAPERS: Readonly<Record<string, (row: Row) => unknown>> = {
  posts: (row) => ({
    id: Number(row.id),
    parentId: row.parent_id === null ? null : Number(row.parent_id),
    board: row.board,
    visibility: row.visibility,
    body: row.body,
    createdAt: isoOrNull(row.created_at),
    editedAt: isoOrNull(row.edited_at),
  }),
  bookmarks: (row) => ({ postId: Number(row.post_id), savedAt: isoOrNull(row.created_at) }),
  followedThreads: (row) => ({ postId: Number(row.post_id), followedAt: isoOrNull(row.created_at) }),
  blocks: (row) => ({ id: Number(row.id), username: row.username, blockedAt: isoOrNull(row.created_at) }),
  wallPosts: (row) => ({
    id: Number(row.id), wallOwner: row.wall_owner ?? null, body: row.body, createdAt: isoOrNull(row.created_at),
  }),
  directMessages: (row) => ({
    kind: row.kind,
    id: Number(row.id),
    with: row.kind === "direct" ? row.with_username ?? null : null,
    groupName: row.kind === "group" ? row.group_name ?? null : null,
    body: row.body,
    sentAt: isoOrNull(row.created_at),
  }),
  dmReactions: (row) => ({ messageId: Number(row.message_id), value: row.emoji, reactedAt: isoOrNull(row.created_at) }),
  privateNotes: (row) => ({ subject: row.subject, body: row.body, updatedAt: isoOrNull(row.updated_at) }),
  savedSearches: (row) => ({
    name: row.name, q: row.q, by: row.by_username ?? null, in: row.in_scope ?? null, createdAt: isoOrNull(row.created_at),
  }),
  threadSummaries: (row) => ({ postId: Number(row.post_id), body: row.body, updatedAt: isoOrNull(row.updated_at) }),
  uploads: (row) => ({
    id: row.id, postId: Number(row.post_id), status: row.status, mime: row.mime, uploadedAt: isoOrNull(row.created_at),
  }),
  drafts: (row) => ({ key: row.draft_key, body: row.body, savedAt: isoOrNull(row.updated_at) }),
  kidAccount: (row) => ({
    status: row.status, dmsAllowed: Number(row.dms_allowed) === 1,
    createdAt: isoOrNull(row.created_at), updatedAt: isoOrNull(row.updated_at),
  }),
  parentalConsents: (row) => ({
    method: row.method, publicPostsOk: Number(row.public_posts_ok) === 1, dmsOk: Number(row.dms_ok) === 1,
    consentedAt: isoOrNull(row.consented_at), revokedAt: isoOrNull(row.revoked_at), closedAt: isoOrNull(row.closed_at),
  }),
  aboutMe: (row) => ({ field: row.label, value: row.value, updatedAt: isoOrNull(row.updated_at) }),
  boardWatches: (row) => ({ board: row.board, level: row.level, updatedAt: isoOrNull(row.updated_at) }),
  moderationStatements: (row) => shapeStatement(row),
  menuLinks: (row) => ({ label: row.label, href: row.href, createdAt: isoOrNull(row.created_at) }),
  pushDevices: (row) => ({ label: row.label, addedAt: isoOrNull(row.created_at), lastDeliveredAt: isoOrNull(row.last_success_at) }),
  policies: (row) => ({ postId: Number(row.post_id), version: Number(row.version), acceptedAt: isoOrNull(row.accepted_at) }),
};

export async function buildExport(env: Env, userId: number) {
  const db = forumDb(env);
  const { profile, settings } = await readProfile(db, userId);
  const sections: Record<string, unknown> = {};
  const truncated: Record<string, boolean> = {};
  for (const [name, cap] of Object.entries(EXPORT_SECTION_CAPS)) {
    const reader = SECTION_READERS[name];
    const shaper = SECTION_SHAPERS[name];
    if (!reader || !shaper) throw new Error("export section " + name + " has no reader or shaper");
    const result = await reader(db, userId, cap);
    sections[name] = result.rows.map(shaper);
    truncated[name] = result.truncated;
  }
  return {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    caps: EXPORT_SECTION_CAPS,
    truncated,
    profile,
    settings,
    // What the member agreed to at sign-up (0107); null for older accounts.
    signupConsent: await readSignupConsentRecord(db, userId),
    // Country, U.S. state and age group (0131). Never a birth date.
    memberFacts: await readMemberFactsForExport(db, userId),
    recoveryEmail: await recoveryEmailForExport(db, userId),
    ...sections,
  };
}

export async function handleExportRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path !== "/api/me/export" || method !== "GET") return null;
  const { user } = await requireSignedInRead(request, env);
  // Heavy read: the shared write tier, keyed per member (not per network).
  await rateLimit(request, env, "write", String(user.id));
  const data = await buildExport(env, Number(user.id));
  // json() already stamps Cache-Control: no-store. The filename carries the
  // numeric id only, so no member-chosen text reaches a response header.
  return json(data, 200, {
    "Content-Disposition": `attachment; filename="wempos-forum-data-${Number(user.id)}.json"`,
  });
}
