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

// Hidden posts and who wants them hidden. Several can want the same post
// hidden at once: a case, an admin, AutoMod, the reports it got. Each keeps
// one "hold" on it (mod_holds), written in the same batch as the hide, and the
// post comes back only when the last hold is let go and it isn't waiting for
// approval.
//
// Who may let go of which hold:
//   a case's                        nobody here; overturning the case does it
//   a removal request's             nobody (an admin hold with a negative id)
//   the 48-hour removal clock's     nobody; deciding the request does it
//   one the owner placed            the owner
//   any other                       any admin (a reason, unless it's their own)
import { isoTime, rows } from "./db.js";
import { ROLE_OWNER_DB } from "./roles.js";
import { ACTIVE_BAN_SQL, publicChainSql } from "./visibility.js";

/** AutoMod's hold for "enough members reported this". */
export const REPORTED_HOLD_ID = -1;

// The removal clock's holds are AutoMod's too, with an id per request below this.
const CLOCK_HOLDS_BELOW = -1000;
export const clockHolderId = (requestId) => CLOCK_HOLDS_BELOW - requestId;
/** The admin hold a decided removal request leaves on what it took down. */
export const removalHolderId = (requestId) => -requestId;

/** AutoMod's hold on a reply that hung under a hidden one which was deleted. */
const INHERITED_HOLD_ID = -2;

const STILL_HELD = "Someone else still holds that content. Tick their holds and give a reason to release them.";

const noHoldsSql = (id) =>
  `NOT EXISTS (SELECT 1 FROM mod_holds h WHERE h.target_kind IN ('post', 'reply') AND h.target_id = ${id} AND h.released_at IS NULL)`;

/** "Nobody holds this row of posts". */
export const NO_HOLDS_SQL = noHoldsSql("posts.id");
const NOT_AWAITING_STAFF = "NOT EXISTS (SELECT 1 FROM post_approvals pa WHERE pa.post_id = posts.id AND pa.status <> 'approved')";

/** "A guest can read this post, and nobody holds it or what it hangs under". Takes a posts alias. */
export const openAndUnheldSql = (alias) =>
  `${publicChainSql(alias)} AND ${noHoldsSql(`${alias}.id`)} AND (${alias}.parent_id IS NULL OR (${noHoldsSql(`${alias}.parent_id`)} ` +
  `AND NOT EXISTS (SELECT 1 FROM posts above WHERE above.id = ${alias}.parent_id AND above.parent_id IS NOT NULL AND NOT ${noHoldsSql("above.parent_id")})))`;

/** The posts a statement is about: { sql, binds } that lists their ids. */
export const thesePosts = (ids) => ({ sql: "SELECT value FROM json_each(?)", binds: [JSON.stringify(ids)] });

/** A holder: "staff" with their id, "case" with its id or SQL that finds it, "automod". */
const holderSql = ({ idSql = "?", id, idBinds = [id] }) => ({ sql: idSql, binds: idBinds });

/** Keeps the hidden ones of these posts hidden for this holder. Holding twice changes nothing. */
export const holdPosts = (database, posts, holder, now) => holdStatement(database, posts, holder, "hidden", now);

function holdStatement(database, posts, holder, visibility, now) {
  const { sql, binds } = holderSql(holder);
  return database.prepare(
    "INSERT OR IGNORE INTO mod_holds (target_kind, target_id, holder_kind, holder_id, created_at) " +
      `SELECT CASE WHEN parent_id IS NULL THEN 'post' ELSE 'reply' END, id, ?, ${sql}, ? FROM posts WHERE visibility = ? AND id IN (${posts.sql})`,
  ).bind(holder.kind, ...binds, now, visibility, ...posts.binds);
}

/**
 * A post sits in the feed at its newest reply. Once that reply is hidden it
 * goes back to the newest one that is left (or to when it was made). Never
 * moves a post up, and does nothing for ids that aren't replies.
 */
export const settleActivity = (database, posts) => database.prepare(
  "UPDATE posts SET last_activity_at = MIN(COALESCE(last_activity_at, created_at), MAX(created_at, COALESCE((" +
    "SELECT MAX(r.created_at) FROM posts r LEFT JOIN posts above ON above.id = r.parent_id " +
    `WHERE r.visibility = 'public' AND NOT ${ACTIVE_BAN_SQL("r.author_id")} AND (r.parent_id = posts.id OR ` +
    `(above.parent_id = posts.id AND above.visibility = 'public' AND NOT ${ACTIVE_BAN_SQL("above.author_id")}))), 0))) ` +
    "WHERE parent_id IS NULL AND id IN (SELECT COALESCE(above.parent_id, gone.parent_id) FROM posts gone " +
    `JOIN posts above ON above.id = gone.parent_id WHERE gone.id IN (${posts.sql}))`,
).bind(...posts.binds);

const hide = (database, posts) => database.prepare(
  `UPDATE posts SET visibility = 'hidden' WHERE visibility = 'public' AND staged_at IS NULL AND id IN (${posts.sql}) RETURNING id`,
).bind(...posts.binds);

/** Hides these posts for a holder. The first result lists the ids that were public until now. */
export const hidePosts = (database, posts, holder, now) => [
  hide(database, posts),
  holdPosts(database, posts, holder, now),
  settleActivity(database, posts),
];

/**
 * For right before a reply is deleted and the ones under it move up. If people
 * couldn't read it, they couldn't read those either: they stay hidden, each
 * with a hold any admin can let go of.
 */
export function hideRepliesUnderUnreadable(database, replyId, now) {
  const unreadable = `EXISTS (SELECT 1 FROM posts gone WHERE gone.id = ? AND (gone.visibility <> 'public' OR ${ACTIVE_BAN_SQL("gone.author_id")} OR NOT ${noHoldsSql("gone.id")}))`;
  return [
    database.prepare(
      "INSERT OR IGNORE INTO mod_holds (target_kind, target_id, holder_kind, holder_id, created_at) " +
        `SELECT 'reply', id, 'automod', ?, ? FROM posts WHERE parent_id = ? AND ${unreadable}`,
    ).bind(INHERITED_HOLD_ID, now, replyId, replyId),
    database.prepare(`UPDATE posts SET visibility = 'hidden' WHERE parent_id = ? AND ${unreadable}`).bind(replyId, replyId),
  ];
}

/** Every open report on these posts is dealt with, so nobody has to work on it any more. */
export const closeReports = (database, posts, staffId, now) => [
  database.prepare(`UPDATE reports SET status = 'actioned', resolved_at = ?, resolved_by = ? WHERE status = 'open' AND post_id IN (${posts.sql})`)
    .bind(now, staffId, ...posts.binds),
  database.prepare(`DELETE FROM report_claims WHERE report_id IN (SELECT id FROM reports WHERE status <> 'open' AND post_id IN (${posts.sql}))`)
    .bind(...posts.binds),
];

/**
 * An admin hides those of these posts that are still public and closes their
 * reports. One that somebody else hid first is left to them, reports and all.
 * The last result lists the ids it hid.
 */
export function hidePublicPosts(database, ids, staffId, now) {
  const posts = { sql: "SELECT id FROM posts WHERE visibility = 'public' AND staged_at IS NULL AND id IN (SELECT value FROM json_each(?))", binds: [JSON.stringify(ids)] };
  return [
    ...closeReports(database, posts, staffId, now),
    holdStatement(database, posts, { kind: "staff", id: staffId }, "public", now),
    hide(database, posts),
  ];
}

/** Makes these posts public again, those that nothing keeps hidden any more. Returns their ids. */
export const showUnheldPosts = (database, posts) => database.prepare(
  `UPDATE posts SET visibility = 'public' WHERE visibility = 'hidden' AND staged_at IS NULL AND ${NO_HOLDS_SQL} AND ${NOT_AWAITING_STAFF} ` +
    `AND id IN (${posts.sql}) RETURNING id`,
).bind(...posts.binds);

export const releaseHold = (database, holdId, staffId, reason, now) => database.prepare(
  "UPDATE mod_holds SET released_at = ?, released_by = ?, release_reason = ? WHERE id = ? AND released_at IS NULL",
).bind(now, staffId, reason, holdId);

/** The holds on these posts, oldest first. */
export async function liveHolds(database, posts) {
  const held = await rows(database.prepare(
    "SELECT h.id, h.target_id, h.holder_kind, h.holder_id, h.created_at, u.username, u.role FROM mod_holds h " +
      "LEFT JOIN users u ON h.holder_kind = 'staff' AND u.id = h.holder_id " +
      `WHERE h.target_kind IN ('post', 'reply') AND h.released_at IS NULL AND h.target_id IN (${posts.sql}) ORDER BY h.id`,
  ).bind(...posts.binds));
  return held.map((row) => ({
    postId: Number(row.target_id),
    byOwner: row.role === ROLE_OWNER_DB,
    // What the desk sees.
    hold: {
      id: Number(row.id),
      holderKind: row.holder_kind,
      holderId: row.holder_id === null ? null : Number(row.holder_id),
      holderName: row.username ?? null,
      createdAt: isoTime(row.created_at),
    },
  }));
}

export function mayRelease({ hold, byOwner }, staff) {
  if (hold.holderKind === "case") return false;
  if (hold.holderKind === "staff" && hold.holderId < 0) return false;
  if (hold.holderKind === "automod" && hold.holderId < CLOCK_HOLDS_BELOW) return false;
  return !byOwner || staff.role === "owner";
}

const OWNERS_HOLD = "the owner hid that, so only the owner can bring it back.";

/** The no the desk gets when something else keeps a post hidden: whose holds, and which this person may let go of. */
export const stillHeldAnswer = (stillHeld, staff) => ({
  error: staff.role !== "owner" && stillHeld.some(({ holds }) => holds.some(({ byOwner }) => byOwner)) ? OWNERS_HOLD : STILL_HELD,
  stillHeld: stillHeld.map(({ postId, holds }) => ({ postId, holds: holds.map((held) => ({ ...held.hold, mayRelease: mayRelease(held, staff) })) })),
});
