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

// Member profiles: the public page, its recent posts, and the member's own
// edits to it (bio, socials, colours, banner text, flair, header style).
import { assertNoUnackedWarning, assertNotBanned, assertNotSilenced, readSession, requireUser } from "./core/auth.js";
import { earlyV2Sql } from "./core/accounts-v2.js";
import { recordProfileEdit } from "./core/automod-gate.js";
import { blockPairExists } from "./core/blocks.js";
import { NEW_MEMBER_WINDOW_SECONDS } from "./core/config.js";
import { db, nowSeconds } from "./core/db.js";
import { HttpError } from "./core/errors.js";
import { json, rateLimit, readJson, requireRowChanged } from "./core/http.js";
import { assertNotKidAccount } from "./core/kid-limits.js";
import { isAgeHeld } from "./core/member-facts.js";
import { hiddenAuthors } from "./core/post-cards.js";
import { profileHiddenFrom, unlistedFilterSql } from "./core/post-flags.js";
import { requireProfileWriter } from "./core/profile-write.js";
import { isStaffViewer, publicRole } from "./core/roles.js";
import {
  normalizeBannerColor, normalizeProfileAccent, normalizeProfileColorInput, normalizeSocialHandle,
  PROFILE_ACCENTS, PROFILE_BANNER_COLORS, SOCIAL_PLATFORMS, socialsFromRow, userByUsernameKey,
} from "./core/shapers.js";
import { normalizeBodyText } from "./core/text.js";
import { banFilterSql, publicChainSql } from "./core/visibility.js";
import { asleepById, asleepByName, packedThreadsBy } from "./packed/members.js";
import { isPackedMemberId } from "./packed/store.js";
import { applyWordFilter, containsFilteredWord, normalizeUsernameForFilter } from "./filter.js";
import { deskFilterWords, filterWords } from "./filterstore.js";
import { scopeProfileCss } from "./profile-css.js";
import { readPinnedThread } from "./profile-pin.js";
import { readPronouns } from "./pronouns.js";
import { readStatus } from "./user-status.js";
import { PROFILE_HEADER_STYLES } from "../public/js/shared/profile-header.js";

// A 10,000-character bio doesn't fit the usual JSON cap.
const PROFILE_JSON_BYTES = 64 * 1024;
const BIO_MAX = 10000;
const BANNER_TEXT_MAX = 80;
const FLAIR_MAX = 32;
export const PROFILE_THREADS_LIMIT = 5;
const NO_MEMBER = "couldn't find that member.";

const avatarOf = (user) => (user.avatar_mime ? `/api/avatars/${user.id}?v=${user.avatar_version}` : null);
const iso = (seconds) => new Date(Number(seconds) * 1000).toISOString();

const blockedFrom = async (env, viewer, userId) =>
  Boolean(viewer && !isStaffViewer(viewer) && Number(viewer.id) !== userId && (await blockPairExists(env, viewer.id, userId)));

// ---- reading ---------------------------------------------------------------

// Staff and the member count every post; everyone else counts only what a
// guest could open, so a hidden post never shows through a number.
function readProfileFacts(env, userId, countAll) {
  const publicOnly = countAll ? "" : " AND " + publicChainSql("pp");
  return db(env).prepare(
    `SELECT (SELECT COUNT(*) FROM posts pp WHERE pp.author_id = u.id AND pp.parent_id IS NULL${publicOnly}) AS posts_count, ` +
      `(SELECT COUNT(*) FROM posts pp WHERE pp.author_id = u.id AND pp.parent_id IS NOT NULL${publicOnly}) AS replies_count, ` +
      `u.created_at AS joined_at, ${earlyV2Sql("u")} AS early_v2 FROM users u WHERE u.id = ? LIMIT 1`,
  ).bind(userId).first();
}

const readActiveBan = (env, userId) => db(env).prepare(
  "SELECT reason, expires_at FROM bans WHERE user_id = ? AND revoked_at IS NULL " +
    "AND (expires_at IS NULL OR expires_at > ?) ORDER BY id DESC LIMIT 1",
).bind(userId, nowSeconds()).first();

/** The stored header style, or "" for none. */
export async function readProfileHeader(database, userId) {
  const row = await database.prepare("SELECT header_style FROM profile_header_styles WHERE user_id = ? LIMIT 1").bind(Number(userId)).first();
  return row && PROFILE_HEADER_STYLES.includes(row.header_style) ? row.header_style : "";
}

// A block, either way round, shows an empty "unavailable" profile.
const blockedProfile = (user) => ({
  unavailable: true, id: Number(user.id), username: user.username, bio: "", socials: {},
  profileAccent: "", bannerColor: "", postsCount: 0, repliesCount: 0,
});

const hiddenProfile = (user) => ({
  hidden: true, id: Number(user.id), username: user.username, role: publicRole(user.role), avatarUrl: avatarOf(user),
});

async function fullProfile(env, user, viewer) {
  const userId = Number(user.id);
  const staff = isStaffViewer(viewer);
  const own = Boolean(viewer && Number(viewer.id) === userId);
  const [facts, ban, pronouns, pinnedThread, status, profileHeader, ageHold] = await Promise.all([
    readProfileFacts(env, userId, staff || own),
    readActiveBan(env, userId),
    readPronouns(db(env), userId),
    readPinnedThread(env, userId),
    readStatus(env, userId),
    readProfileHeader(db(env), userId),
    viewer?.role === "owner" ? isAgeHeld(db(env), userId) : false,
  ]);
  // Masked on every read, so a word added to the filter later is covered too.
  const masked = (text) => applyWordFilter(text || "", filterWords(env)) || "";
  return {
    id: userId,
    username: user.username,
    role: publicRole(user.role),
    postsCount: Number(facts?.posts_count || 0),
    repliesCount: Number(facts?.replies_count || 0),
    earlyV2: Number(facts?.early_v2) === 1,
    isNew: Number(facts?.joined_at ?? 0) > nowSeconds() - NEW_MEMBER_WINDOW_SECONDS,
    joinedAt: facts?.joined_at ? iso(facts.joined_at) : null,
    profileAccent: normalizeProfileAccent(user.profile_accent),
    bannerColor: normalizeBannerColor(user.banner_color),
    bannerText: masked(user.banner_text),
    flair: masked(user.flair),
    customCss: scopeProfileCss(user.approved_css || ""),
    // The member's own editor gets their raw sheet back, waiting or approved.
    ...(own ? { customCssRaw: String(user.pending_css ?? user.approved_css ?? "") } : {}),
    // A banned member's bio hides from everyone but staff and the member while
    // the ban lasts (owner decision 2026-12-31); an unban brings it back.
    bio: (ban && !staff && !own) ? "" : (user.bio || ""),
    pronouns: masked(pronouns),
    pinnedThread,
    status,
    profileHeader,
    socials: socialsFromRow(user),
    polytoriaUsername: user.polytoria_username || null,
    avatarUrl: avatarOf(user),
    // Everyone sees that a ban is on and when it ends; only staff see why.
    banned: Boolean(ban),
    banExpiresAt: ban && ban.expires_at !== null && ban.expires_at !== undefined ? Number(ban.expires_at) : null,
    ...(staff && ban ? { banReason: ban.reason || null } : {}),
    ...(ageHold ? { ageHold: true } : {}),
  };
}

// An old member who was never here yet (api/packed): what fullProfile says of
// an account nobody touched. The old forum's count doesn't tell posts from
// replies. Nobody blocked or banned is ever here, because both wake a member.
const asleepProfile = ({ id, name, joined, posts }) => ({
  id, username: name, role: publicRole("member"), postsCount: posts, repliesCount: 0, earlyV2: false,
  isNew: joined > nowSeconds() - NEW_MEMBER_WINDOW_SECONDS, joinedAt: iso(joined), profileAccent: "", bannerColor: "", bannerText: "", flair: "", customCss: "",
  bio: "", pronouns: "", pinnedThread: null, status: null, profileHeader: "", socials: socialsFromRow({}), polytoriaUsername: null, avatarUrl: null,
  banned: false, banExpiresAt: null,
});

async function readProfile(request, env, encodedName) {
  let username;
  try {
    username = decodeURIComponent(encodedName);
  } catch {
    throw new HttpError(404, NO_MEMBER);
  }
  const user = await userByUsernameKey(env, username.toLowerCase());
  if (!user) {
    const asleep = await asleepByName(env, username);
    if (!asleep) throw new HttpError(404, NO_MEMBER);
    return json(asleepProfile(asleep));
  }
  const viewer = (await readSession(request, env))?.user ?? null;
  if (await blockedFrom(env, viewer, Number(user.id))) return json(blockedProfile(user));
  if (await profileHiddenFrom(env, viewer, user.id)) return json(hiddenProfile(user));
  return json(await fullProfile(env, user, viewer));
}

const threadRow = ({ id, body, board, created_at: createdAt }) => ({ id: Number(id), body: String(body ?? ""), board: board || "general", createdAt: iso(createdAt) });

/** The ones that are still in the pack of an old forum. While the member is banned there are none, for staff too. */
const packedRows = async (env, authorId) => (await isPackedMemberId(env, authorId)
  ? (await packedThreadsBy(env, authorId, PROFILE_THREADS_LIMIT, (await hiddenAuthors(env, null)).all)).map(({ at, ...card }) => threadRow({ ...card, created_at: at })) : []);

// The newest posts on a profile: public ones only, for staff and the member
// too, and none while the member is banned.
async function readProfileThreads(request, env, authorId) {
  const member = await db(env).prepare("SELECT id FROM users WHERE id = ? LIMIT 1").bind(authorId).first();
  if (!member) {
    const asleep = await asleepById(env, authorId);
    if (!asleep) throw new HttpError(404, NO_MEMBER);
    return json({ threads: await packedRows(env, authorId), postsCount: asleep.posts });
  }
  const viewer = (await readSession(request, env))?.user ?? null;
  if (await blockedFrom(env, viewer, authorId)) throw new HttpError(403, "those posts aren't available.");
  if (await profileHiddenFrom(env, viewer, authorId)) return json({ threads: [] });
  const { results } = await db(env).prepare(
    "SELECT p.id, p.body, p.board, p.created_at FROM posts p WHERE p.author_id = ? AND p.parent_id IS NULL AND p.visibility = 'public' AND " +
      `${banFilterSql("p")}${unlistedFilterSql("p.id", viewer)} ORDER BY p.id DESC LIMIT ${PROFILE_THREADS_LIMIT}`,
  ).bind(authorId).all();
  const threads = [...(results || []).map(threadRow), ...await packedRows(env, authorId)];
  return json({ threads: threads.sort((a, b) => b.id - a.id).slice(0, PROFILE_THREADS_LIMIT) });
}

// ---- editing ---------------------------------------------------------------

const refuse = (message) => { throw new HttpError(400, message); };

function parseBio(env, value) {
  const bio = typeof value === "string" ? normalizeBodyText(value).trim() : null;
  if (bio === null || bio.length > BIO_MAX) refuse(`your bio can be ${BIO_MAX} characters max.`);
  // The mask keeps the length, so a masked bio still fits.
  return applyWordFilter(bio, filterWords(env));
}

const shortText = (maximum, message) => (env, value) => {
  if (typeof value !== "string" || value.trim().length > maximum) refuse(message);
  return applyWordFilter(value.trim(), filterWords(env));
};

const color = (palette, message) => (env, value) => normalizeProfileColorInput(value, palette) ?? refuse(message);

// A handle is a name, like a username: refused, never masked.
function parseSocial(env, key, raw) {
  const platform = SOCIAL_PLATFORMS.find((candidate) => candidate.key === key);
  if (!platform) refuse("that social platform isn't supported.");
  const value = normalizeSocialHandle(key, raw);
  if (value === null || value === "") return { platform, value: null };
  if (typeof value !== "string" || !platform.regex.test(value)) refuse(`enter a valid ${key} name.`);
  if (applyWordFilter(value, filterWords(env)) !== value || containsFilteredWord(normalizeUsernameForFilter(value), deskFilterWords(env))) {
    refuse(`that ${key} name can't be used here.`);
  }
  return { platform, value };
}

function parseSocials(env, value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) refuse("the socials value must be an object.");
  return Object.entries(value).map(([key, raw]) => parseSocial(env, key, raw));
}

// `forKids`: kid accounts may change it (colours only).
const FIELDS = Object.freeze([
  { key: "bio", column: "bio", parse: parseBio },
  { key: "profileAccent", column: "profile_accent", forKids: true, parse: color(PROFILE_ACCENTS, "pick a profile color like #4d8fc4, or leave it blank to clear.") },
  { key: "bannerColor", column: "banner_color", forKids: true, parse: color(PROFILE_BANNER_COLORS, "pick a banner color like #4d8fc4, or leave it blank to clear.") },
  { key: "bannerText", column: "banner_text", parse: shortText(BANNER_TEXT_MAX, `banner text can be ${BANNER_TEXT_MAX} characters max.`) },
  { key: "flair", column: "flair", parse: shortText(FLAIR_MAX, `flairs can be ${FLAIR_MAX} characters max.`) },
]);

async function updateProfile(request, env) {
  const { user } = await requireUser(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write", String(user.id));
  await assertNoUnackedWarning(env, user.id);
  await assertNotSilenced(env, user.id); // others read a bio, like a post
  const body = await readJson(request, PROFILE_JSON_BYTES);
  const sent = FIELDS.filter((field) => body[field.key] !== undefined);
  const hasSocials = body.socials !== undefined;
  if (!hasSocials && !sent.length) refuse("provide a bio, socials, accent, banner, or flair value to update.");
  if (hasSocials || sent.some((field) => !field.forKids)) await assertNotKidAccount(env, user.id);
  const saved = sent.map((field) => ({ ...field, value: field.parse(env, body[field.key]) }));
  const socials = hasSocials ? parseSocials(env, body.socials) : [];
  const writes = [...saved, ...socials.map(({ platform, value }) => ({ column: platform.column, value }))];
  if (!writes.length) refuse("provide a bio, socials, or accent value to update.");
  // Saving what's already there still matches the row, so only a ban that
  // landed mid-save leaves it unchanged.
  requireRowChanged(await db(env).prepare(
    `UPDATE users SET ${writes.map(({ column }) => column + " = ?").join(", ")} WHERE id = ? AND NOT EXISTS (` +
      "SELECT 1 FROM bans WHERE user_id = ? AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?))",
  ).bind(...writes.map(({ value }) => value), user.id, user.id, nowSeconds()).run());
  await recordProfileEdit(env, user.id);
  return json({
    bio: user.bio || "",
    ...Object.fromEntries(saved.map(({ key, value }) => [key, value])),
    ...(hasSocials ? { socials: Object.fromEntries(socials.filter(({ value }) => value !== null).map(({ platform, value }) => [platform.key, value])) } : {}),
  });
}

async function saveHeaderStyle(request, env) {
  const userId = await requireProfileWriter(request, env);
  const { style } = await readJson(request);
  if (!PROFILE_HEADER_STYLES.includes(style)) refuse("Pick one of the listed profile header styles.");
  if (style === "") {
    await db(env).prepare("DELETE FROM profile_header_styles WHERE user_id = ?").bind(userId).run();
  } else {
    await db(env).prepare(
      "INSERT INTO profile_header_styles (user_id, header_style, updated_at) VALUES (?, ?, ?) " +
        "ON CONFLICT(user_id) DO UPDATE SET header_style = excluded.header_style, updated_at = excluded.updated_at",
    ).bind(userId, style, nowSeconds()).run();
  }
  return json({ style });
}

/** GET /api/users/:name, GET /api/users/:id/threads, PATCH /api/me, PUT /api/me/profile-header. */
export function handleProfileRoutes(request, env, url, path, method) {
  if (path === "/api/me" && method === "PATCH") return updateProfile(request, env);
  if (path === "/api/me/profile-header" && method === "PUT") return saveHeaderStyle(request, env);
  if (method !== "GET") return null;
  const threads = path.match(/^\/api\/users\/([0-9]{1,15})\/threads$/);
  if (threads) return readProfileThreads(request, env, Number(threads[1]));
  const profile = path.match(/^\/api\/users\/([^/]+)$/);
  return profile ? readProfile(request, env, profile[1]) : null;
}
