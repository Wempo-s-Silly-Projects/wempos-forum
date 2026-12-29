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

// Member blocks: one row in EITHER direction hides content between the pair
// everywhere ("you can't see the person's posts when you block that person,
// and they can't interact with your posts or see your profile"). Detail
// reads, reactions and replies gate through canViewPost (visibility.js);
// list SQL uses the fragments below. Staff reads always bypass.
import { db } from "./db.js";
import { isStaffViewer } from "./roles.js";

export async function blockPairExists(env, viewerId, otherId) {
  const row = await db(env).prepare(
    "SELECT 1 FROM blocks WHERE (blocker_id = ?1 AND blocked_id = ?2) OR (blocker_id = ?2 AND blocked_id = ?1) LIMIT 1",
  ).bind(Number(viewerId), Number(otherId)).first();
  return Boolean(row);
}

// Leaves out every author (column) on either side of a block pair with the
// viewer. Binds the viewer id twice.
/** "These two have a block between them", either way. Takes columns or numbered binds. */
export const blockPairSql = (a, b) =>
  `EXISTS (SELECT 1 FROM blocks bk WHERE (bk.blocker_id = ${a} AND bk.blocked_id = ${b}) OR (bk.blocker_id = ${b} AND bk.blocked_id = ${a}))`;

export function blockFilterSql(column) {
  return ` AND ${column} NOT IN (SELECT blocked_id FROM blocks WHERE blocker_id = ? ` +
    "UNION SELECT blocker_id FROM blocks WHERE blocked_id = ?)";
}

/** Both directions of one member's blocks, as user ids. */
export async function blockedIdList(env, viewerId) {
  const result = await db(env).prepare(
    "SELECT blocked_id AS id FROM blocks WHERE blocker_id = ?1 UNION SELECT blocker_id AS id FROM blocks WHERE blocked_id = ?1",
  ).bind(Number(viewerId)).all();
  return (result.results || []).map((row) => Number(row.id));
}

/** Does this viewer have any block, either way? Never for guests and staff: nothing is filtered for them. */
export async function hasBlockPairs(env, viewer) {
  if (!viewer?.id || isStaffViewer(viewer)) return false;
  return Boolean(await db(env).prepare("SELECT 1 FROM blocks WHERE blocker_id = ?1 OR blocked_id = ?1 LIMIT 1").bind(Number(viewer.id)).first());
}

// "" for guests (nothing to filter) and for staff (they bypass), otherwise
// blockFilterSql. Every list caller goes through here.
export function viewerBlockFilterSql(viewer, column) {
  if (!viewer?.id || isStaffViewer(viewer)) return "";
  return blockFilterSql(column);
}
