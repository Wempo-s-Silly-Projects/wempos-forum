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

// Pins with options (the "pin-options" module, off by default): a pin can end
// on a day, stay on its own board, and be put away by each member. While the
// module is off every pin simply shows everywhere until staff unpin it.
//
// Kept as site_settings rows, no migration:
//   pin_until.<post>            when it ends, in seconds
//   pin_board_only.<post>       pinned on its board, not on the home feed
//   pin_cleared.<post>.<user>   the pinned_at this member put away, so a new
//                               pin shows up for them again
//
// Built against GHSA-9c7p-fqc5-c24f (putting a pin away re-checks that the
// member can see the post) and GHSA-8v26-9f7h-jc8x (only the staff route
// reads these options; creating and editing posts don't know they exist).
import { db } from "./db.js";

export const PIN_OPTIONS_MODULE = "pin-options";
const UNTIL = "pin_until.";
const BOARD_ONLY = "pin_board_only.";
const CLEARED = "pin_cleared.";

const settingExists = (keySql, rule = "") => `EXISTS (SELECT 1 FROM site_settings s WHERE s.key = ${keySql}${rule})`;

/**
 * p.pinned_at as this viewer's feed sees it: NULL once the pin ended, when it
 * is for its board only and this is home, or when they put it away. Binds
 * nothing.
 */
export function effectivePinSql(viewer, { onHome }) {
  const viewerId = Number(viewer?.id);
  const gone = [
    settingExists(`'${UNTIL}' || p.id`, " AND CAST(s.value AS INTEGER) <= CAST(strftime('%s','now') AS INTEGER)"),
    ...(onHome ? [settingExists(`'${BOARD_ONLY}' || p.id`)] : []),
    ...(Number.isSafeInteger(viewerId) && viewerId > 0
      ? [settingExists(`'${CLEARED}' || p.id || '.${viewerId}'`, " AND CAST(s.value AS INTEGER) >= p.pinned_at")]
      : []),
  ];
  return "(CASE WHEN p.pinned_at IS NOT NULL AND EXISTS (SELECT 1 FROM instance_modules m WHERE m.id = " +
    `'${PIN_OPTIONS_MODULE}' AND m.enabled = 1) AND (${gone.join(" OR ")}) THEN NULL ELSE p.pinned_at END)`;
}

const save = (env, key, value, now) => db(env).prepare(
  "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
).bind(key, String(value), now);

/** Statements that drop everything an earlier pin of this post left behind. */
export function forgetPinStatements(env, postId) {
  // substr, not LIKE: the "_" in the prefix would match any character.
  const cleared = `${CLEARED}${postId}.`;
  return [
    db(env).prepare("DELETE FROM site_settings WHERE key IN (?, ?)").bind(UNTIL + postId, BOARD_ONLY + postId),
    db(env).prepare("DELETE FROM site_settings WHERE substr(key, 1, ?) = ?").bind(cleared.length, cleared),
  ];
}

/** Statements that store a new pin's options. */
export const pinOptionStatements = (env, postId, { until, global }, now) => [
  ...(until === null ? [] : [save(env, UNTIL + postId, until, now)]),
  ...(global ? [] : [save(env, BOARD_ONLY + postId, 1, now)]),
];

/** This member puts this pin away. */
export const putPinAway = (env, postId, userId, pinnedAt, now) =>
  save(env, `${CLEARED}${postId}.${userId}`, Number(pinnedAt), now).run();
