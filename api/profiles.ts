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

// v4.0 plan 3 composer: profile-group dispatcher. Avatar upload/serve and the
// moderation queue moved to api/avatars.ts (Task 2); the CSS routes moved to
// profile-css.mjs (Task 1 consumes its sandbox here); report routes moved to
// reports.mjs in Task 4. Everything else — profile read/update, password,
// account deletion — stays here this plan.
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { NEW_MEMBER_WINDOW_SECONDS, PROFILE_HEADER_STYLES } from "../constants.ts";
import { archivePostRowsStatement } from "./core/archive.ts";
import { blockPairExists } from "./core/blocks.ts";
import { isAgeHeld } from "./core/member-facts.ts";
import { assertCanPublish, assertNoUnackedWarning, assertNotBanned, readSession, requireStaff, requireUser } from "./core/auth.ts";
import { assertNotKidAccount } from "./core/kid-limits.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, parseJsonSafely, rateLimit, readJson, readLimitedBody, requestContentType, requireMutationApplied } from "./core/http.ts";
import { normalizeBodyText } from "./core/text.ts";
import { hashPassword, isValidPassword, verifyPassword } from "./core/passwords.ts";
import { assertPasswordPolicy } from "./core/password-policy.ts";
import { isAdminOrOwner, publicRole } from "./core/roles.ts";
import { publicChainSql } from "./core/visibility.ts";
import { normalizeBannerColor, normalizeProfileAccent, normalizeProfileColorInput, PROFILE_ACCENTS, PROFILE_BANNER_COLORS, normalizeSocialHandle, SOCIAL_PLATFORMS, socialsFromRow, userByUsernameKey } from "./core/shapers.ts";
import { applyWordFilter, containsFilteredWord, normalizeUsernameForFilter } from "./filter.ts";
import { deskFilterWords, filterWords } from "./filterstore.ts";
// v4.0 plan 3, Task 2: the avatar lifecycle (upload, serve, moderation queue)
// moved to its topic module — the dispatcher keeps registering these two.
import { handleAvatarReadRoute, handleAvatarUploadRoute } from "./avatars.ts";
// v4.0 plan 3, Task 4: both profile-report routes moved to api/reports.ts
// (both report families in the "who reviews" module).
import { handleProfileReportAdminRoute, handleProfileReportRoute } from "./reports.ts";
// v4.0 plan 3, Task 1: the custom-CSS sandbox moved to its topic module.
import { CUSTOM_CSS_MAX_BYTES, scopeProfileCss } from "./profile-css.ts";
import { recordProfileEdit } from "./automod.ts";
import { banFilterSql } from "./posts-feed.ts";
// v5.23.0 F2: optional pronouns (own table, own write route).
import { handlePronounsRoutes, readPronouns } from "./pronouns.ts";
// v5.38.0 F1/F2: pinned thread and custom status (migration 0066).
import { handleProfilePinRoutes, readPinnedThread } from "./profile-pin.ts";
import { handleStatusRoutes, readStatus } from "./user-status.ts";
import { earlyV2Sql } from "./core/accounts-v2.ts";
import { unlistedFilterSql } from "./core/unlisted.ts";
import { handleHideProfileRoutes, profileHiddenFrom } from "./core/hidden-profile.ts";
import { AUTO_TRANSLATE_OFF_PREFIX, handleAutoTranslateRoutes } from "./core/auto-translate-pref.ts";
import { wroteRow } from "./core/write-result.ts";

// PATCH /api/me carries up to a 10,000-character bio, so this route lifts the
// 16 KB global JSON cap to 64 KB (Task 2 pre-approved per-route interface).
const ME_JSON_BYTES = 64 * 1024;
const BIO_MAX_LENGTH = 10000;

async function handleUserProfileRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const userMatch = path.match(/^\/api\/users\/([^/]+)$/);
  if (userMatch && method === "GET") {
    let username;
    try {
      username = decodeURIComponent(userMatch[1] ?? "");
    } catch {
      throw new HttpError(404, "couldn't find that member.");
    }
    const user = await userByUsernameKey(env, username.toLowerCase());
    if (!user) throw new HttpError(404, "couldn't find that member.");
    const session = await readSession(request, env);
    const viewerIsStaff = Boolean(session && session.user &&
      (session.user.role === "owner" || session.user.role === "admin"));
    const viewer = session && session.user ? session.user : null;
    // Blocks (v4.4): a block pair (either direction) refuses the profile —
    // "they can't see your profile" — without an error page. The client
    // renders the unavailable strip; counts/list SQL never even run. Signed-
    // in non-staff members only: staff keep full read access for desk work.
    // The refusal runs FIRST (zero counting work) and its payload carries
    // benign empty defaults.
    const viewerBlocked = Boolean(viewer && !viewerIsStaff &&
      viewer.id !== Number(user.id) &&
      (await blockPairExists(env, viewer.id, user.id)));
    if (viewerBlocked) {
      return json({
        unavailable: true,
        id: Number(user.id),
        username: user.username,
        bio: "",
        socials: {},
        profileAccent: "",
        bannerColor: "",
        postsCount: 0,
        repliesCount: 0,
      });
    }
    // Hide my profile (D8): name, avatar and role only; nothing else is read.
    if (await profileHiddenFrom(env, viewer, user.id)) {
      return json({
        hidden: true,
        id: Number(user.id),
        username: user.username,
        role: publicRole(String(user.role ?? "")),
        avatarUrl: user.avatar_mime ? "/api/avatars/" + user.id + "?v=" + user.avatar_version : null,
      });
    }
    // Per-user post counter (v2.6): two COUNT subselects — threads started
    // and replies written (any post row with a parent). Wave 40: the author
    // and staff count every row (own-view semantics); everyone else counts
    // only public posts, so hidden or staged posts never show through a
    // number. Wave 5.10: "public" is the whole chain (publicChainSql), so a
    // public reply under a hidden or banned-author root is not counted either.
    const fullCount = viewerIsStaff || Boolean(viewer && viewer.id === Number(user.id));
    const publicOnly = fullCount ? "" : " AND " + publicChainSql("pp");
    const counts = await forumDb(env).prepare(
      "SELECT " +
      "(SELECT COUNT(*) FROM posts pp WHERE pp.author_id = ? AND pp.parent_id IS NULL" + publicOnly + ") AS posts_count, " +
      "(SELECT COUNT(*) FROM posts pp WHERE pp.author_id = ? AND pp.parent_id IS NOT NULL" + publicOnly + ") AS replies_count, " +
      // Member since (wave 2026-11-21-13 F1): the account's creation stamp
      // rides this same round trip — shapers' shared user select stays put.
      "(SELECT created_at FROM users WHERE id = ?) AS joined_at, " +
      // Early v2 badge (2026-12-16): the boolean only, same round trip.
      "(SELECT " + earlyV2Sql("ev") + " FROM users ev WHERE ev.id = ?) AS early_v2",
    ).bind(Number(user.id), Number(user.id), Number(user.id), Number(user.id)).first();
    // Banned-profile banner (v3.1): the PUBLIC payload carries only the
    // active-ban flag and expiry (the same predicate every read path uses) —
    // the reason rides along only for staff, matching member search. Guests
    // and members see the banner, not the moderation detail.
    const ban = await forumDb(env).prepare(
      "SELECT reason, expires_at FROM bans WHERE user_id = ? AND revoked_at IS NULL " +
        "AND (expires_at IS NULL OR expires_at > ?) ORDER BY id DESC LIMIT 1",
    ).bind(Number(user.id), nowSeconds()).first();
    return json({
      id: Number(user.id),
      username: user.username,
      role: publicRole(String(user.role ?? "")),
      postsCount: Number(counts && counts.posts_count || 0),
      repliesCount: Number(counts && counts.replies_count || 0),
      earlyV2: Number(counts && counts.early_v2) === 1,
      isNew: Number(counts?.joined_at ?? 0) > nowSeconds() - NEW_MEMBER_WINDOW_SECONDS,
      joinedAt: counts && counts.joined_at ? new Date(Number(counts.joined_at) * 1000).toISOString() : null,
      // Profile themes (v2.5): the whitelisted accent KEY for the client's
      // per-key CSS class ("" normalizes rows missing the projection).
      profileAccent: normalizeProfileAccent(user.profile_accent || ""),
      bannerColor: normalizeBannerColor(user.banner_color || ""),
      bannerText: applyWordFilter(user.banner_text || "", filterWords(env)) || "",
      flair: applyWordFilter(user.flair || "", filterWords(env)) || "",
      // Custom CSS (v2.5): only the APPROVED css serves, pre-scoped by the
      // sandbox (profile-css.mjs); pending rewrites stay invisible to the public.
      customCss: scopeProfileCss(user.approved_css || ""),
      customCssRaw: session?.user?.id === Number(user.id)
        ? String(user.pending_css ?? user.approved_css ?? "")
        : undefined,
      bio: user.bio || "",
      // v5.23.0: opt-in pronouns ("" when unset). Only this visible-profile
      // branch carries them; the block-pair refusal above never does.
      // v5.24.0 S1: masked at read like flair, so a word added to the filter
      // after the save stops showing.
      pronouns: applyWordFilter(await readPronouns(forumDb(env), user.id), filterWords(env)) || "",
      // v5.38.0: the pinned thread and the custom status ride only this
      // visible-profile branch (never the block-pair refusal above); both
      // re-check visibility, ban and expiry on every read.
      pinnedThread: await readPinnedThread(env, user.id),
      status: await readStatus(env, user.id),
      // Batch I: "" (plain), "tint" or a pattern key; visible profiles only.
      profileHeader: await readProfileHeader(forumDb(env), user.id),
      socials: socialsFromRow(user),
      polytoriaUsername: user.polytoria_username || null,
      avatarUrl: user.avatar_mime ? "/api/avatars/" + user.id + "?v=" + user.avatar_version : null,
      banned: Boolean(ban),
      banExpiresAt: ban && ban.expires_at !== null && ban.expires_at !== undefined
        ? Number(ban.expires_at)
        : null,
      ...(viewerIsStaff && ban ? { banReason: ban.reason || null } : {}),
      // Owner only: posting is locked by an under-age answer, so the profile
      // shows the "clear the age lock" control (api/member-facts.ts).
      ...(viewer?.role === "owner" && (await isAgeHeld(forumDb(env), Number(user.id))) ? { ageHold: true } : {}),
    });
  }
  return null;
}

async function handleProfileUpdateRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  if (path === "/api/me" && method === "PATCH") {
    const session = await requireUser(request, env);
    await assertNotBanned(env, session.user.id);
    await rateLimit(request, env, "write", String(session.user.id));
    await assertNoUnackedWarning(env, session.user.id);
    const body = await readJson(request, ME_JSON_BYTES);
    // Absent keys never touch their columns; both present together write in
    // one ban-gated UPDATE.
    const hasBio = body.bio !== undefined;
    const hasSocials = body.socials !== undefined;
    const hasAccent = body.profileAccent !== undefined;
    const hasBannerColor = body.bannerColor !== undefined;
    const hasBannerText = body.bannerText !== undefined;
    const hasFlair = body.flair !== undefined;
    // Kid accounts keep colours only: no bio, socials, banner text or flair.
    if (hasBio || hasSocials || hasBannerText || hasFlair) await assertNotKidAccount(env, session.user.id);
    if (!hasBio && !hasSocials && !hasAccent && !hasBannerColor && !hasBannerText && !hasFlair) {
      throw new HttpError(400, "provide a bio, socials, accent, banner, or flair value to update.");
    }
    let bio = null;
    if (hasBio) {
      if (typeof body.bio !== "string") {
        throw new HttpError(400, "your bio can be 10000 characters max.");
      }
      bio = normalizeBodyText(body.bio).trim();
      if (bio.length > BIO_MAX_LENGTH) {
        throw new HttpError(400, "your bio can be 10000 characters max.");
      }
      // Bios are masked exactly like post bodies: the limit above runs on the
      // raw trimmed text (the same order the posts flow uses) and applyWordFilter's
      // mask preserves length, so masking can never push a stored bio over the
      // limit afterwards. An unset FILTERED_WORDS secret is a strict no-op.
      bio = applyWordFilter(bio, filterWords(env));
    }
    let socials: Record<string, string | null> | null = null;
    if (hasSocials) {
      if (!body.socials || typeof body.socials !== "object" || Array.isArray(body.socials)) {
        throw new HttpError(400, "the socials value must be an object.");
      }
      socials = {};
      for (const [key, rawValue] of Object.entries(body.socials)) {
        const value = normalizeSocialHandle(key, rawValue);
        const platform = SOCIAL_PLATFORMS.find((candidate) => candidate.key === key);
        if (!platform) throw new HttpError(400, "that social platform isn't supported.");
        if (value === null || value === "") {
          socials[key] = null;
          continue;
        }
        if (typeof value !== "string" || !platform.regex.test(value)) {
          throw new HttpError(400, "enter a valid " + key + " name.");
        }
        // The filter covers EVERYTHING member-written, and a social handle
        // is identity like a username (masked #s would break the profile
        // link anyway): reject instead of mask, using the register flow's
        // strict checks — the word filter's masked form must survive intact
        // AND the stitched/leet-normalized form must contain no entry.
        if (applyWordFilter(value, filterWords(env)) !== value ||
            containsFilteredWord(normalizeUsernameForFilter(value), deskFilterWords(env))) {
          throw new HttpError(400, "that " + key + " name can't be used here.");
        }
        socials[key] = value;
      }
    }

    let profileAccent = null;
    let bannerColor = null;
    let bannerText = null;
    let flair = null;
    if (hasBannerColor) {
      // Any hex (v3.0.2): "" clears, a legacy palette key converts to its
      // hex, everything else must be #rrggbb.
      const normalized = normalizeProfileColorInput(body.bannerColor, PROFILE_BANNER_COLORS);
      if (normalized === null) {
        throw new HttpError(400, "pick a banner color like #4d8fc4, or leave it blank to clear.");
      }
      bannerColor = normalized;
    }
    if (hasBannerText) {
      // The banner text rides the word filter like a tiny post.
      if (typeof body.bannerText !== "string" || body.bannerText.trim().length > 80) {
        throw new HttpError(400, "banner text can be 80 characters max.");
      }
      bannerText = applyWordFilter(body.bannerText.trim(), filterWords(env));
    }
    if (hasFlair) {
      if (typeof body.flair !== "string" || body.flair.trim().length > 32) {
        throw new HttpError(400, "flairs can be 32 characters max.");
      }
      flair = applyWordFilter(body.flair.trim(), filterWords(env));
    }
    if (hasAccent) {
      // Profile accent (any hex, v3.0.2): "" clears, a legacy palette key
      // converts to its hex, everything else must be #rrggbb — stored
      // lowercased, applied client-side as a CSS custom property.
      const normalized = normalizeProfileColorInput(body.profileAccent, PROFILE_ACCENTS);
      if (normalized === null) {
        throw new HttpError(400, "pick a profile color like #4d8fc4, or leave it blank to clear.");
      }
      profileAccent = normalized;
    }

    const assignments = [];
    const params = [];
    if (hasBio) {
      assignments.push("bio = ?");
      params.push(bio);
    }
    if (hasSocials) {
      for (const [key, value] of Object.entries(socials ?? {})) {
        // Every key was checked against SOCIAL_PLATFORMS above.
        const platform = SOCIAL_PLATFORMS.find((candidate) => candidate.key === key);
        if (!platform) throw new TypeError("unknown social platform: " + key);
        assignments.push(platform.column + " = ?");
        params.push(value);
      }
    }
    if (hasAccent) {
      assignments.push("profile_accent = ?");
      params.push(profileAccent);
    }
    if (hasBannerColor) {
      assignments.push("banner_color = ?");
      params.push(bannerColor);
    }
    if (hasBannerText) {
      assignments.push("banner_text = ?");
      params.push(bannerText);
    }
    if (hasFlair) {
      assignments.push("flair = ?");
      params.push(flair);
    }
    if (assignments.length === 0) {
      throw new HttpError(400, "provide a bio, socials, or accent value to update.");
    }
    const result = await db.prepare(
      "UPDATE users SET " + assignments.join(", ") + " WHERE id = ? AND NOT EXISTS (" +
        "SELECT 1 FROM bans WHERE user_id = ? AND revoked_at IS NULL " +
        "AND (expires_at IS NULL OR expires_at > ?))",
    ).bind(...params, session.user.id, session.user.id, nowSeconds()).run();
    requireMutationApplied(result);
    // v5.18: queue the edit for AutoMod review (a no-op while AutoMod is off).
    await recordProfileEdit(env, session.user.id);

    const response: Record<string, unknown> = { bio: hasBio ? bio : session.user.bio || "" };
    if (hasSocials) {
      response.socials = Object.fromEntries(
        Object.entries(socials ?? {}).filter(([, value]) => value !== null),
      );
    }
    if (hasAccent) {
      response.profileAccent = profileAccent;
    }
    if (hasBannerColor) response.bannerColor = bannerColor;
    if (hasBannerText) response.bannerText = bannerText;
    if (hasFlair) response.flair = flair;
    return json(response);
  }
  return null;
}



// Custom profile CSS (v2.5): members submit raw CSS (≤20 KiB); it lands
// pending (the previously approved CSS keeps serving — the avatar-mirror
// rule), and only mods flip it. The profile payload carries only the
// APPROVED css, pre-scoped via scopeProfileCss (profile-css.mjs's sandbox).
async function handleCssSetRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path !== "/api/me/css" || method !== "POST") return null;
  const session = await requireUser(request, env);
  await assertCanPublish(env, session.user.id);
  await assertNotKidAccount(env, session.user.id);
  await rateLimit(request, env, "write");
  await rateLimit(request, env, "avatar-upload", String(session.user.id));
  const raw = await readLimitedBody(request, CUSTOM_CSS_MAX_BYTES + 1024);
  const decoded = new TextDecoder().decode(raw);
  // The client's api() JSON-encodes non-FormData bodies (v2.4-era helper
  // shape) — a CSS sheet sent that way arrives double-encoded: a leading
  // quote swallows the whole sheet as one JSON string. Detect and decode.
  let cssText = decoded.trim();
  const looksJson = requestContentType(request)?.type === "application/json" ||
    (cssText.startsWith("\"") && cssText.endsWith("\"") && cssText.length > 1);
  if (looksJson) {
    try {
      const parsed = parseJsonSafely(cssText);
      cssText = typeof parsed === "string" ? parsed : JSON.stringify(parsed);
    } catch {
      /* keep the raw text — a CSS string that merely looks quoted stays */
    }
  }
  cssText = cssText.trim();
  // The filter covers everything member-written — custom CSS included. The
  // mask is #-preserving, so a hit only degrades styling (and a mod reviews
  // the sheet anyway); no stylesheet can carry a filtered word.
  cssText = applyWordFilter(cssText, filterWords(env));
  if (cssText.length > CUSTOM_CSS_MAX_BYTES) {
    throw new HttpError(413, "custom CSS has to be 20 KiB or smaller.");
  }
  const hasApproved = await forumDb(env).prepare(
    "SELECT approved_css FROM users WHERE id = ? LIMIT 1",
  ).bind(session.user.id).first();
  // Admins and the owner skip the review queue: the sheet becomes the
  // approved css right away (same columns the desk's approve writes).
  if (isAdminOrOwner(session.user.role)) {
    await forumDb(env).batch([
      forumDb(env).prepare(
        "UPDATE users SET approved_css = ?, pending_css = NULL, pending_css_version = NULL, css_status = 'approved' WHERE id = ?",
      ).bind(cssText, session.user.id),
    ]);
    return json({ pending: null, approved: true, serving: "approved" });
  }
  const submissionVersion = crypto.randomUUID();
  await forumDb(env).batch([
    forumDb(env).prepare(
      "UPDATE users SET pending_css = ?, pending_css_version = ?, css_status = 'pending' WHERE id = ?",
    ).bind(cssText, submissionVersion, session.user.id),
  ]);
  return json({
    pending: cssText,
    serving: hasApproved && hasApproved.approved_css ? "previous-approved" : "none",
  });
}

async function handleCssClearRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path !== "/api/me/css" || method !== "DELETE") return null;
  const session = await requireUser(request, env);
  await assertNotBanned(env, session.user.id);
  await rateLimit(request, env, "write");
  await forumDb(env).batch([
    forumDb(env).prepare(
      "UPDATE users SET pending_css = NULL, pending_css_version = NULL, approved_css = '', css_status = 'none' WHERE id = ?",
    ).bind(session.user.id),
  ]);
  return json({ cleared: true });
}

// The css moderation desk (mirrors avatars): pending list oldest first,
// approve promotes pending→approved in the same single batch, reject clears.

// The approved theme as a STYLESHEET (v2.5): a same-origin css URL stays
// inside style-src 'self' — no CSP change; the scope prefixing happened at
// serve time. 404 when the member has no approved theme.
async function handleCssStylesheetRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const cssMatch = path.match(/^\/api\/users\/([0-9]+)\/profile\.css$/);
  if (cssMatch && method === "GET") {
    const userId = Number(cssMatch[1]);
    if (!Number.isSafeInteger(userId) || userId < 1) throw new HttpError(404, "couldn't find that.");
    const row = await forumDb(env).prepare(
      "SELECT approved_css FROM users WHERE id = ? LIMIT 1",
    ).bind(userId).first();
    // Wave 40: a block pair (either direction) gets the same 404 as no theme,
    // matching the profile's unavailable strip; staff and the member bypass.
    const session = await readSession(request, env);
    const viewer = session && session.user ? session.user : null;
    if (viewer && viewer.id !== userId && viewer.role !== "owner" && viewer.role !== "admin" &&
        (await blockPairExists(env, viewer.id, userId))) {
      throw new HttpError(404, "couldn't find that.");
    }
    if (await profileHiddenFrom(env, viewer, userId)) throw new HttpError(404, "couldn't find that.");
    const scoped = scopeProfileCss(row && row.approved_css ? row.approved_css : "");
    if (!scoped) throw new HttpError(404, "couldn't find that.");
    return new Response(scoped, {
      status: 200,
      // nosniff rides like every other byte-serving route (review finding):
      // the sniffed/stored type is the only one a browser may assume.
      headers: {
        "Content-Type": "text/css",
        "Cache-Control": "public, max-age=60",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  return null;
}

async function handleCssAdminRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  if (path === "/api/admin/css" && method === "GET") {
    await requireStaff(request, env, false);
    const result = await db.prepare(
      "SELECT id, username, pending_css, pending_css_version, css_status FROM users " +
      "WHERE css_status = 'pending' AND pending_css IS NOT NULL ORDER BY id LIMIT 100",
    ).all();
    return json({
      cssSubmissions: await Promise.all((result.results || []).map(async (row) => {
        const css = String(row.pending_css ?? "");
        return {
          userId: Number(row.id),
          username: row.username,
          css,
          bytes: css.length,
          version: String(row.pending_css_version ?? ""),
        };
      })),
    });
  }
  const cssMatch = path.match(/^\/api\/admin\/css\/([0-9]+)\/(approve|reject)$/);
  if (cssMatch && method === "POST") {
    const session = await requireStaff(request, env);
    await assertNotBanned(env, session.user.id);
    const userId = Number(cssMatch[1]);
    if (!Number.isSafeInteger(userId) || userId < 1) throw new HttpError(404, "couldn't find that.");
    const expectedVersion = url.searchParams.get("version") || "";
    if (!/^(?:[0-9a-f]{32}|[0-9a-f-]{36})$/i.test(expectedVersion)) {
      throw new HttpError(409, "this CSS submission is out of date. refresh the moderation queue.");
    }
    const current = await db.prepare(
      "SELECT pending_css, pending_css_version, css_status FROM users WHERE id = ? LIMIT 1",
    ).bind(userId).first();
    if (!current || current.css_status !== "pending" || current.pending_css === null ||
        String(current.pending_css_version ?? "") !== expectedVersion) {
      throw new HttpError(409, "this CSS submission changed after it loaded. refresh the moderation queue.");
    }
    if (cssMatch[2] === "approve") {
      const reviewedCss = String(current.pending_css);
      const approved = await db.batch([
        db.prepare(
          "UPDATE users SET approved_css = ?, pending_css = NULL, pending_css_version = NULL, css_status = 'approved' " +
          "WHERE id = ? AND css_status = 'pending' AND pending_css = ? AND pending_css_version = ?",
        ).bind(reviewedCss, userId, reviewedCss, expectedVersion),
      ]);
      if (!wroteRow(approved[0])) {
        throw new HttpError(409, "this CSS submission changed while you were approving it. refresh the moderation queue.");
      }
      return json({ approved: true, id: userId });
    }
    const reviewedCss = String(current.pending_css);
    const rejected = await db.batch([
      db.prepare(
        "UPDATE users SET pending_css = NULL, pending_css_version = NULL, css_status = 'none' " +
        "WHERE id = ? AND css_status = 'pending' AND pending_css = ? AND pending_css_version = ?",
      ).bind(userId, reviewedCss, expectedVersion),
    ]);
    if (!wroteRow(rejected[0])) {
      throw new HttpError(409, "this CSS submission changed while you were rejecting it. refresh the moderation queue.");
    }
    return json({ rejected: true, id: userId });
  }
  return null;
}

async function handlePasswordChangeRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  if (path === "/api/me/password" && method === "PATCH") {
    const session = await requireUser(request, env);
    await assertNotBanned(env, session.user.id);
    const body = await readJson(request);
    if (typeof body.currentPassword !== "string" || typeof body.newPassword !== "string" ||
      body.currentPassword.length > 128 || !isValidPassword(body.newPassword)) {
      throw new HttpError(400, "enter your current password and a new password of 12–128 characters.");
    }
    await assertPasswordPolicy(env, request, body.newPassword);
    await rateLimit(request, env, "password-change", String(session.user.id));
    const row = await userByUsernameKey(env, session.user.username.toLowerCase());
    if (!row || !(await verifyPassword(body.currentPassword, row.password_salt, row.password_hash, env.PASSWORD_PEPPER, row.password_version))) {
      throw new HttpError(401, "your current password isn't right.");
    }
    const password = await hashPassword(body.newPassword, env.PASSWORD_PEPPER);
    const results = await db.batch([
      db.prepare(
        "UPDATE users SET password_salt = ?, password_hash = ?, password_version = ? WHERE id = ? AND NOT EXISTS (" +
          "SELECT 1 FROM bans WHERE user_id = ? AND revoked_at IS NULL " +
          "AND (expires_at IS NULL OR expires_at > ?))",
      ).bind(password.salt, password.hash, password.version, session.user.id, session.user.id, nowSeconds()),
      db.prepare(
        "DELETE FROM sessions WHERE user_id = ? AND token_hash != ? AND EXISTS (" +
          "SELECT 1 FROM users WHERE id = ? AND password_salt = ? AND password_hash = ?)",
      ).bind(session.user.id, session.tokenHash, session.user.id, password.salt, password.hash),
      // Passkeys sign in on their own, so one an intruder added must not
      // outlive the new password either (security audit 2026-12-17).
      db.prepare(
        "DELETE FROM passkeys WHERE user_id = ? AND EXISTS (" +
          "SELECT 1 FROM users WHERE id = ? AND password_salt = ? AND password_hash = ?)",
      ).bind(session.user.id, session.user.id, password.salt, password.hash),
    ]);
    requireMutationApplied(results[0]);
    return json({ ok: true });
  }
  return null;
}

// Account deletion (v2.4.1 feature): POST /api/me/delete. Same-origin + CSRF
// via requireUser (mutating routes are Origin-gated by the core auth/CSRF
// gates and the
// worker's global write limiter runs first); the handler re-runs the write
// limiter like the post routes do. assertNotBanned is deliberately absent
// (spec-required for exactly this route): ban enforcement is lazy — the
// per-request checks happen at login/next-read, so a banned user holding a
// live session CAN reach this route and may delete their own account as their
// own way out. Deleting is also self-limiting: it removes the sessions and
// bans rows, so nothing here can extend or resurrect a ban.
//
// FK analysis (migrations 0001/0002/0003/0004 — deleting the USER row):
//   sessions.user_id        → users ON DELETE CASCADE
//   posts.author_id         → users ON DELETE CASCADE — takes every post the
//     user authored, and each of their root posts cascades its whole thread
//     (posts.parent_id CASCADE) including OTHER users' replies inside it,
//     with every child row (reactions/reports/notifications/attachments/
//     attachment_chunks cascading on posts)
//   reactions.user_id       → users ON DELETE CASCADE
//   reports.reporter_id     → users ON DELETE CASCADE
//   reports.resolved_by     → users ON DELETE SET NULL (kept, reviewer NULLed)
//   bans.user_id            → users ON DELETE CASCADE
//   bans.created_by / revoked_by → users ON DELETE SET NULL (kept, actor NULLed)
//   notifications.user_id   → users ON DELETE CASCADE
//   attachment_chunks       → attachments ON DELETE CASCADE
//   attachments.created_by  → users(id) — NO ON DELETE action (the one FK gap).
//     Intake only ever attaches images to the uploader's own posts, so the
//     post cascade removes every attachment they created inside the user
//     DELETE itself — but "no action" is still checked immediately when a row
//     references the deleted user, so the handler deletes those rows
//     explicitly FIRST (their chunks cascade via attachments) instead of
//     gambling on a FOREIGN KEY constraint failed 500.
// The explicit child deletes below also fix the order the spec asks for:
// everything the account owns is removed, then the user row ends the batch so
// the remaining SET NULL actions (bans the user created, reports they
// resolved) rewrite those actor columns without the row present.
const TAG_HEIR_SQL =
  "SELECT id FROM users WHERE id != ? AND role IN ('admin', 'moderator') ORDER BY (role = 'admin') DESC, id LIMIT 1";

type AccountDeletionOptions = {
  readonly archiveReason?: string;
  readonly deletedAt?: number;
  readonly deletedByUserId?: number | null;
  readonly deletedByName?: string | null;
};

export function accountDeletionStatements(db: ForumDb, userId: number, { archiveReason, deletedAt, deletedByUserId = userId, deletedByName = null }: AccountDeletionOptions = {}) {
  // Accountability archive (v2.4.1): everything that will vanish goes to
  // post_archive FIRST, in the same atomic batch — the account's own posts
  // plus every child and grandchild row (other members' replies inside the
  // account's threads and sub-replies off the account's replies) that the
  // CASCADE will take with it.
  // The archive rows need their deletion time; both callers always pass it.
  if (archiveReason && deletedAt === undefined) throw new TypeError("accountDeletionStatements: deletedAt is required with archiveReason");
  const archiveStatements = archiveReason
    ? [archivePostRowsStatement(
        db,
        "p.author_id = ? " +
        "OR p.parent_id IN (SELECT id FROM posts WHERE author_id = ?) " +
        "OR p.parent_id IN (SELECT id FROM posts WHERE parent_id IN (SELECT id FROM posts WHERE author_id = ?))",
        [userId, userId, userId],
        archiveReason,
        Number(deletedAt),
        deletedByUserId,
        deletedByName,
      )]
    : [];
  return [
    ...archiveStatements,
    db.prepare("DELETE FROM attachments WHERE created_by = ?").bind(userId),
    db.prepare("DELETE FROM notifications WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM reactions WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM reports WHERE reporter_id = ?").bind(userId),
    // IP bans (v3.1): banned_ips has no FK, so the bans delete below cannot
    // cascade it — without this the network rows would strand and keep
    // refusing sign-ins forever (unban/appeal both need a live ban row).
    // Runs before the bans delete so the subquery can still find the ids.
    db.prepare(
      "DELETE FROM banned_ips WHERE ban_id IN (SELECT id FROM bans WHERE user_id = ?)",
    ).bind(userId),
    db.prepare("DELETE FROM known_ips WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM bans WHERE user_id = ?").bind(userId),
    // Appeals name the member without a foreign key, so nothing cascades them.
    db.prepare("DELETE FROM appeals WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId),
    // Recovery email (0128): the address, any open links and the send count.
    // They cascade off the user row too; deleted explicitly so the erase
    // never depends on foreign keys being on.
    db.prepare("DELETE FROM email_tokens WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM email_sends WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM account_emails WHERE user_id = ?").bind(userId),
    // Kid accounts (0132): the parent's sealed address, links and limit log
    // go; the consent record stays (no child data beyond the id) and its
    // 3-year keep clock starts now.
    db.prepare("DELETE FROM kid_tokens WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM kid_limit_log WHERE user_id = ?").bind(userId),
    db.prepare("DELETE FROM kid_accounts WHERE user_id = ?").bind(userId),
    db.prepare("UPDATE parental_consents SET closed_at = ? WHERE user_id = ? AND closed_at IS NULL")
      .bind(Number(deletedAt ?? Math.floor(Date.now() / 1000)), userId),
    // Auto-translate off switch (2026-12-20): the member's one settings row.
    db.prepare("DELETE FROM site_settings WHERE key = ?").bind(AUTO_TRANSLATE_OFF_PREFIX + userId),
    // Tags (0070) cascade off their creator. They belong to the forum, not to
    // whoever typed them in, so an admin's tags move to another admin (the
    // owner first) before the row goes. With nobody to take them they cascade.
    db.prepare(
      "UPDATE forum_tags SET created_by = (" + TAG_HEIR_SQL + ") " +
      "WHERE created_by = ? AND EXISTS (" + TAG_HEIR_SQL + ")",
    ).bind(userId, userId, userId),
    // Wiki edits: post_edits.editor_id has no ON DELETE action, so one edit to
    // someone else's post would refuse the user DELETE. That history belongs
    // to the post's author, so it moves to them; edits on the member's own
    // posts cascade with the posts.
    db.prepare(
      "UPDATE post_edits SET editor_id = (SELECT p.author_id FROM posts p WHERE p.id = post_edits.post_id) " +
      "WHERE editor_id = ? AND post_id NOT IN (SELECT id FROM posts WHERE author_id = ?)",
    ).bind(userId, userId),
    db.prepare("DELETE FROM users WHERE id = ?").bind(userId),
  ];
}

async function handleAccountDeleteRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const db = forumDb(env);
  if (path === "/api/me/delete" && method === "POST") {
    const session = await requireUser(request, env);
    await rateLimit(request, env, "write");
    const userId = Number(session.user.id);
    // One atomic batch: if any statement fails the whole deletion rolls back
    // (D1 batches are transactional), so a partial wipe is impossible. The
    // final user DELETE must change exactly one row — 0 means the account
    // vanished between the session read and the write.
    const results = await db.batch(accountDeletionStatements(
      db, userId, { archiveReason: "account-delete", deletedAt: nowSeconds(), deletedByUserId: userId, deletedByName: session.user.username },
    ));
    if (!wroteRow(results[results.length - 1])) {
      throw new HttpError(404, "couldn't find that account.");
    }
    return json({ deleted: true });
  }
  return null;
}

async function handleProfileRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  const handlers = [
    handleAvatarReadRoute,
    handleUserProfileRoute,
    handleProfileThreadsRoute,
    handleProfileUpdateRoute,
    handlePronounsRoutes,
    handleProfileHeaderRoutes,
    handleHideProfileRoutes,
    handleAutoTranslateRoutes,
    handleProfilePinRoutes,
    handleStatusRoutes,
    handleCssSetRoute,
    handleCssClearRoute,
    handleProfileReportRoute,
    handleProfileReportAdminRoute,
    handleAvatarUploadRoute,
    handleCssStylesheetRoute,
    handleCssAdminRoutes,
    handlePasswordChangeRoute,
    handleAccountDeleteRoute,
  ];
  for (const handler of handlers) {
    const response = await handler(request, env, url, path, method);
    if (response) return response;
  }
  return null;
}

export { handleProfileRoutes };

// Recent threads on a profile (wave 2026-11-21-13 F2): GET
// /api/users/:id/threads lists the member's newest root posts that the
// visibility law lets anyone see — public only (hidden roots stay off even
// for staff and the author: this is the public face of the profile), and
// nothing while the author holds an active ban (read-time, so an unban
// restores the list with no write). A block pair refuses the read both ways,
// exactly like the profile and its wall; staff are exempt from that gate.
// Rows are shaped by hand to four fields: no author row is joined at all.

export const PROFILE_THREADS_LIMIT = 5;

const isStaff = (viewer: { readonly role?: unknown } | null | undefined) => Boolean(viewer && (viewer.role === "owner" || viewer.role === "admin"));

export async function handleProfileThreadsRoute(request: Request, env: Env, url: URL, path: string, method: string) {
  const match = path.match(/^\/api\/users\/([0-9]{1,15})\/threads$/);
  if (!match || method !== "GET") return null;
  const authorId = Number(match[1]);
  const owner = await forumDb(env).prepare("SELECT id FROM users WHERE id = ? LIMIT 1").bind(authorId).first();
  if (!owner) throw new HttpError(404, "couldn't find that member.");
  const session = await readSession(request, env);
  const viewer = session && session.user ? session.user : null;
  if (viewer && !isStaff(viewer) && Number(viewer.id) !== authorId &&
    (await blockPairExists(env, viewer.id, authorId))) {
    throw new HttpError(403, "those posts aren't available.");
  }
  if (await profileHiddenFrom(env, viewer, authorId)) return json({ threads: [] });
  const rows = (await forumDb(env).prepare(
    "SELECT p.id, p.body, p.board, p.created_at FROM posts p " +
    "WHERE p.author_id = ? AND p.parent_id IS NULL AND p.visibility = 'public' AND " +
    banFilterSql("p") + unlistedFilterSql("p.id", viewer) + " ORDER BY p.id DESC LIMIT " + PROFILE_THREADS_LIMIT,
  ).bind(authorId).all()).results || [];
  return json({
    threads: rows.map((row) => ({
      id: Number(row.id),
      body: String(row.body ?? ""),
      board: row.board || "general",
      createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
    })),
  });
}

// Batch I items 5 + 6: the profile header decoration a member picks (plain,
// a tint from their own avatar, or a static pattern). Opt-in: no
// profile_header_styles row (migration 0084) means plain. PUT
// /api/me/profile-header is the only write — signed in, CSRF-checked
// (requireUser), not banned, rate-limited on the shared write tier — and ""
// deletes the row. The value is one key from PROFILE_HEADER_STYLES, never
// free text; reads ride the profile payload (api/profiles.ts).

const HEADER_STYLE_INVALID = "Pick one of the listed profile header styles.";

// The stored style, or "" when the member never picked one.
export async function readProfileHeader(db: ForumDb, userId: unknown): Promise<string> {
  const row = await db.prepare("SELECT header_style FROM profile_header_styles WHERE user_id = ? LIMIT 1")
    .bind(Number(userId)).first();
  const style = row ? String(row.header_style) : "";
  return PROFILE_HEADER_STYLES.includes(style) ? style : "";
}

export async function handleProfileHeaderRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path !== "/api/me/profile-header" || method !== "PUT") return null;
  const session = await requireUser(request, env);
  const userId = Number(session.user.id);
  await assertCanPublish(env, userId);
  await assertNotKidAccount(env, userId);
  await rateLimit(request, env, "write", String(userId));
  const body = await readJson(request);
  const style = body ? body.style : undefined;
  if (typeof style !== "string" || !PROFILE_HEADER_STYLES.includes(style)) {
    throw new HttpError(400, HEADER_STYLE_INVALID);
  }
  const db = forumDb(env);
  if (style === "") {
    await db.prepare("DELETE FROM profile_header_styles WHERE user_id = ?").bind(userId).run();
    return json({ style: "" });
  }
  await db.prepare(
    "INSERT INTO profile_header_styles (user_id, header_style, updated_at) VALUES (?, ?, ?) " +
    "ON CONFLICT(user_id) DO UPDATE SET header_style = excluded.header_style, updated_at = excluded.updated_at",
  ).bind(userId, style, nowSeconds()).run();
  return json({ style });
}
