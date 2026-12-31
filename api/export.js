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

// "Download my data": GET /api/me/export, one JSON file of what the member
// wrote and set here, and nothing else.
//
// Every query is keyed on the member's own id and names its columns, so a
// password hash, 2FA secret, token, IP or image can't ride along. Other
// people's words stay out: bookmarks and follows are post ids only, messages
// are the ones this member wrote, blocks are only the ones they made.
import { requireSignedInRead } from "./core/auth.js";
import { db } from "./core/db.js";
import { json, rateLimit } from "./core/http.js";
import { readMemberFactsForExport } from "./core/member-facts.js";
import { mimeSql } from "./core/poly-world.js";
import { SOCIAL_PLATFORMS, socialsFromRow } from "./core/shapers.js";
import { readSignupConsentRecord } from "./core/signup-consent.js";
import { normalizeTotpAlgorithm } from "./core/totp.js";
import { wordsForExport } from "./picture-words.js";
import { readProfileHeader } from "./profiles.js";
import { readPronouns } from "./pronouns.js";
import { pushForExport } from "./push.js";
import { recoveryEmailForExport } from "./recovery-email.js";

const iso = (seconds) => (seconds === null || seconds === undefined ? null : new Date(Number(seconds) * 1000).toISOString());

const messageOf = (row, extra) => ({ id: Number(row.id), ...extra, body: row.body, sentAt: iso(row.created_at) });

// The chat is gone from the forum; what members wrote there is still theirs.
// Two message stores share one section, newest first, under one cap.
const DIRECT_MESSAGES = Object.freeze([
  {
    sql: "SELECT m.id, m.body, m.created_at, u.username AS with_username FROM dm_messages m JOIN dm_threads t ON t.id = m.thread_id " +
      "LEFT JOIN users u ON u.id = CASE WHEN t.user_a = ?1 THEN t.user_b ELSE t.user_a END WHERE m.user_id = ?1 ORDER BY m.id DESC",
    shape: (row) => ({ kind: "direct", ...messageOf(row, { with: row.with_username ?? null, groupName: null }) }),
  },
  {
    sql: "SELECT m.id, m.body, m.created_at, g.name AS group_name FROM dm_group_messages m " +
      "LEFT JOIN dm_groups g ON g.id = m.group_id WHERE m.user_id = ?1 ORDER BY m.id DESC",
    shape: (row) => ({ kind: "group", ...messageOf(row, { with: null, groupName: row.group_name ?? null }) }),
  },
]);

// Each section: its name, the most rows it holds, and where they come from.
// ?1 is the member's id.
export const EXPORT_SECTIONS = Object.freeze([
  {
    name: "posts", cap: 2000,
    sql: "SELECT id, parent_id, board, body, visibility, created_at, edited_at FROM posts WHERE author_id = ?1 ORDER BY id DESC",
    shape: (row) => ({
      id: Number(row.id), parentId: row.parent_id === null ? null : Number(row.parent_id), board: row.board,
      visibility: row.visibility, body: row.body, createdAt: iso(row.created_at), editedAt: iso(row.edited_at),
    }),
  },
  {
    name: "bookmarks", cap: 1000,
    sql: "SELECT post_id, created_at FROM bookmarks WHERE user_id = ?1 ORDER BY created_at DESC, post_id DESC",
    shape: (row) => ({ postId: Number(row.post_id), savedAt: iso(row.created_at) }),
  },
  {
    name: "followedThreads", cap: 1000,
    sql: "SELECT post_id, created_at FROM thread_subscriptions WHERE user_id = ?1 ORDER BY created_at DESC, post_id DESC",
    shape: (row) => ({ postId: Number(row.post_id), followedAt: iso(row.created_at) }),
  },
  {
    name: "blocks", cap: 1000,
    sql: "SELECT u.id, u.username, b.created_at FROM blocks b JOIN users u ON u.id = b.blocked_id " +
      "WHERE b.blocker_id = ?1 ORDER BY b.created_at DESC, u.id DESC",
    shape: (row) => ({ id: Number(row.id), username: row.username, blockedAt: iso(row.created_at) }),
  },
  {
    name: "wallPosts", cap: 1000,
    sql: "SELECT w.id, w.body, w.created_at, u.username AS wall_owner FROM wall_posts w " +
      "LEFT JOIN users u ON u.id = w.owner_id WHERE w.author_id = ?1 ORDER BY w.id DESC",
    shape: (row) => ({ id: Number(row.id), wallOwner: row.wall_owner ?? null, body: row.body, createdAt: iso(row.created_at) }),
  },
  {
    name: "chatMessages", cap: 2000,
    sql: "SELECT id, body, created_at FROM chat_messages WHERE user_id = ?1 ORDER BY id DESC",
    shape: (row) => messageOf(row, {}),
  },
  { name: "directMessages", cap: 2000, sources: DIRECT_MESSAGES },
  {
    name: "dmReactions", cap: 2000,
    sql: "SELECT message_id, emoji, created_at FROM dm_message_reactions WHERE user_id = ?1 ORDER BY created_at DESC, message_id DESC",
    shape: (row) => ({ messageId: Number(row.message_id), value: row.emoji, reactedAt: iso(row.created_at) }),
  },
  // Notes and saved searches were removed from the forum; the rows are still theirs.
  {
    name: "privateNotes", cap: 1000,
    sql: "SELECT u.username AS subject, n.body, n.updated_at FROM private_notes n JOIN users u ON u.id = n.subject_id " +
      "WHERE n.owner_id = ?1 ORDER BY n.updated_at DESC, n.subject_id DESC",
    shape: (row) => ({ subject: row.subject, body: row.body, updatedAt: iso(row.updated_at) }),
  },
  {
    name: "savedSearches", cap: 20,
    sql: "SELECT name, q, by_username, in_scope, created_at FROM saved_searches WHERE owner_id = ?1 ORDER BY created_at DESC, id DESC",
    shape: (row) => ({ name: row.name, q: row.q, by: row.by_username ?? null, in: row.in_scope ?? null, createdAt: iso(row.created_at) }),
  },
  {
    name: "threadSummaries", cap: 2000,
    sql: "SELECT post_id, body, updated_at FROM thread_summaries WHERE updated_by = ?1 ORDER BY updated_at DESC, post_id DESC",
    shape: (row) => ({ postId: Number(row.post_id), body: row.body, updatedAt: iso(row.updated_at) }),
  },
  // Ids only: the page fetches each image itself. Picked GIFs are someone else's.
  {
    name: "uploads", cap: 500,
    sql: `SELECT id, post_id, status, ${mimeSql("attachments")} AS mime, created_at, description FROM attachments WHERE created_by = ?1 AND source_kind <> 'gif' ` +
      "AND status <> 'rejected' ORDER BY created_at DESC, id DESC",
    shape: (row) => ({ id: row.id, postId: Number(row.post_id), status: row.status, mime: row.mime, description: row.description ?? null, uploadedAt: iso(row.created_at) }),
  },
  {
    name: "drafts", cap: 1000,
    sql: "SELECT draft_key, body, updated_at FROM user_drafts WHERE user_id = ?1 ORDER BY updated_at DESC, draft_key DESC",
    shape: (row) => ({ key: row.draft_key, body: row.body, savedAt: iso(row.updated_at) }),
  },
  // Private answers too: it's their own data.
  {
    name: "aboutMe", cap: 20,
    sql: "SELECT f.label, v.value, v.updated_at FROM user_field_values v JOIN user_fields f ON f.id = v.field_id " +
      "WHERE v.user_id = ?1 ORDER BY f.position, f.id",
    shape: (row) => ({ field: row.label, value: row.value, updatedAt: iso(row.updated_at) }),
  },
  {
    name: "policies", cap: 1000,
    sql: "SELECT post_id, version, accepted_at FROM policy_acceptances WHERE user_id = ?1 ORDER BY accepted_at DESC, post_id DESC",
    shape: (row) => ({ postId: Number(row.post_id), version: Number(row.version), acceptedAt: iso(row.accepted_at) }),
  },
  {
    name: "boardWatches", cap: 50,
    sql: "SELECT board, level, updated_at FROM board_watches WHERE user_id = ?1 ORDER BY board",
    shape: (row) => ({ board: row.board, level: row.level, updatedAt: iso(row.updated_at) }),
  },
  {
    name: "menuLinks", cap: 10,
    sql: "SELECT label, href, created_at FROM sidebar_links WHERE user_id = ?1 ORDER BY position, id",
    shape: (row) => ({ label: row.label, href: row.href, createdAt: iso(row.created_at) }),
  },
]);

// One row past the cap in any source says the section was cut short.
function sectionFrom({ cap }, sources, results) {
  const found = sources.flatMap(({ shape }, index) =>
    (results[index].results ?? []).map((row) => ({ at: Number(row.created_at), item: shape(row) })));
  const ordered = sources.length > 1 ? found.toSorted((a, b) => b.at - a.at) : found;
  return { items: ordered.slice(0, cap).map(({ item }) => item), truncated: found.length > cap };
}

async function readSections(env, userId) {
  const sections = EXPORT_SECTIONS.map((section) => ({ ...section, sources: section.sources ?? [section] }));
  const results = await db(env).batch(sections.flatMap(({ cap, sources }) =>
    sources.map(({ sql }) => db(env).prepare(sql + " LIMIT ?2").bind(userId, cap + 1))));
  let next = 0;
  return sections.map((section) => {
    const own = results.slice(next, next += section.sources.length);
    return [section.name, sectionFrom(section, section.sources, own)];
  });
}

const PROFILE_COLUMNS = [
  "id", "username", "role", "bio", "profile_accent", "banner_color", "banner_text", "flair", "approved_css", "pending_css",
  "css_status", "polytoria_username", "avatar_status", "created_at", "totp_enabled", ...SOCIAL_PLATFORMS.map(({ column }) => column),
].map((column) => "u." + column).join(", ");

async function readAccount(env, userId) {
  const row = await db(env).prepare(
    `SELECT ${PROFILE_COLUMNS}, p.invisible, a.algorithm FROM users u LEFT JOIN presence p ON p.user_id = u.id ` +
      "LEFT JOIN totp_algorithms a ON a.user_id = u.id WHERE u.id = ? LIMIT 1",
  ).bind(userId).first();
  if (!row) throw new Error("export: the member's own row is missing");
  const twoFactorEnabled = Number(row.totp_enabled) === 1;
  return {
    profile: {
      id: Number(row.id), username: row.username, role: row.role, bio: row.bio, flair: row.flair,
      profileAccent: row.profile_accent, bannerColor: row.banner_color, bannerText: row.banner_text,
      approvedCss: row.approved_css, pendingCss: row.pending_css, cssStatus: row.css_status,
      polytoriaUsername: row.polytoria_username, avatarStatus: row.avatar_status, socials: socialsFromRow(row),
      pronouns: (await readPronouns(db(env), userId)) || null,
      profileHeader: await readProfileHeader(db(env), userId),
      joinedAt: iso(row.created_at),
    },
    settings: {
      twoFactorEnabled,
      twoFactorAlgorithm: twoFactorEnabled ? normalizeTotpAlgorithm(row.algorithm) : null,
      invisibleOnline: Number(row.invisible) === 1,
    },
  };
}

/** Everything the forum keeps about a member, for their download and the parent page. */
export async function buildExport(env, userId) {
  const [account, sections, signupConsent, memberFacts, recoveryEmail, push, pictureWords] = await Promise.all([
    readAccount(env, userId), readSections(env, userId), readSignupConsentRecord(db(env), userId),
    readMemberFactsForExport(db(env), userId), recoveryEmailForExport(env, userId), pushForExport(env, userId),
    wordsForExport(env, userId),
  ]);
  return {
    format: "wempos-forum-export",
    formatVersion: 1,
    exportedAt: new Date().toISOString(),
    caps: Object.fromEntries(EXPORT_SECTIONS.map(({ name, cap }) => [name, cap])),
    truncated: Object.fromEntries(sections.map(([name, { truncated }]) => [name, truncated])),
    ...account,
    settings: { ...account.settings, pushPrefs: push.prefs },
    // Names and times only, not what it takes to reach that phone.
    pushDevices: push.devices,
    signupConsent,
    memberFacts,
    recoveryEmail,
    pictureWords,
    ...Object.fromEntries(sections.map(([name, { items }]) => [name, items])),
  };
}

export async function handleExportRoutes(request, env, url, path, method) {
  if (path !== "/api/me/export" || method !== "GET") return null;
  const { user } = await requireSignedInRead(request, env);
  // A heavy read, so it takes the write limit, per member.
  await rateLimit(request, env, "write", String(user.id));
  // The file name has the id only: no member-chosen text in a header.
  return json(await buildExport(env, Number(user.id)), 200, {
    "Content-Disposition": `attachment; filename="wempos-forum-data-${Number(user.id)}.json"`,
  });
}
