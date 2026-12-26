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

// @name in a post, reply or chat message.
import { blockPairSql } from "./core/blocks.js";
import { db, rows } from "./core/db.js";

// Nothing word-like may stand before the @, so "hi@example" is no mention.
const MENTION = /(?:^|[^a-zA-Z0-9_])@([a-zA-Z0-9_]+)/g;
const MAX_MENTIONS = 10;

/** The first ten different names mentioned, in lower case. */
export function mentionedNames(text) {
  const names = new Set();
  for (const [, name] of String(text ?? "").matchAll(MENTION)) {
    names.add(name.toLowerCase());
    if (names.size === MAX_MENTIONS) break;
  }
  return [...names];
}

/** Ids of the members this text mentions, without its author and anyone in a block with them. */
export async function mentionedMembers(env, text, authorId) {
  const names = mentionedNames(text);
  if (!names.length) return [];
  const found = await rows(db(env).prepare(
    "SELECT u.id FROM json_each(?1) m JOIN users u ON u.username_key = m.value " +
      `WHERE u.id <> ?2 AND NOT ${blockPairSql("u.id", "?2")} ORDER BY m.key`,
  ).bind(JSON.stringify(names), Number(authorId)));
  return found.map(({ id }) => Number(id));
}
