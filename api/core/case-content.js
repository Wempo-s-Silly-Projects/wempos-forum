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

// The content an infraction is about: a copy for the case, and what taking it
// down and bringing it back does. Each thing a case does to content is a row
// in mod_case_effects, so that overturning the case undoes that and no more.
//
//   post, reply    hidden, with the case's hold on it; can come back
//   profile        the field is emptied, with a hold; can come back
//   lobby, wall    the message is deleted; can't come back
//   dm             only a copy, and only from a conversation that one of its
//                  two members reported. Group messages can't be reported yet,
//                  so they can't be attached either.
import { CASE_ID_SQL } from "./bans.js";
import { HttpError } from "./errors.js";
import { closeReports, hidePosts, releaseHold, showUnheldPosts, thesePosts } from "./holds.js";
import { forgetHiddenAnswer } from "../solved.js";

const SNAPSHOT_CHARS = 4750;
const MESSAGE_TABLES = Object.freeze({ lobby: { table: "chat_messages", author: "user_id" }, wall: { table: "wall_posts", author: "author_id" } });
const FIELD_COLUMNS = Object.freeze({ bio: "bio", custom_css: "approved_css" });

const notTheirs = () => new HttpError(404, "that content isn't this member's.");
const notReported = () => new HttpError(404, "only reported messages can be attached.");
const copyOf = (text) => (typeof text === "string" ? text.slice(0, SNAPSHOT_CHARS) : null);
const onlyCopy = (contentKind, text) => ({ contentKind, snapshot: copyOf(text), removed: false, postId: null, statements: [] });

const THE_HOLD = (target) => `(SELECT id FROM mod_holds WHERE ${target} AND holder_kind = 'case' AND holder_id = ${CASE_ID_SQL} AND released_at IS NULL)`;

function effect(database, publicId, { kind, table, id, field = null, before, version = null, hold = null }, now) {
  return database.prepare(
    "INSERT INTO mod_case_effects (case_id, hold_id, kind, target_table, target_id, target_field, before_value, target_version, applied_at) " +
      `VALUES (${CASE_ID_SQL}, ${hold ? THE_HOLD(hold.sql) : "NULL"}, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(publicId, ...(hold ? [...hold.binds, publicId] : []), kind, table, id, field, before, version, now);
}

async function postContent({ database, userId, publicId, remove, now }, { contentId }) {
  const post = await database.prepare("SELECT id, author_id, parent_id, body, visibility, staged_at, COALESCE(edited_at, created_at) AS version FROM posts WHERE id = ?")
    .bind(contentId).first();
  if (!post || Number(post.author_id) !== userId) throw notTheirs();
  const contentKind = post.parent_id === null ? "post" : "reply";
  if (!remove || post.staged_at !== null) return onlyCopy(contentKind, post.body);
  const thisPost = thesePosts([contentId]);
  return {
    contentKind, snapshot: copyOf(post.body), removed: true, postId: contentId,
    statements: [
      ...hidePosts(database, thisPost, { kind: "case", idSql: CASE_ID_SQL, idBinds: [publicId] }, now),
      effect(database, publicId, {
        kind: contentKind === "post" ? "hide_post" : "hide_reply", table: "posts", id: contentId, before: post.visibility, version: String(post.version),
        hold: { sql: "target_kind IN ('post', 'reply') AND target_id = ?", binds: [contentId] },
      }, now),
      ...closeReports(database, thisPost, null, now),
    ],
  };
}

async function messageContent({ database, userId, publicId, remove, now }, { contentKind, contentId }) {
  const { table, author } = MESSAGE_TABLES[contentKind];
  const message = await database.prepare(`SELECT ${author} AS author_id, body FROM ${table} WHERE id = ?`).bind(contentId).first();
  if (!message || Number(message.author_id) !== userId) throw notTheirs();
  const copy = onlyCopy(contentKind, message.body);
  if (!remove) return copy;
  return {
    ...copy, removed: true,
    statements: [
      database.prepare(`DELETE FROM ${table} WHERE id = ?`).bind(contentId),
      effect(database, publicId, { kind: "remove_message", table, id: contentId, before: copy.snapshot }, now),
    ],
  };
}

async function directMessage({ database, userId }, { contentId }) {
  const message = await database.prepare(
    "SELECT user_id, body FROM dm_messages m WHERE id = ? AND EXISTS (SELECT 1 FROM dm_reports r WHERE r.thread_id = m.thread_id)",
  ).bind(contentId).first();
  if (!message || Number(message.user_id) !== userId) throw notReported();
  return onlyCopy("dm", message.body);
}

const HELD_FIELD = "EXISTS (SELECT 1 FROM mod_holds WHERE target_kind = 'profile_field' AND target_id = ? AND target_field = ? AND released_at IS NULL)";

// Puts a field back as it was, once nobody wants it empty any more.
const restoreField = (database, userId, field, value, now) => (field === "status"
  ? database.prepare(`INSERT OR IGNORE INTO user_status (user_id, text, emoji, expires_at, updated_at) SELECT ?, ?, '', NULL, ? WHERE NOT ${HELD_FIELD}`)
    .bind(userId, value, now, userId, field)
  : database.prepare(`UPDATE users SET ${FIELD_COLUMNS[field]} = ? WHERE id = ? AND COALESCE(${FIELD_COLUMNS[field]}, '') = '' AND NOT ${HELD_FIELD}`)
    .bind(value, userId, userId, field));

const emptyField = (database, userId, field) => (field === "status"
  ? database.prepare("DELETE FROM user_status WHERE user_id = ?").bind(userId)
  : database.prepare(`UPDATE users SET ${FIELD_COLUMNS[field]} = '' WHERE id = ?`).bind(userId));

async function profileContent({ database, userId, publicId, remove, now }, { contentId, field }) {
  if (contentId !== userId) throw notTheirs();
  const row = await database.prepare(field === "status"
    ? "SELECT text AS value FROM user_status WHERE user_id = ?"
    : `SELECT ${FIELD_COLUMNS[field]} AS value FROM users WHERE id = ?`).bind(userId).first();
  const value = row?.value ?? "";
  if (!remove || !value) return onlyCopy("profile", value);
  return {
    ...onlyCopy("profile", value), removed: true,
    statements: [
      emptyField(database, userId, field),
      database.prepare(
        "INSERT OR IGNORE INTO mod_holds (target_kind, target_id, target_field, holder_kind, holder_id, created_at) " +
          `VALUES ('profile_field', ?, ?, 'case', ${CASE_ID_SQL}, ?)`,
      ).bind(userId, field, publicId, now),
      effect(database, publicId, {
        kind: "clear_profile_field", table: field === "status" ? "user_status" : "users", id: userId, field, before: value, version: "",
        hold: { sql: "target_kind = 'profile_field' AND target_id = ? AND target_field = ?", binds: [userId, field] },
      }, now),
    ],
  };
}

const PLANS = Object.freeze({
  post: postContent, reply: postContent, lobby: messageContent, wall: messageContent, dm: directMessage, profile: profileContent,
  group_dm: () => { throw notReported(); },
});

/**
 * Reads what an infraction is about, which has to be this member's. Gives the
 * copy to keep and, with `remove`, the statements that take it down. They run
 * after the case itself was written, in the same batch.
 */
export const contentPlan = (about, infraction) =>
  (infraction.contentKind ? PLANS[infraction.contentKind](about, infraction) : onlyCopy(null, null));

// ---- undoing ----------------------------------------------------------------------

/** What a case did and didn't undo yet, with how that content is now. */
export const EFFECTS_NOW_SQL =
  "SELECT e.*, p.visibility, COALESCE(p.edited_at, p.created_at) AS post_version, " +
    "CASE e.target_field WHEN 'status' THEN s.text WHEN 'bio' THEN u.bio ELSE u.approved_css END AS field_value, " +
    "(SELECT COUNT(*) FROM mod_holds h WHERE h.target_id = e.target_id AND h.released_at IS NULL AND h.id <> COALESCE(e.hold_id, 0) " +
    "AND CASE WHEN e.target_field IS NULL THEN h.target_kind IN ('post', 'reply') ELSE h.target_kind = 'profile_field' AND h.target_field = e.target_field END) AS other_holds " +
    "FROM mod_case_effects e LEFT JOIN posts p ON e.target_table = 'posts' AND p.id = e.target_id " +
    "LEFT JOIN users u ON e.kind = 'clear_profile_field' AND u.id = e.target_id LEFT JOIN user_status s ON e.kind = 'clear_profile_field' AND s.user_id = e.target_id " +
    "WHERE e.case_id = ? AND e.reverted_at IS NULL ORDER BY e.id";

function whyNot(row) {
  if (row.kind === "remove_message") return "not_restorable";
  const changed = row.kind === "clear_profile_field"
    ? Boolean(row.field_value)
    : row.visibility !== "hidden" || String(row.post_version) !== row.target_version;
  if (changed) return "changed_since";
  return Number(row.other_holds) > 0 ? "held_by_other" : null;
}

/**
 * Undoes one row of EFFECTS_NOW_SQL (not the bans): the statements, and why it
 * can't come back, if it can't. Content that changed since stays as it is, and
 * content that someone else still wants hidden stays hidden. That last one is
 * asked again while writing, because the other hold may be let go by then.
 */
export function undoContent(database, row, staffId, now) {
  const skipped = whyNot(row);
  const id = Number(row.target_id);
  const thisPost = thesePosts([id]);
  const mayComeBack = skipped === null || skipped === "held_by_other";
  const bringBack = () => (row.kind === "clear_profile_field"
    ? [restoreField(database, id, row.target_field, row.before_value ?? "", now)]
    : [forgetHiddenAnswer(database, id), showUnheldPosts(database, thisPost)]);
  return {
    skipped,
    postId: mayComeBack && row.target_table === "posts" ? id : null,
    statements: [
      ...(row.hold_id === null ? [] : [releaseHold(database, Number(row.hold_id), staffId, "case overturned", now)]),
      ...(mayComeBack ? bringBack() : []),
    ],
  };
}
