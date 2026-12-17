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

import { type ForumDb, type ForumResult } from "./forum-db.ts";

// Pin options (Discourse-parity A4): Discourse's "pin until a date", "pin
// in this category only vs globally" and "unpin after reading"
// (automatically_unpin_topics), rebuilt for this forum (no Discourse code).
// Off by default with the "pin-options" module; while it is off, pins work
// exactly as before (every pin shows everywhere, until staff unpin).
//
// Storage, one site_settings row each, so no migration:
//   pin_until.<postId>            epoch seconds; the pin lapses for everyone
//   pin_board_only.<postId>       pinned in its board, not on the home feed
//   pin_cleared.<postId>.<userId> the post's pinned_at when that member
//                                 unpinned it for themselves; a re-pin (a new
//                                 pinned_at) shows it to them again
//
// Advisories this is built against:
//   - GHSA-9c7p-fqc5-c24f (CVE-2026-26979): pinning topics the actor could
//     not read. Pinning stays staff-only, and "unpin for me" re-checks
//     canViewPost so it can't touch or probe a post the member can't see.
//   - GHSA-8v26-9f7h-jc8x: mass assignment let members set privileged topic
//     fields. Pin options are read only by the staff pin-options route;
//     nothing on the post create or edit path knows they exist.
export const PIN_OPTIONS_MODULE = "pin-options";
export const PIN_UNTIL_PREFIX = "pin_until.";
export const PIN_BOARD_ONLY_PREFIX = "pin_board_only.";
export const PIN_CLEARED_PREFIX = "pin_cleared.";

// The pinned_at the activity feed sees: p.pinned_at, or NULL when the
// module is on and the pin has lapsed, is board-only on the home feed, or
// this viewer unpinned it. Bind-free (the viewer id goes in as a checked
// integer literal) so no call site's bind order changes.
export function effectivePinnedSql(viewer: { readonly id?: unknown } | null | undefined, onHome: unknown): string {
  const now = "CAST(strftime('%s','now') AS INTEGER)";
  const arms = [
    "EXISTS (SELECT 1 FROM site_settings pu WHERE pu.key = '" + PIN_UNTIL_PREFIX + "' || p.id " +
      "AND CAST(pu.value AS INTEGER) <= " + now + ")",
  ];
  if (onHome) {
    arms.push("EXISTS (SELECT 1 FROM site_settings pb WHERE pb.key = '" + PIN_BOARD_ONLY_PREFIX + "' || p.id)");
  }
  const viewerId = Number(viewer?.id);
  if (Number.isSafeInteger(viewerId) && viewerId > 0) {
    arms.push("EXISTS (SELECT 1 FROM site_settings pc WHERE pc.key = '" + PIN_CLEARED_PREFIX + "' || p.id || '.' || " +
      viewerId + " AND CAST(pc.value AS INTEGER) >= p.pinned_at)");
  }
  return "(CASE WHEN p.pinned_at IS NOT NULL AND EXISTS (SELECT 1 FROM instance_modules pm " +
    "WHERE pm.id = '" + PIN_OPTIONS_MODULE + "' AND pm.enabled = 1) AND (" + arms.join(" OR ") + ") " +
    "THEN NULL ELSE p.pinned_at END)";
}

// POST_SELECT with its p.pinned_at column swapped for the effective one, so
// the payload's pinnedAt and the feed cursor agree with the ORDER BY.
export function withEffectivePin(select: string, pinnedSql: string): string {
  const column = "p.pinned_at, ";
  const at = select.indexOf(column);
  if (at < 0 || select.indexOf(column, at + 1) >= 0) {
    throw new Error("POST_SELECT must name p.pinned_at exactly once");
  }
  return select.slice(0, at) + pinnedSql + " AS pinned_at, " + select.slice(at + column.length);
}

// Every row a pin leaves behind, dropped on unpin and before a re-pin.
// substr, not LIKE: the "_" in the prefix would be a LIKE wildcard.
export async function clearPinRows(db: ForumDb, postId: number | string): Promise<void> {
  const cleared = PIN_CLEARED_PREFIX + postId + ".";
  await db.batch([
    db.prepare("DELETE FROM site_settings WHERE key IN (?, ?)")
      .bind(PIN_UNTIL_PREFIX + postId, PIN_BOARD_ONLY_PREFIX + postId),
    db.prepare("DELETE FROM site_settings WHERE substr(key, 1, ?) = ?").bind(cleared.length, cleared),
  ]);
}

// "Unpin for me": remember the pinned_at this member dismissed.
export async function clearPinFor(
  db: ForumDb, postId: number | string, userId: number | string, pinnedAt: unknown, now: number,
): Promise<ForumResult> {
  return db.prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
      "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ).bind(PIN_CLEARED_PREFIX + postId + "." + userId, String(pinnedAt), now).run();
}
