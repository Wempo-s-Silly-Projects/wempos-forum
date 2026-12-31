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

// Old addresses that lead into a packed forum. old-links.js reads the old id
// out of the address, and the key maps in packed_links say what it is here.
import { idsForKey, packKey, readPackedRow } from "../../public/js/shared/packed-rows.js";
import { viewablePost } from "../core/post-access.js";
import { db } from "../core/db.js";
import { packedThread } from "./read.js";
import { bytesFromHex, packedForums } from "./store.js";

/** Guesses looked up at most: each is a query, and a broken link is worth only a few. */
const MAX_LOOKUPS = 12;

/** The ids here behind one key of a packed key map. */
async function idsBehind(env, forumId, kind, key) {
  const row = await db(env).prepare("SELECT hex(data) AS data FROM packed_links WHERE forum_id = ? AND kind = ? AND first_key <= ? ORDER BY first_key DESC LIMIT 1")
    .bind(forumId, kind, key).first();
  return row ? idsForKey(await readPackedRow(bytesFromHex(row.data)), key) : [];
}

/** { root, id } of the post an old address meant, if this viewer may see it. Guesses are { source, kind, id }, best first. */
export async function packedLinkTarget(env, guesses, viewer) {
  const forums = await packedForums(env);
  const lookups = guesses.flatMap((guess) => forums.filter(({ engine }) => engine === guess.source).map((forum) => ({ ...guess, forumId: forum.id }))).slice(0, MAX_LOOKUPS);
  for (const { forumId, kind, id: oldId } of lookups) {
    for (const id of await idsBehind(env, forumId, kind, packKey(oldId))) {
      const post = await viewablePost(env, id, viewer);
      if (post) return { root: await rootOf(env, post), id };
    }
  }
  return null;
}

async function rootOf(env, post) {
  const thread = await packedThread(env, Number(post.id));
  if (thread) return thread.root;
  const above = post.parent_id === null ? null : await db(env).prepare("SELECT id, parent_id FROM posts WHERE id = ?").bind(Number(post.parent_id)).first();
  return Number(above?.parent_id ?? above?.id ?? post.id);
}
