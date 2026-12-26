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

// v4.0 core leaf: payload shapers — the SQL select template every post read
// shares, the user/post JSON projections, username validation, socials, and
// the profile-color normalization family (pure validation/mapping — publicUser
// and publicPost call the accent normalizers, so the colors live here rather
// than in the profiles topic; core never imports a topic module). Imports only
// the roles leaf.
import { forumDb } from "./forum-db.ts";
import { addCount, pendingCount } from "./write-behind.ts";
import { NEW_MEMBER_WINDOW_SECONDS } from "../../constants.ts";
import { publicRole } from "./roles.ts";
import { ACTIVE_BAN_SQL } from "./visibility.ts";
import { earlyV2Sql } from "./accounts-v2.ts";
import { unlistedFlagSql } from "./unlisted.ts";
import { featuredLinkSql } from "./featured-link.ts";
import { hiddenProfileSql } from "./hidden-profile.ts";

const CAKEDAY_SQL = "(strftime('%Y','now') > strftime('%Y', u.created_at, 'unixepoch') AND (" +
  "strftime('%m-%d', u.created_at, 'unixepoch') = strftime('%m-%d','now') OR " +
  "(strftime('%m-%d', u.created_at, 'unixepoch') = '02-29' AND strftime('%m-%d','now') = '03-01' " +
  "AND strftime('%m-%d','now','-1 day') = '02-28')) AND NOT " + hiddenProfileSql("u.id") + ")";

export const POST_SELECT =
  "SELECT p.id, p.author_id, p.parent_id, p.body, p.visibility, p.created_at, p.last_activity_at, p.edited_at, p.board, p.view_count, p.pinned_at, " +
  "u.username AS author_username, u.avatar_mime AS author_avatar_mime, " +
  "u.avatar_updated_at AS author_avatar_updated_at, u.avatar_version AS author_avatar_version, " +
  // Flairs and profile accents ride every post (v3.0.1): feed cards show the
  // author's flair chip next to the name and the accent colors it.
  "u.flair AS author_flair, u.profile_accent AS author_accent, " +
  // Suggestion status (v3.1): resolved/declined on suggestions-board roots;
  // NULL everywhere else (replies and every other category never carry one).
  "p.suggestion_status, " +
  // Role badges (v3.1): the author's mapped role rides every post so cards
  // can chip owners/admins next to the name.
  "u.role AS author_role, " +
  // New-member chip (v5.35): a boolean computed in SQL from the author's join
  // time ("now" is SQL-computed, bind-free) — users.created_at itself never
  // leaves the server. Strictly younger than the window: exactly 7 days is not
  // new.
  "(u.created_at > CAST(strftime('%s','now') AS INTEGER) - " + NEW_MEMBER_WINDOW_SECONDS + ") AS author_is_new, " +
  // Early v2 chip (2026-12-16): upgraded from v1 before the Accounts v2
  // deadline. A bind-free boolean; the upgrade stamp never leaves the server.
  earlyV2Sql("u") + " AS author_early_v2, " +
  // Cakeday (C9): a bind-free boolean for "today (UTC) is the author's join
  // anniversary, a year or more in" (29 Feb joins count on 1 March in other
  // years, as in Discourse). Like author_is_new, the join time itself never leaves the server.
  CAKEDAY_SQL + " AS author_cakeday, " +
  // Slow mode (v5.43, migration 0069): the thread's cooldown in seconds, NULL
  // when off. A primary-key read, bind-free; who set it never leaves the desk.
  "(SELECT s.seconds FROM thread_slowmode s WHERE s.post_id = p.id) AS slow_mode_seconds, " +
  // Thread lock (v5.51, migration 0075): a primary-key EXISTS, bind-free. The
  // reason and the locker never join here (desk-only GET).
  "EXISTS (SELECT 1 FROM thread_locks l WHERE l.post_id = p.id) AS locked, " +
  // Unlisted (A2): bind-free; true only while the "unlist" module is on.
  unlistedFlagSql("p.id") + " AS unlisted, " +
  featuredLinkSql("p.id") + " AS featured_link, " +
  "(SELECT parent.body FROM posts parent WHERE parent.id = p.parent_id) AS parent_body, " +
  // Wave 40: a reaction by an actively-banned member never counts (read
  // time; an unban restores it) — the same tally SUGGESTION_SCORE_SQL sums.
  "(SELECT COUNT(*) FROM reactions r WHERE r.post_id = p.id AND r.value = 'like' AND NOT " +
  ACTIVE_BAN_SQL("r.user_id") + ") AS like_count, " +
  "(SELECT COUNT(*) FROM reactions r WHERE r.post_id = p.id AND r.value = 'dislike' AND NOT " +
  ACTIVE_BAN_SQL("r.user_id") + ") AS dislike_count, " +
  "(SELECT r.value FROM reactions r WHERE r.post_id = p.id AND r.user_id = ?) AS viewer_reaction " +
  "FROM posts p JOIN users u ON u.id = p.author_id ";

// View counting (v2.4.3, raw impressions): one view per detail read by a
// NON-author, applied server-side on the existing GET so no extra network
// request exists. Since 2026-12-26 the view is held in this isolate
// (api/core/write-behind.ts) and written with the others in one batch, so a
// reader writes no row; publicPost adds what is still held, so the count a
// page shows includes the view at once, as RETURNING used to.
export const viewCountKey = (postId: unknown): string => "view:" + String(postId);

export function countPostView(postId: number): void {
  addCount(viewCountKey(postId), (db, amount) =>
    db.prepare("UPDATE posts SET view_count = view_count + ? WHERE id = ?").bind(amount, postId));
}

type Row = Readonly<Record<string, unknown>>;
type Palette = Readonly<Record<string, string>>;

export function isValidUsername(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_]{3,24}$/.test(value);
}

// Platform keys accepted by PATCH /api/me `socials`, each with the users table
// column it persists to and the pinned per-platform handle shape (mirrors the
// migration CHECKs' 120-char ceiling; the regexes are the real gate).
export const SOCIAL_PLATFORMS = [
  { key: "youtube", column: "social_youtube", regex: /^[A-Za-z0-9._-]{1,60}$/ },
  { key: "x", column: "social_x", regex: /^[A-Za-z0-9_]{1,15}$/ },
  { key: "reddit", column: "social_reddit", regex: /^[A-Za-z0-9_-]{3,20}$/ },
  { key: "github", column: "social_github", regex: /^[A-Za-z0-9-]{1,39}$/ },
  { key: "discord", column: "social_discord", regex: /^[A-Za-z0-9._#-]{2,64}$/ },
  { key: "gitlab", column: "social_gitlab", regex: /^[A-Za-z0-9_.]{1,30}$/ },
  { key: "instagram", column: "social_instagram", regex: /^[A-Za-z0-9_.]{1,30}$/ },
  { key: "tiktok", column: "social_tiktok", regex: /^[A-Za-z0-9_.]{1,24}$/ },
  { key: "twitch", column: "social_twitch", regex: /^[A-Za-z0-9_]{1,25}$/ },
  // v5.65.0 (migration 0077). Subdomain networks (tumblr, shopify, substack)
  // follow DNS-label rules (no edge hyphen, no dots); dot-permitting path
  // networks refuse a bare "." or ".." so a handle can never be a dot segment.
  { key: "facebook", column: "social_facebook", regex: /^[A-Za-z0-9.]{5,50}$/ },
  { key: "tumblr", column: "social_tumblr", regex: /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,30}[A-Za-z0-9])?$/ },
  { key: "indiegogo", column: "social_indiegogo", regex: /^[a-z0-9-]{1,80}$/ },
  { key: "shopify", column: "social_shopify", regex: /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/ },
  { key: "substack", column: "social_substack", regex: /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/ },
  { key: "kickstarter", column: "social_kickstarter", regex: /^[A-Za-z0-9_-]{1,40}$/ },
  { key: "cameo", column: "social_cameo", regex: /^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,40}$/ },
  { key: "linktree", column: "social_linktree", regex: /^(?!\.{1,2}$)[A-Za-z0-9_.]{1,30}$/ },
  { key: "beacons", column: "social_beacons", regex: /^(?!\.{1,2}$)[A-Za-z0-9_.]{1,30}$/ },
  { key: "soundcloud", column: "social_soundcloud", regex: /^[a-z0-9_-]{3,25}$/ },
  { key: "spotify", column: "social_spotify", regex: /^[A-Za-z0-9]{22}$/ },
  // Payment-link networks: links only, the forum never handles payments.
  { key: "patreon", column: "social_patreon", regex: /^[A-Za-z0-9_-]{1,64}$/ },
  { key: "kofi", column: "social_kofi", regex: /^[A-Za-z0-9_]{1,40}$/ },
  { key: "buymeacoffee", column: "social_buymeacoffee", regex: /^[A-Za-z0-9_]{1,50}$/ },
  { key: "paypal", column: "social_paypal", regex: /^[A-Za-z0-9]{1,20}$/ },
  // Cash App: the cashtag WITHOUT its "$" (normalizeSocialHandle strips one).
  { key: "cashapp", column: "social_cashapp", regex: /^[A-Za-z][A-Za-z0-9_-]{0,19}$/ },
  { key: "venmo", column: "social_venmo", regex: /^[A-Za-z0-9_-]{5,30}$/ },
  { key: "polytoria", column: "polytoria_username", regex: /^[A-Za-z0-9_]{1,24}$/ },
];

// One input normalization before validation: a pasted cashtag keeps its
// leading "$"; exactly one is dropped (the stored value is the bare tag).
export function normalizeSocialHandle(key: string, value: unknown): unknown {
  if (key === "cashapp" && typeof value === "string" && value.startsWith("$")) return value.slice(1);
  return value;
}

export const SOCIAL_SELECT_COLUMNS =
  SOCIAL_PLATFORMS.map((platform) => platform.column).join(", ") + ", ";

// Sparse socials map for read responses: only platforms holding a non-empty
// handle are present. Rows from SQL predating the social columns (e.g. the
// search projection) normalize to the empty map.
export function socialsFromRow(row: Row): Record<string, string> {
  const socials: Record<string, string> = {};
  for (const platform of SOCIAL_PLATFORMS) {
    const value = row[platform.column];
    if (typeof value === "string" && value.length > 0) socials[platform.key] = value;
  }
  return socials;
}

// One full users projection shared by the key lookups — same column list both
// paths, so publicUser shapes identically whichever way the row was found.
const USER_ROW_SELECT =
  "SELECT id, username, username_key, password_salt, password_hash, password_version, role, bio, profile_accent, banner_color, banner_text, flair, pending_css, approved_css, " +
  SOCIAL_SELECT_COLUMNS +
  "avatar_status, avatar_mime, avatar_updated_at, avatar_version " +
  "FROM users";

export async function userByUsernameKey(env: Pick<Env, "FORUM_DB">, key: string): Promise<Record<string, unknown> | null> {
  return forumDb(env).prepare(USER_ROW_SELECT + " WHERE username_key = ? LIMIT 1").bind(key).first();
}

export async function userById(env: Pick<Env, "FORUM_DB">, id: unknown): Promise<Record<string, unknown> | null> {
  return forumDb(env).prepare(USER_ROW_SELECT + " WHERE id = ? LIMIT 1").bind(Number(id)).first();
}

// Profile colors (any hex, v3.0.2): members pick any #rrggbb. The stored
// value is ALWAYS a validated lowercase hex — the strict regex is the whole
// security story (a matched value cannot carry CSS or markup), so clients
// apply it as a CSS custom property WRITE (element.style.setProperty, a
// CSSOM assignment — not an inline style string) and the CSP stays pure.
// The old whitelisted palette keys survive as legacy: still accepted on
// write (converted to their hex) and normalized on read, so existing
// profiles keep their colors untouched. Banner key values mirror the old
// per-key CSS (the banner variants, e.g. darker gold for white text).
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export function isValidHexColor(value: unknown): value is string {
  return typeof value === "string" && HEX_COLOR_PATTERN.test(value);
}

export const PROFILE_BANNER_COLORS: Palette = {
  "": "",
  green: "#397357",
  rust: "#b05334",
  gold: "#8d690f",
  slate: "#4a5a70",
  plum: "#7c5480",
};

export const PROFILE_ACCENTS: Palette = {
  "": "",
  forest: "#3f8a63",
  coral: "#d05f4c",
  gold: "#d9a627",
  sky: "#4d8fc4",
  violet: "#8b6cc4",
  rose: "#c95f86",
  teal: "#3d9aa0",
};

// Write-side: "" clears, a legacy palette key converts to its hex, anything
// else must be #rrggbb (lowercased for storage). Returns null to REJECT.
export function normalizeProfileColorInput(value: unknown, palette: Palette): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return "";
  if (Object.prototype.hasOwnProperty.call(palette, raw)) return palette[raw] ?? null;
  return isValidHexColor(raw) ? raw.toLowerCase() : null;
}

// Read-side: stored hex passes through lowercased, a legacy key maps to its
// hex, and anything else (pre-migration junk) normalizes to "".
export function normalizeProfileColor(value: unknown, palette: Palette): string {
  const raw = typeof value === "string" ? value : "";
  if (!raw) return "";
  if (Object.prototype.hasOwnProperty.call(palette, raw)) return palette[raw] || "";
  return isValidHexColor(raw) ? raw.toLowerCase() : "";
}

export function normalizeProfileAccent(value: unknown): string {
  return normalizeProfileColor(value, PROFILE_ACCENTS);
}

export function normalizeBannerColor(value: unknown): string {
  return normalizeProfileColor(value, PROFILE_BANNER_COLORS);
}

export function publicUser(row: Row) {
  return {
    id: Number(row.id),
    username: row.username,
    role: typeof row.role === "string" ? publicRole(row.role) : null,
    bio: row.bio || "",
    socials: socialsFromRow(row),
    polytoriaUsername: row.polytoria_username || null,
    // Profile theme accent (any hex, v3.0.2): normalized server-side to a
    // #rrggbb hex (legacy palette keys map through); "" = none. Pre-migration
    // projections normalize to "".
    profileAccent: normalizeProfileAccent(row.profile_accent === undefined ? "" : row.profile_accent),
    // Rows from SQL that predates avatar moderation (e.g. search projections)
    // omit the column; normalize it to the never-uploaded shape.
    avatarStatus: row.avatar_status || null,
    avatarUrl: row.avatar_mime ? "/api/avatars/" + row.id + "?v=" + row.avatar_version : null,
  };
}

// publicLevel (optional, JSON-only annotation — never touches SQL or binds):
// 0 = root post, 1 = level-1 reply, 2 = level-2 reply. Routes that know each
// row's depth pass it in; when omitted the field is left off so clients fall
// back to their conservative (non-reply) handling.
export function publicPost(row: Row, publicLevel?: unknown) {
  const post = {
    id: Number(row.id),
    body: row.body,
    visibility: row.visibility,
    // Board (v2.4.1): serialized for every post (general or suggestions);
    // rows from pre-migration projections normalize to the "general" shape.
    board: row.board || "general",
    // Suggestion status (v3.1): 'resolved'/'declined' on suggestions-board
    // roots, null otherwise (display-only chip; staff flip it through
    // POST /api/posts/:id/suggestion-status).
    suggestionStatus: row.suggestion_status || null,
    // View counter (v2.4.3, migration 0009): raw impressions, display-only.
    // Plus the views this isolate holds and hasn't written yet, so the
    // payload never reads stale by the views it just counted.
    viewCount: Number(row.view_count || 0) + pendingCount(viewCountKey(row.id)),
    createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
    lastActivityAt: row.last_activity_at === null || row.last_activity_at === undefined
      ? null
      : new Date(Number(row.last_activity_at) * 1000).toISOString(),
    // edited_at (migration 0005) rides POST_SELECT, so every serialized post
    // carries it: null until the author's first edit, then the epoch-seconds
    // stamp the edit route wrote. Same ISO-shape convention as createdAt.
    editedAt: row.edited_at === null || row.edited_at === undefined
      ? null
      : new Date(Number(row.edited_at) * 1000).toISOString(),
    author: {
      id: Number(row.author_id),
      username: row.author_username,
      // Flair chip + accent on cards (any hex, v3.0.2): the accent is
      // normalized to #rrggbb here — the client writes it as a CSS custom
      // property, never a class string.
      flair: row.author_flair || null,
      profileAccent: normalizeProfileAccent(row.author_accent === undefined ? "" : row.author_accent) || null,
      // Role badges (v3.1): the mapped public role ('owner'/'admin'), null
      // for members so the badge only appears for staff.
      role: typeof row.author_role === "string" && row.author_role ? publicRole(row.author_role) : null,
      // New-member chip (v5.35): true for an account younger than 7 days;
      // projections without the column read false.
      isNew: Number(row.author_is_new) === 1,
      // Cakeday chip (C9): painted only while discourse-cakeday is on.
      cakeday: Number(row.author_cakeday) === 1,
      // Early v2 chip (2026-12-16): false on projections without the column.
      earlyV2: Number(row.author_early_v2) === 1,
      avatarUrl: row.author_avatar_mime
        ? "/api/avatars/" + row.author_id + "?v=" + row.author_avatar_version
        : null,
    },
    parent: row.parent_id ? { id: Number(row.parent_id), body: row.parent_body || "" } : null,
    likeCount: Number(row.like_count || 0),
    dislikeCount: Number(row.dislike_count || 0),
    viewerReaction: row.viewer_reaction || null,
    // Slow mode (v5.43): seconds between a member's replies, null when off.
    slowModeSeconds: Number(row.slow_mode_seconds) > 0 ? Number(row.slow_mode_seconds) : null,
    // Thread lock (v5.51): true while staff hold the thread closed; false on
    // every reply row and on projections without the column.
    locked: Number(row.locked) === 1,
    // Unlisted (A2): false on replies' own rows and older projections.
    unlisted: Number(row.unlisted) === 1,
    // Link posts (A11): the stored link while the module is on, else null.
    featuredLink: typeof row.featured_link === "string" && row.featured_link ? row.featured_link : null,
    // Pinning (C5): the stamp (epoch seconds) as ISO, null never-pinned. Rows
    // from pre-migration projections normalize to null like editedAt.
    pinnedAt: row.pinned_at === null || row.pinned_at === undefined || Number(row.pinned_at) === 0
      ? null
      : new Date(Number(row.pinned_at) * 1000).toISOString(),
  };
  return publicLevel !== undefined ? { ...post, publicLevel } : post;
}

export async function postById(
  env: Pick<Env, "FORUM_DB">, postId: unknown, viewerId: unknown,
): Promise<Record<string, unknown> | null> {
  const row = await forumDb(env).prepare(POST_SELECT + "WHERE p.id = ? LIMIT 1")
    .bind(viewerId || -1, postId).first();
  return row || null;
}
