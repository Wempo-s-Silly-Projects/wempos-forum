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

// Notifications: the routes, and the statements other writes spread into
// their own batch (a reply insert, a mention scan). Rows are recipient-only
// data throughout.
import { db, nowSeconds } from "./core/db.js";
import { assertNotBanned, requireSignedInRead, requireUser } from "./core/auth.js";
import { HttpError } from "./core/errors.js";
import { json, rateLimit, readJson } from "./core/http.js";
import { maskedExcerpt } from "./core/spoilers.js";
import { ACTIVE_BAN_SQL, VIEWABLE_POST_BINDS, viewablePostSql } from "./core/visibility.js";

const NOTIFICATIONS_PER_USER = 50;
export const LABEL_MAX = 200;
const PREVIEW_CHARS = 80;

// The kinds a member can mute (migration 0068), one per creating path:
//   reply          a reply to your post or reply;
//   subscription   a reply in a thread you subscribed to;
//   mention        an @mention in a post or reply;
//   follow_thread  a new thread from someone you follow;
//   invite_joined  a friend joined with your invite link.
// Appeal outcomes have no kind: they're safety notices and always land.
export const NOTIFICATION_KINDS = Object.freeze(["reply", "subscription", "mention", "follow_thread", "invite_joined"]);
const MAX_PREFS_ENTRIES = NOTIFICATION_KINDS.length * 4;

/**
 * "The recipient muted this kind", for an INSERT ... SELECT's WHERE. The kind
 * is an allowlist literal, so it binds nothing; `recipientExpr` is a column
 * or a "?" the caller binds.
 */
export function mutedKindSql(recipientExpr, kind) {
  if (!NOTIFICATION_KINDS.includes(kind)) throw new Error("unknown notification kind: " + kind);
  return "EXISTS (SELECT 1 FROM notification_prefs np WHERE np.user_id = " + recipientExpr +
    " AND instr(',' || np.muted || ',', '," + kind + ",') > 0)";
}

/**
 * "The recipient muted this post's thread" (migration 0071). The root
 * resolves in SQL: the post itself, its parent, or its grandparent (replies
 * go two deep). Each argument is used once. Label-only rows never mute.
 */
export function mutedThreadSql(recipientExpr, postExpr) {
  return "EXISTS (SELECT 1 FROM posts mt_p LEFT JOIN posts mt_parent ON mt_parent.id = mt_p.parent_id " +
    "JOIN thread_mutes tm ON tm.user_id = " + recipientExpr +
    " AND tm.post_id = COALESCE(mt_parent.parent_id, mt_parent.id, mt_p.id) WHERE mt_p.id = " + postExpr + ")";
}

/** "The recipient muted the board this root post is in". Both are columns; binds nothing. */
export function mutedBoardSql(recipientExpr, rootPostExpr) {
  return "EXISTS (SELECT 1 FROM posts bm_p JOIN board_watches bm ON bm.user_id = " + recipientExpr +
    " AND bm.board = COALESCE(bm_p.board, 'general') AND bm.level = 'mute' WHERE bm_p.id = " + rootPostExpr + ")";
}

// One row per (recipient, reply): the batch that inserts the reply already
// checked the target and the author, so this guard is about duplicates from
// retries. Then the kind mute and the thread mute. 9 binds unlabelled, 10
// labelled.
const insertNotificationSql = (kind, withLabel) =>
  "INSERT INTO notifications (user_id, target_post_id, reply_id, created_at" + (withLabel ? ", label" : "") + ") " +
    "SELECT ?, ?, ?, ?" + (withLabel ? ", ?" : "") + " WHERE NOT EXISTS (" +
    "SELECT 1 FROM notifications WHERE user_id = ? AND reply_id = ? LIMIT 1) AND NOT " + mutedKindSql("?", kind) +
    " AND NOT " + mutedThreadSql("?", "?");

const INSERT_SQL_BY_KIND = new Map(NOTIFICATION_KINDS.map((kind) =>
  [kind, Object.freeze({ plain: insertNotificationSql(kind, false), labelled: insertNotificationSql(kind, true) })]));

function insertSqlFor(kind) {
  const sql = INSERT_SQL_BY_KIND.get(kind);
  if (!sql) throw new Error("unknown notification kind: " + kind);
  return sql;
}

export const PRUNE_NOTIFICATIONS_SQL =
  "DELETE FROM notifications WHERE user_id = ? AND id NOT IN (" +
    "SELECT id FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT " + NOTIFICATIONS_PER_USER + ")";

const NOTIFICATION_COLUMNS =
  "SELECT n.id, n.target_post_id, n.reply_id, n.created_at, n.read_at, n.label, " +
    "(SELECT body FROM posts WHERE id = n.reply_id) AS reply_body FROM notifications n WHERE n.user_id = ?";

// Staff read every row, so desk work never breaks.
const NOTIFICATION_SELECT = NOTIFICATION_COLUMNS + " ORDER BY n.id DESC LIMIT " + NOTIFICATIONS_PER_USER;

// Label-only rows that name an actor ("You were mentioned by X in chat",
// "Your friend X joined using your invite link") drop while that member is
// actively banned or in a block pair with the recipient, read-time like
// every other row, so an unban or unblock brings them back with no write.
// The chat room is gone; its old rows still follow this.
const CHAT_MENTION_PREFIX = "You were mentioned by ";
const CHAT_MENTION_SUFFIX = " in chat";
const INVITE_JOIN_PREFIX = "Your friend ";
const INVITE_JOIN_SUFFIX = " joined using your invite link";
export const inviteJoinLabel = (username) => INVITE_JOIN_PREFIX + username + INVITE_JOIN_SUFFIX;

const labelActorHiddenSql = (prefix, suffix) =>
  "(n.label LIKE '" + prefix + "%" + suffix + "' AND EXISTS (SELECT 1 FROM users au " +
  "WHERE au.username_key = lower(substr(n.label, " + (prefix.length + 1) + ", length(n.label) - " +
  (prefix.length + suffix.length) + ")) AND (" + ACTIVE_BAN_SQL("au.id") +
  " OR EXISTS (SELECT 1 FROM blocks bk WHERE (bk.blocker_id = n.user_id AND bk.blocked_id = au.id) " +
  "OR (bk.blocked_id = n.user_id AND bk.blocker_id = au.id)))))";

// Members see a post-targeted row only while they could view the post
// itself (the reply, its parent and root public, author unbanned, no block
// pair). Its label and the unread badge go with it. Removal requests
// (takeitdown:) are the desk's, also in an app without the admin tools.
const MEMBER_ROW_FILTER =
  "((n.reply_id IS NULL AND NOT " + labelActorHiddenSql(CHAT_MENTION_PREFIX, CHAT_MENTION_SUFFIX) +
  " AND NOT " + labelActorHiddenSql(INVITE_JOIN_PREFIX, INVITE_JOIN_SUFFIX) + " AND COALESCE(n.label, '') NOT LIKE 'takeitdown:%') OR " + viewablePostSql("n.reply_id") + ")";
const NOTIFICATION_SELECT_FILTERED =
  NOTIFICATION_COLUMNS + " AND " + MEMBER_ROW_FILTER + " ORDER BY n.id DESC LIMIT " + NOTIFICATIONS_PER_USER;
const memberBinds = (userId) => [userId, ...Array(VIEWABLE_POST_BINDS).fill(userId)];
const isStaffRole = (role) => role === "owner" || role === "admin";

/** "dsa:hidden:<post id>:" tells an author their post was hidden (dsa-reports.js). Older rows may have more behind it, which isn't theirs to read. */
export const DSA_HIDDEN_LABEL = "dsa:hidden:";
const withoutDetails = (label) => (label.startsWith(DSA_HIDDEN_LABEL) ? `${label.split(":", 3).join(":")}:` : label);

function publicNotification(row) {
  const hasTarget = row.target_post_id !== null && row.target_post_id !== undefined;
  return {
    id: Number(row.id),
    // null = a label-only row (appeal outcome, chat ping): nowhere to go.
    targetPostId: hasTarget ? Number(row.target_post_id) : null,
    replyId: hasTarget ? Number(row.reply_id) : null,
    createdAt: new Date(Number(row.created_at) * 1000).toISOString(),
    read: row.read_at !== null && row.read_at !== undefined,
    // Spoilers masked before the cut, at output only.
    postPreview: maskedExcerpt(String(row.reply_body || ""), PREVIEW_CHARS),
    // Server-written copy only; the browser draws it with textContent.
    label: row.label !== null && row.label !== undefined ? withoutDetails(String(row.label)) : null,
  };
}

/** The reply notification for a reply batch: none for a missing recipient or your own reply. */
export function notificationBatchStatements(database, recipientId, replyAuthorId, targetPostId, replyId, now) {
  if (recipientId === null || Number(recipientId) === Number(replyAuthorId)) return [];
  return [
    database.prepare(insertSqlFor("reply").plain)
      .bind(recipientId, targetPostId, replyId, now, recipientId, replyId, recipientId, recipientId, replyId),
    database.prepare(PRUNE_NOTIFICATIONS_SQL).bind(recipientId, recipientId),
  ];
}

/**
 * One guarded INSERT plus one pruning DELETE per unique, valid recipient.
 * Caller-side exclusions (the reply's author, self-mentions) come first.
 */
export function fanOutStatements(database, recipientIds, { targetPostId, replyId, now, label, kind }) {
  const hasLabel = typeof label === "string" && label.length > 0;
  // Labels are server copy; a runaway one is a caller bug, so refuse loudly.
  if (hasLabel && label.length > LABEL_MAX) throw new HttpError(500, "notification label too long.");
  const sql = hasLabel ? insertSqlFor(kind).labelled : insertSqlFor(kind).plain;
  const statements = [];
  const seen = new Set();
  for (const rawId of recipientIds || []) {
    const recipientId = Number(rawId);
    if (!Number.isSafeInteger(recipientId) || recipientId < 1 || seen.has(recipientId)) continue;
    seen.add(recipientId);
    const head = hasLabel ? [recipientId, targetPostId, replyId, now, label] : [recipientId, targetPostId, replyId, now];
    statements.push(
      database.prepare(sql).bind(...head, recipientId, replyId, recipientId, recipientId, replyId),
      database.prepare(PRUNE_NOTIFICATIONS_SQL).bind(recipientId, recipientId),
    );
  }
  return statements;
}

/**
 * One ping about a post or reply for a whole list of members, in two
 * statements however long the list. `who` is a query with one user_id column
 * and its binds. Anyone already told about this post, or who muted it, is
 * left out. Nothing goes out while the post isn't public.
 */
export function pingMany(database, who, { targetPostId, replyId, now, label = null, except = null }) {
  return [
    database.prepare(
      "INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) " +
        `SELECT e.user_id, ?, p.id, ?, ? FROM posts p JOIN (${who.sql}) e WHERE p.id = ? AND p.visibility = 'public' ` +
        `AND e.user_id IS NOT ? AND NOT ${ACTIVE_BAN_SQL("p.author_id")} ` +
        "AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.user_id = e.user_id AND n.reply_id = p.id) " +
        `AND NOT ${mutedThreadSql("e.user_id", "p.id")}`,
    ).bind(targetPostId, now, label, ...who.binds, replyId, except),
    database.prepare(
      // Finds each member's 51st newest once, then trims from there down. Tied to
      // the notification row instead, it would read millions for a big list.
      `DELETE FROM notifications WHERE id IN (SELECT n.id FROM (${who.sql}) who JOIN notifications n ON n.user_id = who.user_id ` +
        "AND n.id <= (SELECT cut.id FROM notifications cut WHERE cut.user_id = who.user_id " +
        `ORDER BY cut.id DESC LIMIT 1 OFFSET ${NOTIFICATIONS_PER_USER}))`,
    ).bind(...who.binds),
  ];
}

/**
 * A label-only row with no post target. With a kind it respects the
 * recipient's mute; without one it's a safety notice that always lands.
 */
export function notifyStatement(database, userId, label, kind = null) {
  const capped = String(label).slice(0, LABEL_MAX);
  if (kind === null) {
    return database.prepare("INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) VALUES (?, NULL, NULL, ?, ?)")
      .bind(userId, nowSeconds(), capped);
  }
  return database.prepare(
    "INSERT INTO notifications (user_id, target_post_id, reply_id, created_at, label) SELECT ?, NULL, NULL, ?, ? WHERE NOT " + mutedKindSql("?", kind),
  ).bind(userId, nowSeconds(), capped, userId);
}

// Stored list -> allowlist order; a kind retired later just stops counting.
const parseMuted = (stored) => {
  const entries = new Set(String(stored ?? "").split(","));
  return NOTIFICATION_KINDS.filter((kind) => entries.has(kind));
};

function validMuted(body) {
  const muted = body?.muted;
  if (!Array.isArray(muted) || muted.length > MAX_PREFS_ENTRIES) throw new HttpError(400, "send the list of notification kinds to mute.");
  if (muted.some((kind) => typeof kind !== "string" || !NOTIFICATION_KINDS.includes(kind))) {
    throw new HttpError(400, "that kind of notification can't be muted.");
  }
  return NOTIFICATION_KINDS.filter((kind) => muted.includes(kind));
}

async function readPrefs(env, userId) {
  const row = await db(env).prepare("SELECT muted FROM notification_prefs WHERE user_id = ? LIMIT 1").bind(userId).first();
  return { kinds: [...NOTIFICATION_KINDS], muted: parseMuted(row?.muted) };
}

const METHOD_NOT_SUPPORTED = "that method isn't supported.";

async function handleNotificationPrefsRoute(request, env, method) {
  if (method === "GET") {
    const session = await requireSignedInRead(request, env);
    return json(await readPrefs(env, Number(session.user.id)));
  }
  if (method !== "PUT") throw new HttpError(405, METHOD_NOT_SUPPORTED);
  const session = await requireUser(request, env);
  const userId = Number(session.user.id);
  await assertNotBanned(env, userId);
  await rateLimit(request, env, "write", String(userId));
  const muted = validMuted(await readJson(request));
  await db(env).prepare(
    "INSERT INTO notification_prefs (user_id, muted, updated_at) VALUES (?, ?, ?) " +
      "ON CONFLICT(user_id) DO UPDATE SET muted = excluded.muted, updated_at = excluded.updated_at",
  ).bind(userId, muted.join(","), nowSeconds()).run();
  return json({ kinds: [...NOTIFICATION_KINDS], muted });
}

/** The unread badge: the same rows the list shows. */
export async function unreadCount(env, userId, role = null) {
  const statement = isStaffRole(role)
    ? db(env).prepare("SELECT COUNT(*) AS unread FROM notifications WHERE user_id = ? AND read_at IS NULL").bind(userId)
    : db(env).prepare("SELECT COUNT(*) AS unread FROM notifications n WHERE n.user_id = ? AND " + MEMBER_ROW_FILTER + " AND n.read_at IS NULL")
      .bind(...memberBinds(userId));
  const row = await statement.first();
  return row ? Number(row.unread) : 0;
}

const positiveId = (text) => {
  const id = Number(text);
  return Number.isSafeInteger(id) && id >= 1 ? id : null;
};

async function markRead(request, env, method, sql, bindsFor) {
  if (method !== "POST") throw new HttpError(405, METHOD_NOT_SUPPORTED);
  const session = await requireUser(request, env);
  // Own rows only; nothing to change (missing, someone else's, already read)
  // still succeeds, so these calls are idempotent.
  await db(env).prepare(sql).bind(nowSeconds(), ...bindsFor(session.user.id)).run();
  return json({ ok: true });
}

export async function handleNotificationsRoutes(request, env, url, path, method) {
  if (path === "/api/me/notification-prefs") return handleNotificationPrefsRoute(request, env, method);
  if (path === "/api/me/notifications") {
    if (method !== "GET") throw new HttpError(405, METHOD_NOT_SUPPORTED);
    const session = await requireSignedInRead(request, env);
    const statement = isStaffRole(session.user.role)
      ? db(env).prepare(NOTIFICATION_SELECT).bind(session.user.id)
      : db(env).prepare(NOTIFICATION_SELECT_FILTERED).bind(...memberBinds(session.user.id));
    const { results } = await statement.all();
    return json({ notifications: (results || []).map(publicNotification) });
  }
  const readOne = path.match(/^\/api\/me\/notifications\/([0-9]+)\/read$/);
  if (readOne) {
    const id = positiveId(readOne[1]);
    if (id === null) return null;
    return markRead(request, env, method, "UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL", (userId) => [id, userId]);
  }
  if (path === "/api/me/notifications/read-all") {
    return markRead(request, env, method, "UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL", (userId) => [userId]);
  }
  // A grouped thread row marks every label-less reply notification for that
  // thread read. Labelled rows (mentions, appeal outcomes) stay as they are;
  // the inner LIMIT bounds the write.
  const readThread = path.match(/^\/api\/me\/notifications\/read-thread\/([0-9]+)$/);
  if (readThread) {
    const postId = positiveId(readThread[1]);
    if (postId === null) return null;
    return markRead(request, env, method,
      "UPDATE notifications SET read_at = ? WHERE id IN (SELECT id FROM notifications WHERE user_id = ? AND " +
        "target_post_id = ? AND read_at IS NULL AND label IS NULL LIMIT " + NOTIFICATIONS_PER_USER + ")",
      (userId) => [userId, postId]);
  }
  return null;
}
