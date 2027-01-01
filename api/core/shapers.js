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

// Payload shapers: the SQL select every post read shares, the user and post
// JSON shapes, username checks, socials and profile colors. Pure mapping and
// validation; no route logic.
import { db } from "./db.js";
import { NEW_MEMBER_WINDOW_SECONDS } from "./config.js";
import { earlyV2Sql } from "./accounts-v2.js";
import { featuredLinkSql, hiddenProfileSql, unlistedFlagSql } from "./post-flags.js";
import { publicRole } from "./roles.js";
import { ACTIVE_BAN_SQL } from "./visibility.js";
import { addCount, pendingCount } from "./write-behind.js";

// Today (UTC) is the member's join anniversary, a year or more in. 29 Feb
// joins count on 1 March in other years, as in Discourse. Hidden profiles
// never show it.
const CAKEDAY_SQL = "(strftime('%Y','now') > strftime('%Y', u.created_at, 'unixepoch') AND (" +
  "strftime('%m-%d', u.created_at, 'unixepoch') = strftime('%m-%d','now') OR " +
  "(strftime('%m-%d', u.created_at, 'unixepoch') = '02-29' AND strftime('%m-%d','now') = '03-01' " +
  "AND strftime('%m-%d','now','-1 day') = '02-28')) AND NOT " + hiddenProfileSql("u.id") + ")";

const reactionCountSql = (value) =>
  `(SELECT COUNT(*) FROM reactions r WHERE r.post_id = p.id AND r.value = '${value}' AND NOT ${ACTIVE_BAN_SQL("r.user_id")})`;

/** For a query with the author as u. Strictly younger than the window: exactly 7 days isn't new. */
export const AUTHOR_IS_NEW_SQL =
  `(u.created_at > CAST(strftime('%s','now') AS INTEGER) - ${NEW_MEMBER_WINDOW_SECONDS}) AS author_is_new`;

/** What a post shows of its author, for a query with them as u. */
export const AUTHOR_COLUMNS_SQL = [
  "u.username AS author_username, u.avatar_mime AS author_avatar_mime",
  "u.avatar_updated_at AS author_avatar_updated_at, u.avatar_version AS author_avatar_version",
  "u.flair AS author_flair, u.profile_accent AS author_accent",
  "u.role AS author_role",
  AUTHOR_IS_NEW_SQL,
  `${earlyV2Sql("u")} AS author_early_v2`,
  `${CAKEDAY_SQL} AS author_cakeday`,
].join(", ");

// Binds one value: the viewer's id (or -1) for viewer_reaction. Everything
// else is bind-free; join times and upgrade stamps never leave the server,
// only the booleans worked out from them.
// pinSql swaps in the pin as this viewer sees it (api/core/pins.js).
export const postSelect = (pinSql = "p.pinned_at") => [
  "SELECT p.id, p.author_id, p.parent_id, p.body, p.visibility, p.created_at, p.last_activity_at, p.edited_at, p.board, p.view_count",
  `${pinSql} AS pinned_at`,
  AUTHOR_COLUMNS_SQL,
  "p.suggestion_status",
  "(SELECT s.seconds FROM thread_slowmode s WHERE s.post_id = p.id) AS slow_mode_seconds",
  "EXISTS (SELECT 1 FROM thread_locks l WHERE l.post_id = p.id) AS locked",
  `${unlistedFlagSql("p.id")} AS unlisted`,
  `${featuredLinkSql("p.id")} AS featured_link`,
  "(SELECT parent.body FROM posts parent WHERE parent.id = p.parent_id) AS parent_body",
  // A reaction by an actively banned member never counts (an unban restores it).
  `${reactionCountSql("like")} AS like_count`,
  `${reactionCountSql("dislike")} AS dislike_count`,
  "(SELECT r.value FROM reactions r WHERE r.post_id = p.id AND r.user_id = ?) AS viewer_reaction ",
].join(", ") + "FROM posts p JOIN users u ON u.id = p.author_id ";
export const POST_SELECT = postSelect();

const viewCountKey = (postId) => "view:" + Number(postId);

/** One view: a post opened by someone other than its author. Saved within about a minute. */
export function countPostView(postId) {
  addCount(viewCountKey(postId), (database, amount) =>
    database.prepare("UPDATE posts SET view_count = view_count + ? WHERE id = ?").bind(amount, Number(postId)));
}

export function isValidUsername(value) {
  return typeof value === "string" && /^[A-Za-z0-9_]{3,24}$/.test(value);
}

// Platforms PATCH /api/me `socials` takes, each with its users column and
// handle shape (the regexes are the real gate; the migration CHECKs cap at
// 120 characters). Subdomain networks follow DNS-label rules; networks that
// allow dots refuse a bare "." or ".." so a handle is never a dot segment.
// Payment-link networks are links only; the forum never handles payments.
const social = (key, regex, column = "social_" + key) => Object.freeze({ key, column, regex });
export const SOCIAL_PLATFORMS = Object.freeze([
  social("youtube", /^[A-Za-z0-9._-]{1,60}$/),
  social("x", /^[A-Za-z0-9_]{1,15}$/),
  social("reddit", /^[A-Za-z0-9_-]{3,20}$/),
  social("github", /^[A-Za-z0-9-]{1,39}$/),
  social("discord", /^[A-Za-z0-9._#-]{2,64}$/),
  social("gitlab", /^[A-Za-z0-9_.]{1,30}$/),
  social("instagram", /^[A-Za-z0-9_.]{1,30}$/),
  social("tiktok", /^[A-Za-z0-9_.]{1,24}$/),
  social("twitch", /^[A-Za-z0-9_]{1,25}$/),
  social("facebook", /^[A-Za-z0-9.]{5,50}$/),
  social("tumblr", /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,30}[A-Za-z0-9])?$/),
  social("indiegogo", /^[a-z0-9-]{1,80}$/),
  social("shopify", /^[a-z0-9][a-z0-9-]{1,58}[a-z0-9]$/),
  social("substack", /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/),
  social("kickstarter", /^[A-Za-z0-9_-]{1,40}$/),
  social("cameo", /^(?!\.{1,2}$)[A-Za-z0-9_.-]{1,40}$/),
  social("linktree", /^(?!\.{1,2}$)[A-Za-z0-9_.]{1,30}$/),
  social("beacons", /^(?!\.{1,2}$)[A-Za-z0-9_.]{1,30}$/),
  social("soundcloud", /^[a-z0-9_-]{3,25}$/),
  social("spotify", /^[A-Za-z0-9]{22}$/),
  social("patreon", /^[A-Za-z0-9_-]{1,64}$/),
  social("kofi", /^[A-Za-z0-9_]{1,40}$/),
  social("buymeacoffee", /^[A-Za-z0-9_]{1,50}$/),
  social("paypal", /^[A-Za-z0-9]{1,20}$/),
  // The cashtag WITHOUT its "$" (normalizeSocialHandle drops one).
  social("cashapp", /^[A-Za-z][A-Za-z0-9_-]{0,19}$/),
  social("venmo", /^[A-Za-z0-9_-]{5,30}$/),
  social("polytoria", /^[A-Za-z0-9_]{1,24}$/, "polytoria_username"),
]);

/** A pasted cashtag keeps its "$"; exactly one is dropped. */
export function normalizeSocialHandle(key, value) {
  return key === "cashapp" && typeof value === "string" && value.startsWith("$") ? value.slice(1) : value;
}

export const SOCIAL_SELECT_COLUMNS = SOCIAL_PLATFORMS.map((platform) => platform.column).join(", ") + ", ";

/** Only platforms holding a non-empty handle; rows without the columns give {}. */
export function socialsFromRow(row) {
  const socials = {};
  for (const platform of SOCIAL_PLATFORMS) {
    const value = row[platform.column];
    if (typeof value === "string" && value.length > 0) socials[platform.key] = value;
  }
  return socials;
}

const USER_ROW_SELECT =
  "SELECT id, username, username_key, password_salt, password_hash, password_version, role, bio, profile_accent, " +
  "banner_color, banner_text, flair, pending_css, approved_css, " + SOCIAL_SELECT_COLUMNS +
  "avatar_status, avatar_mime, avatar_updated_at, avatar_version FROM users";

export function userByUsernameKey(env, key) {
  return db(env).prepare(USER_ROW_SELECT + " WHERE username_key = ? LIMIT 1").bind(key).first();
}

export function userById(env, id) {
  return db(env).prepare(USER_ROW_SELECT + " WHERE id = ? LIMIT 1").bind(Number(id)).first();
}

// Profile colors: any #rrggbb. The stored value is always a checked lowercase
// hex, and that strict check is the whole security story (a matching value
// can't carry CSS or markup); clients write it with style.setProperty. The
// old palette keys are still accepted on write and mapped on read, so older
// profiles keep their colors.
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export function isValidHexColor(value) {
  return typeof value === "string" && HEX_COLOR_PATTERN.test(value);
}

export const PROFILE_BANNER_COLORS = Object.freeze({
  "": "", green: "#397357", rust: "#b05334", gold: "#8d690f", slate: "#4a5a70", plum: "#7c5480",
});

export const PROFILE_ACCENTS = Object.freeze({
  "": "", forest: "#3f8a63", coral: "#d05f4c", gold: "#d9a627", sky: "#4d8fc4", violet: "#8b6cc4", rose: "#c95f86", teal: "#3d9aa0",
});

/** Write side: "" clears, a palette key maps to its hex, else #rrggbb. null rejects. */
export function normalizeProfileColorInput(value, palette) {
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return "";
  if (Object.hasOwn(palette, raw)) return palette[raw];
  return isValidHexColor(raw) ? raw.toLowerCase() : null;
}

/** Read side: hex passes lowercased, a palette key maps, anything else is "". */
export function normalizeProfileColor(value, palette) {
  const raw = typeof value === "string" ? value : "";
  if (!raw) return "";
  if (Object.hasOwn(palette, raw)) return palette[raw];
  return isValidHexColor(raw) ? raw.toLowerCase() : "";
}

export const normalizeProfileAccent = (value) => normalizeProfileColor(value, PROFILE_ACCENTS);
export const normalizeBannerColor = (value) => normalizeProfileColor(value, PROFILE_BANNER_COLORS);

const isoOrNull = (seconds) => (seconds === null || seconds === undefined ? null : new Date(Number(seconds) * 1000).toISOString());
const avatarUrl = (id, mime, version) => (mime ? `/api/avatars/${id}?v=${version}` : null);

export function publicUser(row) {
  return {
    id: Number(row.id),
    username: row.username,
    role: typeof row.role === "string" ? publicRole(row.role) : null,
    bio: row.bio || "",
    socials: socialsFromRow(row),
    polytoriaUsername: row.polytoria_username || null,
    profileAccent: normalizeProfileAccent(row.profile_accent ?? ""),
    // Projections without avatar moderation read as never uploaded.
    avatarStatus: row.avatar_status || null,
    avatarUrl: avatarUrl(row.id, row.avatar_mime, row.avatar_version),
  };
}

function publicAuthor(row) {
  return {
    id: Number(row.author_id),
    username: row.author_username,
    flair: row.author_flair || null,
    profileAccent: normalizeProfileAccent(row.author_accent ?? "") || null,
    // The public role for staff, null for members so only staff get a badge.
    role: typeof row.author_role === "string" && row.author_role ? publicRole(row.author_role) : null,
    isNew: Number(row.author_is_new) === 1,
    cakeday: Number(row.author_cakeday) === 1,
    earlyV2: Number(row.author_early_v2) === 1,
    avatarUrl: avatarUrl(row.author_id, row.author_avatar_mime, row.author_avatar_version),
  };
}

/**
 * publicLevel (optional, JSON only): 0 root, 1 reply, 2 reply to a reply.
 * Left off when the route doesn't know, so clients fall back safely.
 */
export function publicPost(row, publicLevel) {
  const post = {
    id: Number(row.id),
    body: row.body,
    visibility: row.visibility,
    board: row.board || "general",
    suggestionStatus: row.suggestion_status || null,
    viewCount: Number(row.view_count || 0) + pendingCount(viewCountKey(row.id)),
    createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
    lastActivityAt: isoOrNull(row.last_activity_at),
    editedAt: isoOrNull(row.edited_at),
    author: publicAuthor(row),
    parent: row.parent_id ? { id: Number(row.parent_id), body: row.parent_body || "" } : null,
    likeCount: Number(row.like_count || 0),
    dislikeCount: Number(row.dislike_count || 0),
    viewerReaction: row.viewer_reaction || null,
    slowModeSeconds: Number(row.slow_mode_seconds) > 0 ? Number(row.slow_mode_seconds) : null,
    locked: Number(row.locked) === 1,
    unlisted: Number(row.unlisted) === 1,
    featuredLink: typeof row.featured_link === "string" && row.featured_link ? row.featured_link : null,
    pinnedAt: Number(row.pinned_at) ? isoOrNull(row.pinned_at) : null,
  };
  return publicLevel === undefined ? post : { ...post, publicLevel };
}

export async function postById(env, postId, viewerId) {
  return (await db(env).prepare(POST_SELECT + "WHERE p.id = ? LIMIT 1").bind(viewerId || -1, postId).first()) || null;
}
