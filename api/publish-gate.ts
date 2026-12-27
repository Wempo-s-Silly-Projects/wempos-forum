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

// The one publish gate. Every path that makes a hidden post public again
// (approve, Restore, flag-hold release, case overturn) or moves a reply
// somewhere new (move-reply) goes through here:
//   - a post never goes public while ANY live mod hold remains on it, or
//     while it is still waiting in the post-approval queue;
//   - who may release which hold: case holds never (overturn/appeal only);
//     Take It Down holds never (they are written only by the owner's Take It
//     Down removal); holds placed by the owner only by the owner; any other
//     staff/AutoMod/legacy hold by any staff member (Restore asks for a tick
//     and a reason when it isn't their own).
import type { ForumDb, ForumStatement } from "./core/forum-db.ts";
import { ROLE_OWNER_DB } from "./core/roles.ts";
import { ACTIVE_BAN_SQL, publicChainSql } from "./core/visibility.ts";

// Take It Down holds are staff holds whose holder_id is the NEGATED request
// id (no live-hold key can collide with a real member id, and the request
// that placed it stays traceable). Reuses mod_holds' columns; no migration.
export const takeItDownHolderId = (requestId: number): number => -Math.abs(Number(requestId));
export const isTakeItDownHold = (hold: { holderKind: unknown; holderId: unknown }): boolean =>
  hold.holderKind === "staff" && typeof hold.holderId === "number" && hold.holderId < 0;

// Bind-free: no live hold on the post or reply whose id is `idExpr`.
export const noLiveHoldSql = (idExpr: string): string =>
  "NOT EXISTS (SELECT 1 FROM mod_holds h WHERE h.target_kind IN ('post', 'reply') " +
  "AND h.target_id = " + idExpr + " AND h.released_at IS NULL)";

// Bind-free: the post `alias` may go public — no live hold and not waiting
// in the approval queue. Approve flips its own queue row before publishing.
export const publishableSql = (alias: string): string =>
  noLiveHoldSql(alias + ".id") + " AND NOT EXISTS (SELECT 1 FROM post_approvals pa " +
  "WHERE pa.post_id = " + alias + ".id AND pa.status = 'pending')";

// Make a post public again only when the gate allows it.
export function publishIfUnheldStatement(db: ForumDb, postId: unknown): ForumStatement {
  return db.prepare(
    "UPDATE posts SET visibility = 'public' WHERE id = ? AND visibility = 'hidden' AND staged_at IS NULL AND " +
      publishableSql("posts"),
  ).bind(postId);
}

// Bind-free: a guest can read `alias` where it sits now (row, parent, root
// public with unbanned authors) and none of them carries a live hold.
export const guestViewableUnheldSql = (alias: string): string =>
  publicChainSql(alias) + " AND " + noLiveHoldSql(alias + ".id") +
  " AND (" + alias + ".parent_id IS NULL OR (" + noLiveHoldSql(alias + ".parent_id") +
  " AND NOT EXISTS (SELECT 1 FROM posts hp WHERE hp.id = " + alias + ".parent_id AND hp.parent_id IS NOT NULL AND NOT " +
  noLiveHoldSql("hp.parent_id") + ")))";

// Deleting a reply moves its sub-replies up to the root. A moved child must
// never become MORE visible than it was: when the deleted reply was hidden,
// held or by a banned author, its children go hidden too, each with an
// AutoMod-kind hold (holder_id -2, never shared with the flag hold's -1) that
// any staff member can release through Restore with a tick and a reason.
// Run both statements BEFORE the re-parent, in the same batch.
export const INHERITED_HOLD_ID = -2;
export function reparentGuardStatements(db: ForumDb, deletedId: number, now: number): ForumStatement[] {
  const unseen = "EXISTS (SELECT 1 FROM posts d WHERE d.id = ? AND (d.visibility <> 'public' OR " +
    ACTIVE_BAN_SQL("d.author_id") + " OR NOT " + noLiveHoldSql("d.id") + "))";
  return [
    db.prepare(
      "INSERT OR IGNORE INTO mod_holds (target_kind, target_id, target_field, holder_kind, holder_id, created_at) " +
        "SELECT 'reply', c.id, NULL, 'automod', ?, ? FROM posts c WHERE c.parent_id = ? AND " + unseen,
    ).bind(INHERITED_HOLD_ID, now, deletedId, deletedId),
    db.prepare("UPDATE posts SET visibility = 'hidden' WHERE parent_id = ? AND " + unseen).bind(deletedId, deletedId),
  ];
}

export const STILL_HELD_MESSAGE = "Someone else still holds that content. Tick their holds and give a reason to release them.";

export interface GateHold { id: number; holderKind: unknown; holderId: number | null }
export interface GateActor { id: number; isOwner: boolean }

// Which of these holds were placed by a member who is the owner now.
export async function ownerHeldIds(db: ForumDb, holds: readonly GateHold[]): Promise<Set<number>> {
  const holders = [...new Set(holds.filter((h) => h.holderKind === "staff" && typeof h.holderId === "number" && h.holderId > 0)
    .map((h) => Number(h.holderId)))];
  if (!holders.length) return new Set();
  const rows = (await db.prepare(
    "SELECT id FROM users WHERE role = ? AND id IN (SELECT value FROM json_each(?))",
  ).bind(ROLE_OWNER_DB, JSON.stringify(holders)).all<{ id: number }>()).results ?? [];
  const owners = new Set(rows.map((row) => Number(row.id)));
  return new Set(holds.filter((h) => h.holderKind === "staff" && owners.has(Number(h.holderId))).map((h) => h.id));
}

// May `actor` release `hold`? ownerHeld comes from ownerHeldIds.
export function holdReleasableBy(hold: GateHold, actor: GateActor, ownerHeld: ReadonlySet<number>): boolean {
  if (hold.holderKind === "case" || isTakeItDownHold(hold)) return false;
  if (ownerHeld.has(hold.id)) return actor.isOwner;
  return true;
}
