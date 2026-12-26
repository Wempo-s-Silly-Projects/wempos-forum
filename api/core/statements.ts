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

// Statements of reasons (migration 0251; EU DSA Art. 17, and the record of
// decisions the UK Online Safety Act wants). Every decision that restricts a
// member's content or account writes one row to moderation_statements, in the
// SAME db.batch as the restriction, so neither can exist without the other.
//
// STATEMENT_SOURCES below is the map: every code path that restricts, and
// whether it writes a statement or why it doesn't. tests/statements-sweep.test.ts
// scans api/ and fails when a restricting write isn't on it.
//
// Rules for the text in here:
//   - never who reported something, not even indirectly;
//   - never the admin-only notes (staff notes, thread-lock reasons, bulk-hide
//     log reasons). Staff write to the member with `memberReason`;
//   - decided_by is stored for admins and never shown to the member;
//   - ways to challenge it are the forum's own appeal and a court (Art. 17(3)(f)).
//     the forum is exempt from Arts. 20-21, so never promise a dispute body;
//   - the member's own content isn't copied in, only pointed at.
import type { ForumDb, ForumStatement } from "./forum-db.ts";

export type Restriction = "removal" | "visibility" | "account_suspension" | "account_termination" | "feature_limit";
export type Redress = "case_appeal" | "ban_appeal" | "contact";
export type Reversal = "overturned" | "appeal" | "restored" | "lifted" | "replaced";
export type TargetKind =
  | "post" | "reply" | "account" | "avatar" | "profile_field" | "profile_css"
  | "image" | "gif" | "emoji" | "lobby" | "dm" | "wall";

interface StatementRule {
  // "file#symbol" of every restricting write this source covers.
  readonly sites: readonly string[];
  // "file#symbol" of the function that issues the statement.
  readonly issuedBy: string;
  readonly restriction: Restriction;
  readonly origin: "notice" | "own_initiative";
  readonly automatedDetection: boolean;
  readonly automatedDecision: boolean;
  readonly redress: Redress;
  // Truthful text for when the admin gave no reason of their own.
  readonly facts: string;
  readonly explanation: string;
  // Hides the whole post, so "the post is public again" ends it.
  readonly hidesPost?: true;
}

export interface ExemptPath { readonly sites: readonly string[]; readonly why: string }

const BY_HAND = { automatedDetection: false, automatedDecision: false } as const;
const BY_AUTOMOD = { automatedDetection: true, automatedDecision: true } as const;
const CASES = "api/cases.ts#openCase";
const CASE_CONTENT = ["api/cases.ts#contentPlan", "api/cases.ts#openCase", "api/cases.ts#postHoldStatement"] as const;
const CASE_BAN = ["api/cases.ts#banStatements", "api/cases.ts#amendCase"] as const;

export const STATEMENT_SOURCES = Object.freeze({
  // ---- posts and replies ----
  report_hide: {
    sites: ["api/reports.ts#hidePostForOpenReport"], issuedBy: "api/reports.ts#hidePostForOpenReport",
    restriction: "visibility", origin: "notice", ...BY_HAND, redress: "contact", hidesPost: true,
    facts: "someone reported this, an admin looked at it and hid it from the report queue.",
    explanation: "an admin decided it broke the house rules.",
  },
  illegal_notice: {
    sites: ["api/illegal-reports.ts#hideNoticePostsStatements"], issuedBy: "api/illegal-reports.ts#hideNoticePostsStatements",
    restriction: "visibility", origin: "notice", ...BY_HAND, redress: "contact", hidesPost: true,
    facts: "someone told us this is illegal, an admin looked at it and hid it.",
    explanation: "an admin decided it broke the house rules.",
  },
  bulk_hide: {
    sites: ["api/bulk-actions.ts#handleBulkRoutes"], issuedBy: "api/bulk-actions.ts#handleBulkRoutes",
    restriction: "visibility", origin: "own_initiative", ...BY_HAND, redress: "contact", hidesPost: true,
    facts: "an admin picked this together with other posts and hid them in one go.",
    explanation: "an admin decided it broke the house rules.",
  },
  hide_recent: {
    sites: ["api/mod-tools.ts#hidePostsBatch"], issuedBy: "api/mod-tools.ts#hidePostsBatch",
    restriction: "visibility", origin: "own_initiative", ...BY_HAND, redress: "contact", hidesPost: true,
    facts: "an admin hid your newest posts in one go while cleaning up what looked like a spam run.",
    explanation: "an admin decided these posts broke the house rules.",
  },
  flag_auto_hide: {
    sites: ["api/flag-auto-hide.ts#HIDE_SQL", "api/flag-auto-hide.ts#HOLD_SQL"], issuedBy: "api/flag-auto-hide.ts#autoHideFlaggedPost",
    restriction: "visibility", origin: "notice", automatedDetection: false, automatedDecision: true, redress: "contact", hidesPost: true,
    facts: "enough different members reported this, so the forum hid it on its own until an admin looks at it.",
    explanation: "posts that several members report are hidden until an admin checks them against the house rules.",
  },
  approval_reject: {
    sites: ["api/post-approvals.ts#decide"], issuedBy: "api/post-approvals.ts#decide",
    restriction: "visibility", origin: "own_initiative", ...BY_HAND, redress: "contact", hidesPost: true,
    facts: "this was waiting for an admin's check before going up, and an admin turned it down.",
    explanation: "an admin decided it broke the house rules.",
  },
  take_it_down: {
    sites: ["api/image-copies.ts#deletePictureStatements", "api/removal-desk.ts#hidePostStatements"], issuedBy: "api/removal-desk.ts#hidePostStatements",
    restriction: "removal", origin: "notice", ...BY_HAND, redress: "contact", hidesPost: true,
    facts: "we got a valid legal removal request that covers this, and took it down.",
    explanation: "intimate images shared without consent are illegal and have to come down, copies included.",
  },
  // The 24-hour hide, and near-certain copies that turn up later. Nobody
  // decided yet, so the text says so.
  removal_clock_hide: {
    sites: ["api/removal-clock.ts#holdPostStatements", "api/image-copies.ts#revokeStatements"], issuedBy: "api/removal-clock.ts#holdPostStatements",
    restriction: "visibility", origin: "notice", automatedDetection: false, automatedDecision: true, redress: "contact", hidesPost: true,
    facts: "a legal removal request covers this, or it looks almost exactly like a picture in one. the forum hid it on its own until an admin decides.",
    explanation: "intimate images shared without consent have to come down within 48 hours, so the forum doesn't wait for an admin. if the request turns out to be wrong, this comes back.",
  },
  unlist: {
    sites: ["api/unlist.ts#unlist"], issuedBy: "api/unlist.ts#unlist",
    restriction: "visibility", origin: "own_initiative", ...BY_HAND, redress: "contact",
    facts: "an admin unlisted this post: it's off the lists and search, but its link still works.",
    explanation: "an admin decided it doesn't belong in the lists under the house rules.",
  },
  thread_lock: {
    sites: ["api/thread-locks.ts#LOCK_UPSERT_SQL"], issuedBy: "api/thread-locks.ts#lockThread",
    restriction: "feature_limit", origin: "own_initiative", ...BY_HAND, redress: "contact",
    facts: "an admin locked this post, so only admins can reply to it.",
    explanation: "an admin decided the conversation had to stop under the house rules.",
  },
  scheduled_lock: {
    sites: ["api/post-timers.ts#fireTimer"], issuedBy: "api/post-timers.ts#fireTimer",
    restriction: "feature_limit", origin: "own_initiative", ...BY_HAND, redress: "contact",
    facts: "an admin set this post to close at this time, so only admins can reply to it now.",
    explanation: "an admin decided the conversation should end at a set time.",
  },
  // ---- pictures, profile, messages ----
  avatar_reject: {
    sites: ["api/avatars.ts#resolveAvatarPending"], issuedBy: "api/avatars.ts#resolveAvatarPending",
    restriction: "removal", origin: "own_initiative", ...BY_HAND, redress: "contact",
    facts: "an admin checked the profile picture you uploaded and turned it down.",
    explanation: "an admin decided the picture broke the house rules.",
  },
  css_reject: {
    sites: ["api/profiles.ts#handleCssAdminRoutes"], issuedBy: "api/profiles.ts#handleCssAdminRoutes",
    restriction: "removal", origin: "own_initiative", ...BY_HAND, redress: "contact",
    facts: "an admin checked the profile CSS you sent in and turned it down.",
    explanation: "an admin decided the CSS broke the house rules.",
  },
  image_reject: {
    sites: ["api/attachments.ts#handleAttachmentAdminRoutes"], issuedBy: "api/attachments.ts#handleAttachmentAdminRoutes",
    restriction: "removal", origin: "own_initiative", ...BY_HAND, redress: "contact",
    facts: "an admin checked this picture and removed it, along with any copies.",
    explanation: "an admin decided the picture broke the house rules.",
  },
  gif_reject: {
    sites: ["api/gifs.ts#handleGifAdminRoutes"], issuedBy: "api/gifs.ts#handleGifAdminRoutes",
    restriction: "removal", origin: "own_initiative", ...BY_HAND, redress: "contact",
    facts: "an admin checked this GIF and turned it down.",
    explanation: "an admin decided the GIF broke the house rules.",
  },
  emoji_reject: {
    sites: ["api/community-emoji.ts#decide"], issuedBy: "api/community-emoji.ts#decide",
    restriction: "removal", origin: "own_initiative", ...BY_HAND, redress: "contact",
    facts: "an admin checked this emoji and turned it down.",
    explanation: "an admin decided the emoji broke the house rules.",
  },
  emoji_remove: {
    sites: ["api/community-emoji.ts#remove"], issuedBy: "api/community-emoji.ts#remove",
    restriction: "removal", origin: "own_initiative", ...BY_HAND, redress: "contact",
    facts: "an admin removed this emoji from the forum.",
    explanation: "an admin decided the emoji broke the house rules.",
  },
  chat_delete: {
    sites: ["api/modlogs.ts#handleChatDeleteRoute"], issuedBy: "api/modlogs.ts#handleChatDeleteRoute",
    restriction: "removal", origin: "own_initiative", ...BY_HAND, redress: "contact",
    facts: "an admin deleted this chat message.",
    explanation: "an admin decided the message broke the house rules.",
  },
  dm_delete: {
    sites: ["api/modlogs.ts#handleDmMessageDeleteRoute"], issuedBy: "api/modlogs.ts#handleDmMessageDeleteRoute",
    restriction: "removal", origin: "own_initiative", ...BY_HAND, redress: "contact",
    facts: "an admin deleted this private message.",
    explanation: "an admin decided the message broke the house rules.",
  },
  // ---- the account ----
  ban: {
    sites: ["api/bans.ts#applyUserBan"], issuedBy: "api/bans.ts#applyUserBan",
    restriction: "account_suspension", origin: "own_initiative", ...BY_HAND, redress: "ban_appeal",
    facts: "an admin looked at what this account did and banned it.",
    explanation: "an admin decided the account broke the house rules.",
  },
  silence: {
    sites: ["api/silence.ts#createSilence"], issuedBy: "api/silence.ts#createSilence",
    restriction: "feature_limit", origin: "own_initiative", ...BY_HAND, redress: "contact",
    facts: "an admin silenced this account: it can read and react, but not post, reply or message.",
    explanation: "an admin decided the account broke the house rules.",
  },
  member_reject: {
    sites: ["api/member-approval.ts#decide"], issuedBy: "api/member-approval.ts#decide",
    restriction: "account_suspension", origin: "own_initiative", ...BY_HAND, redress: "contact",
    facts: "new accounts were waiting for an admin's check, and an admin turned this one down.",
    explanation: "an admin decided not to let this account in under the house rules.",
  },
  // ---- moderation cases (api/cases.ts), by an admin or by AutoMod ----
  case_removal: {
    sites: CASE_CONTENT, issuedBy: CASES,
    restriction: "removal", origin: "own_initiative", ...BY_HAND, redress: "case_appeal", hidesPost: true,
    facts: "an admin looked at this and took it down in a moderation case.",
    explanation: "an admin decided it broke the house rules.",
  },
  case_warning: {
    sites: ["api/cases.ts#openCase"], issuedBy: CASES,
    restriction: "feature_limit", origin: "own_initiative", ...BY_HAND, redress: "case_appeal",
    facts: "an admin gave you a warning. you can't post, reply or message until you've read it.",
    explanation: "an admin decided something you did broke the house rules.",
  },
  case_ban: {
    sites: CASE_BAN, issuedBy: CASES,
    restriction: "account_suspension", origin: "own_initiative", ...BY_HAND, redress: "ban_appeal",
    facts: "an admin looked at what this account did and banned it in a moderation case.",
    explanation: "an admin decided the account broke the house rules.",
  },
  automod_removal: {
    sites: CASE_CONTENT, issuedBy: CASES,
    restriction: "removal", origin: "own_initiative", ...BY_AUTOMOD, redress: "case_appeal", hidesPost: true,
    facts: "AutoMod, the forum's automatic checker, found this and took it down on its own.",
    explanation: "AutoMod decided it broke the house rules.",
  },
  automod_warning: {
    sites: ["api/cases.ts#openCase"], issuedBy: CASES,
    restriction: "feature_limit", origin: "own_initiative", ...BY_AUTOMOD, redress: "case_appeal",
    facts: "AutoMod, the forum's automatic checker, gave you a warning on its own. you can't post, reply or message until you've read it.",
    explanation: "AutoMod decided something you did broke the house rules.",
  },
  automod_ban: {
    sites: CASE_BAN, issuedBy: CASES,
    restriction: "account_suspension", origin: "own_initiative", ...BY_AUTOMOD, redress: "ban_appeal",
    facts: "AutoMod, the forum's automatic checker, banned this account on its own.",
    explanation: "AutoMod decided the account broke the house rules.",
  },
} as const satisfies Record<string, StatementRule>);

// The ground named on every statement about a take-it-down request.
export const TAKE_IT_DOWN_LAW = "TAKE IT DOWN Act (US, 47 U.S.C. 223a)";

export type StatementSource = keyof typeof STATEMENT_SOURCES;

// Paths that write to the same tables, or refuse something, with no statement.
export const EXEMPT_PATHS: readonly ExemptPath[] = Object.freeze([
  { sites: ["api/filter.ts", "api/watched-words.ts", "api/screened-urls.ts"],
    why: "pre-publication filters: a word is masked or the post is refused on the spot, and the refusal already says why. nothing published is restricted." },
  { sites: ["api/posts-write.ts#rootPostInsertSql", "api/post-approvals.ts#QUEUE_HELD_POST_SQL"],
    why: "waiting for approval: the member is told right away that an admin checks it first. a rejection writes a statement (approval_reject)." },
  { sites: ["api/posts-write.ts#persistStagedPostAttachments", "api/posts-write.ts#replayIdempotentPost"],
    why: "upload staging: the author's own post stays hidden until its pictures have arrived, or goes when the upload fails." },
  { sites: ["api/posts-write.ts#POST_DELETE_SQL"], why: "only the author can delete a post here; admins hide posts instead." },
  { sites: ["api/chat.ts#handleLobbyChatDeleteRoute"],
    why: "never reached: api/modlogs.ts#handleChatDeleteRoute answers the same route first (chat_delete)." },
  { sites: ["api/gifs.ts#handleGifUploadRoute", "api/avatars.ts#handleAvatarUploadRoute", "api/attachments.ts#insertAttachments",
    "api/profiles.ts#handleCssClearRoute", "api/user-status.ts#handleStatusRoutes", "api/user-fields.ts#CLEAR_VALUE_SQL"],
    why: "the member's own upload or their own clearing of something." },
  { sites: ["api/user-fields.ts#deleteField"], why: "the owner removes a whole profile question for everyone; nobody's answer is judged." },
  { sites: ["api/admin-tools.ts#setSlowMode"], why: "slow mode is a pace limit on a whole thread, for every member alike, and the refusal says so." },
  { sites: ["api/removal-drill.ts"], why: "beta only: the drill makes its own test posts and pictures and clears them away again." },
  { sites: ["api/unlist.ts#relist", "api/core/unlisted.ts#UNLISTED_PREFIX", "api/core/unlisted.ts#unlistedFilterSql", "api/core/unlisted.ts#unlistedFlagSql"],
    why: "relisting undoes the restriction, and the rest only reads it." },
  { sites: ["api/appeals.ts#decideAppeal", "api/cases.ts#overturnCase"], why: "these lift restrictions and mark the statement reversed." },
  { sites: ["api/member-facts.ts#handleOwnFactsRoute"],
    why: "the under-age lock follows from the member's own answer and says why on the spot. a stored statement would be a second record that someone may be a child, which the privacy policy rules out." },
  { sites: ["api/members-admin.ts#handleEraseAccountRoute", "api/profiles.ts#accountDeletionStatements"],
    why: "account deletion at the member's or a parent's request: every row goes, the statements too." },
  { sites: ["api/kid-accounts.ts#handleSetup"], why: "a parent's own choices about their child's account (pause, no messages), not a moderation decision." },
  { sites: ["api/wempo-chat-mod.ts"], why: "Wempo Chat is a separate app with its own database and accounts; its decisions have to be recorded there." },
  { sites: ["api/account-security.ts#handleAccountSecurityRoutes", "api/accounts-v2.ts#handleAccountsV2Routes", "api/core/auth.ts#createSession",
    "api/profiles.ts#handlePasswordChangeRoute", "api/recovery-email.ts#handleResetRoute", "api/relay.ts#handleRelayRoutes", "api/session.ts#handleLogoutRoute"],
    why: "sessions ended by signing out, signing in or changing a password." },
]);

// Art. 17 itself lets a provider skip a statement in three cases. None is used
// here, and each is written down so nobody adds a silent skip.
export const ART17_EXCEPTIONS = Object.freeze({
  "17(2) no contact details": "not used: the statement waits in the member's own settings, so no email address is needed. content whose uploader is unknown (an old GIF with no uploader) has nobody to tell.",
  "17(2) deceptive high-volume commercial content": "not used: spam runs (hide_recent, bulk_hide) get statements like everything else, because an admin can be wrong about spam.",
  "17(5) orders from an authority (Art. 9)": "not used: there's no separate path for orders. content hidden because of one goes through the paths above and gets a statement.",
});

const HOUSE_RULES = "the house rules (/rules)";
const MAX_FACTS = 500;
const MAX_REF = 200;
const MAX_EXPLANATION = 1000;
const IDS_PER_STATEMENT = 50; // keeps every insert under D1's 100 bound params

// What the caller adds to the source's defaults. All optional but `now`.
export interface StatementInput {
  readonly now: number;
  readonly decidedBy?: number | null;
  readonly endsAt?: number | null;
  readonly facts?: string | null;
  // The admin's (or AutoMod's) own words for the member.
  readonly explanation?: string | null;
  readonly rule?: string | null;
  // Naming a law makes it a legal ground instead of a house rule.
  readonly law?: string | null;
  readonly caseId?: string | null;
  readonly restriction?: Restriction;
  readonly automatedDetection?: boolean;
}

interface Origin { readonly user: string; readonly kind: string; readonly id: string; readonly from: string; readonly binds: readonly unknown[] }

const clip = (text: string, max: number): string => [...text].slice(0, max).join("");

// A ban with an end is a suspension; one without is the end of the account.
export const banRestriction = (endsAt: number | null | undefined): Restriction =>
  (endsAt === null || endsAt === undefined ? "account_termination" : "account_suspension");

const LIVE_SQL = "s.reversed_at IS NULL AND (s.ends_at IS NULL OR s.ends_at > ?)";

// The one INSERT. `origin` holds SQL from this file and its callers' constants
// only; every value is bound.
function insertStatement(
  db: ForumDb, source: StatementSource, input: StatementInput, origin: Origin, target: readonly unknown[] = [],
): ForumStatement {
  const rule: StatementRule = STATEMENT_SOURCES[source];
  const law = input.law?.trim() || null;
  const decidedBy = input.decidedBy ?? null;
  return db.prepare(
    "INSERT INTO moderation_statements (public_id, user_id, source, target_kind, target_id, restriction, starts_at, ends_at, " +
      "facts, origin, automated_detection, automated_decision, ground, ground_ref, explanation, redress, case_id, decided_by, created_at) " +
      `SELECT lower(hex(randomblob(8))), ${origin.user}, ?, ${origin.kind}, CAST(${origin.id} AS TEXT), ?, ?, ?, ` +
      `?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM ${origin.from}`,
  ).bind(
    source, ...target, input.restriction ?? rule.restriction, input.now, input.endsAt ?? null,
    clip(input.facts?.trim() || rule.facts, MAX_FACTS), rule.origin,
    (input.automatedDetection ?? rule.automatedDetection) ? 1 : 0, rule.automatedDecision ? 1 : 0,
    law ? "legal" : "house_rule", clip(law ?? (input.rule?.trim() || HOUSE_RULES), MAX_REF),
    clip(input.explanation?.trim() || rule.explanation, MAX_EXPLANATION),
    rule.redress, input.caseId ?? null, decidedBy, input.now, ...origin.binds,
  );
}

// When the statement row may be written:
//   "public"  the posts are still public (put it BEFORE the hide);
//   "chained" the statement right before it in the batch changed one row;
//   "always"  whatever the post's state (a case decides on hidden posts too).
export type PostGuard = "public" | "chained" | "always";
const POST_GUARDS: Readonly<Record<PostGuard, string>> = {
  public: " AND p.visibility = 'public'",
  chained: " AND changes() = 1",
  always: "",
};

// One more condition from the caller: SQL from its own constants, values bound.
export interface ExtraCondition { readonly sql: string; readonly binds: readonly unknown[] }

// One statement per post or reply among `postIds`, each to its own author. A
// live statement from the same source isn't repeated, and nobody gets one for
// a decision about their own post.
export function postStatements(
  db: ForumDb, source: StatementSource, postIds: readonly number[], input: StatementInput, guard: PostGuard,
  onlyIf: ExtraCondition = { sql: "1", binds: [] },
): ForumStatement[] {
  const chunks: ForumStatement[] = [];
  for (let at = 0; at < postIds.length; at += IDS_PER_STATEMENT) {
    const ids = postIds.slice(at, at + IDS_PER_STATEMENT);
    chunks.push(insertStatement(db, source, input, {
      user: "p.author_id",
      kind: "CASE WHEN p.parent_id IS NULL THEN 'post' ELSE 'reply' END",
      id: "p.id",
      from: `posts p WHERE p.id IN (${ids.map(() => "?").join(", ")}) AND p.author_id <> ifnull(?, 0)${POST_GUARDS[guard]} ` +
        "AND NOT EXISTS (SELECT 1 FROM moderation_statements s WHERE s.target_id = CAST(p.id AS TEXT) " +
        `AND s.target_kind IN ('post', 'reply') AND s.source = ? AND s.case_id IS ? AND ${LIVE_SQL}) AND ${onlyIf.sql}`,
      binds: [...ids, input.decidedBy ?? null, source, input.caseId ?? null, input.now, ...onlyIf.binds],
    }));
  }
  return chunks;
}

export interface MemberTarget { readonly userId: number; readonly kind: TargetKind; readonly id: string | number }

// A decision about an account, or about one of its things by a known id.
// chained: only if the statement right before it changed one row.
export function memberStatement(
  db: ForumDb, source: StatementSource, target: MemberTarget, input: StatementInput,
  { chained = false }: { readonly chained?: boolean } = {},
): ForumStatement {
  return insertStatement(db, source, input, {
    user: "u.id", kind: "?", id: "?",
    from: "users u WHERE u.id = ?" + (chained ? " AND changes() = 1" : ""),
    binds: [target.userId],
  }, [target.kind, String(target.id)]);
}

// Rows about to be deleted: the statement has to come BEFORE the delete.
const OWNED_ROWS = Object.freeze({
  attachments: { owner: "created_by", kind: "image" },
  gifs: { owner: "uploader_id", kind: "gif" },
  community_emoji: { owner: "uploader_id", kind: "emoji" },
  chat_messages: { owner: "user_id", kind: "lobby" },
  dm_messages: { owner: "user_id", kind: "dm" },
  dm_images: { owner: "uploader_id", kind: "image" },
  users: { owner: "id", kind: "avatar" },
} as const);
// "avatar" is the key a profile picture has in api/image-copies.ts.
const ROW_KEYS = Object.freeze({ hash: "r.hash", avatar: "'avatar:' || r.id || ':' || r.avatar_version" } as const);

export function rowStatements(
  db: ForumDb, source: StatementSource, table: keyof typeof OWNED_ROWS,
  column: "id" | "hash", values: readonly (string | number)[], input: StatementInput, status: "pending" | "approved" | null = null,
): ForumStatement[] {
  if (!values.length) return [];
  const { owner, kind } = OWNED_ROWS[table];
  // One statement whatever the length: a request can name 200 pictures, and
  // the free plan allows 50 queries per invocation.
  return [insertStatement(db, source, input, {
    user: `r.${owner}`, kind: `'${kind}'`, id: "r.id",
    from: `${table} r WHERE r.${column} IN (SELECT value FROM json_each(?)) AND r.${owner} <> ifnull(?, 0)` +
      (status ? " AND r.status = ?" : ""),
    binds: [JSON.stringify(values), input.decidedBy ?? null, ...(status ? [status] : [])],
  })];
}

// Everybody whose picture is one of these keys (a SHA-256, or
// avatar:<id>:<version>), wherever it is. One statement, five parts: D1
// refuses a sixth. `onlyIf` sees the picture as r.key.
export function pictureStatements(
  db: ForumDb, source: StatementSource, keys: readonly string[], input: StatementInput, onlyIf: ExtraCondition = { sql: "1", binds: [] },
): ForumStatement[] {
  if (!keys.length) return [];
  const list = JSON.stringify(keys);
  const tables = ["attachments", "gifs", "community_emoji", "dm_images", "users"] as const;
  const parts = tables.map((table) => {
    const { owner, kind } = OWNED_ROWS[table];
    const key = table === "users" ? ROW_KEYS.avatar : ROW_KEYS.hash;
    return `SELECT r.${owner} AS owner, '${kind}' AS kind, r.id AS id, ${key} AS key FROM ${table} r WHERE ${key} IN (SELECT value FROM json_each(?))`;
  });
  return [insertStatement(db, source, input, {
    user: "r.owner", kind: "r.kind", id: "r.id",
    from: `(${parts.join(" UNION ALL ")}) r WHERE r.owner <> ifnull(?, 0) AND ${onlyIf.sql}`,
    binds: [...tables.map(() => list), input.decidedBy ?? null, ...onlyIf.binds],
  })];
}

// ---- reversals ---------------------------------------------------------------

const REVERSE_SQL = "UPDATE moderation_statements AS s SET reversed_at = ?, reversal = ? WHERE ";

const HIDING_SOURCES = (Object.keys(STATEMENT_SOURCES) as StatementSource[])
  .filter((id) => (STATEMENT_SOURCES[id] as StatementRule).hidesPost);
const quoted = (sources: readonly StatementSource[]): string => sources.map((id) => `'${id}'`).join(", ");

// The post is public again: whoever hid it, it's over. Goes AFTER the restore.
export function reversePostStatements(db: ForumDb, postId: number, reversal: Reversal, now: number): ForumStatement {
  return db.prepare(
    `${REVERSE_SQL}s.target_id = ? AND s.target_kind IN ('post', 'reply') AND s.source IN (${quoted(HIDING_SOURCES)}) ` +
      "AND s.reversed_at IS NULL AND EXISTS (SELECT 1 FROM posts p WHERE p.id = ? AND p.visibility = 'public')",
  ).bind(now, reversal, String(postId), postId);
}

// The removal clock lets go of its posts: over for the ones that are public
// again, replaced for the ones a person just took down. Anything another
// request's clock still holds stays live. Goes AFTER the restore and BEFORE
// the holds are released.
export function settleClockPosts(db: ForumDb, holderId: number, takenDown: readonly number[], now: number): ForumStatement {
  return db.prepare(
    "UPDATE moderation_statements AS s SET reversed_at = ?1, reversal = CASE WHEN EXISTS (SELECT 1 FROM posts p " +
      "WHERE p.id = CAST(s.target_id AS INTEGER) AND p.visibility = 'public') THEN 'restored' ELSE 'replaced' END " +
      `WHERE s.target_kind IN ('post', 'reply') AND s.source IN (${quoted(HIDING_SOURCES)}) AND s.reversed_at IS NULL ` +
      "AND s.target_id IN (SELECT CAST(h.target_id AS TEXT) FROM mod_holds h WHERE h.holder_kind = 'automod' AND h.holder_id = ?2 " +
      "AND h.target_kind IN ('post', 'reply') AND h.released_at IS NULL) " +
      "AND (EXISTS (SELECT 1 FROM posts p WHERE p.id = CAST(s.target_id AS INTEGER) AND p.visibility = 'public') " +
      "OR (s.source = 'removal_clock_hide' AND (s.target_id IN (SELECT CAST(value AS TEXT) FROM json_each(?3)) " +
      "OR NOT EXISTS (SELECT 1 FROM mod_holds o WHERE o.holder_kind = 'automod' AND o.holder_id <= -1000 AND o.holder_id <> ?2 " +
      "AND o.target_kind IN ('post', 'reply') AND o.target_id = CAST(s.target_id AS INTEGER) AND o.released_at IS NULL))))",
  ).bind(now, holderId, JSON.stringify(takenDown));
}

// The same for pictures the clock stopped. "restored" goes AFTER the block is
// lifted (and skips what is still blocked); "replaced" BEFORE the rows go.
export function settleClockPictures(db: ForumDb, keys: readonly string[], reversal: "restored" | "replaced", now: number): ForumStatement {
  const listed = "(SELECT value FROM json_each(?3)" +
    (reversal === "restored" ? " WHERE value NOT IN (SELECT hash FROM revoked_attachment_hashes))" : ")");
  const ids = (kind: string, table: string, key: string) =>
    `(s.target_kind = '${kind}' AND s.target_id IN (SELECT CAST(r.id AS TEXT) FROM ${table} r WHERE ${key} IN ${listed}))`;
  return db.prepare(
    "UPDATE moderation_statements AS s SET reversed_at = ?1, reversal = ?2 WHERE s.source = 'removal_clock_hide' AND s.reversed_at IS NULL AND (" +
      [ids("image", "attachments", ROW_KEYS.hash), ids("image", "dm_images", ROW_KEYS.hash), ids("gif", "gifs", ROW_KEYS.hash),
        ids("emoji", "community_emoji", ROW_KEYS.hash), ids("avatar", "users", ROW_KEYS.avatar)].join(" OR ") + ")",
  ).bind(now, reversal, JSON.stringify(keys));
}

export const BAN_SOURCES: readonly StatementSource[] = ["ban", "case_ban", "automod_ban"];
export const LOCK_SOURCES: readonly StatementSource[] = ["thread_lock", "scheduled_lock"];

// The live statements of these sources on one target. Goes RIGHT AFTER the
// statement that lifts the restriction: it only runs when that changed a row.
export function reverseStatements(
  db: ForumDb, sources: readonly StatementSource[], kind: TargetKind, targetId: number | string, reversal: Reversal, now: number,
): ForumStatement {
  return db.prepare(
    `${REVERSE_SQL}s.target_id = ? AND s.target_kind = ? AND s.source IN (${quoted(sources)}) AND ${LIVE_SQL} AND changes() > 0`,
  ).bind(now, reversal, String(targetId), kind, now);
}

// "i understand" on a warning: the posting block it caused is over.
export function endCaseStatements(db: ForumDb, userId: number, caseId: string, now: number): ForumStatement {
  return db.prepare(
    `UPDATE moderation_statements AS s SET ends_at = ? WHERE s.user_id = ? AND s.case_id = ? AND s.target_kind = 'account' AND ${LIVE_SQL}`,
  ).bind(now, userId, caseId, now);
}

// Everything one moderation case decided; `kind` narrows it (an amended ban).
export function reverseCaseStatements(
  db: ForumDb, userId: number, caseId: string, reversal: Reversal, now: number, kind: TargetKind | null = null,
): ForumStatement {
  return db.prepare(
    `${REVERSE_SQL}s.user_id = ? AND s.case_id = ? AND ${LIVE_SQL}` + (kind ? " AND s.target_kind = ?" : ""),
  ).bind(now, reversal, userId, caseId, now, ...(kind ? [kind] : []));
}
