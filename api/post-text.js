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

// The text of a post, from what was typed to what is stored, and what happens
// around it once it is. New posts, replies and edits all come through here.
import { db, nowSeconds } from "./core/db.js";
import { inBackground } from "./core/background.js";
import { automodReport } from "./core/automod-report.js";
import { requiredText } from "./core/http.js";
import { assertKidText } from "./core/kid-limits.js";
import { bodyCapFor } from "./core/roles.js";
import { normalizeBodyText } from "./core/text.js";
import { applyWordFilter } from "./filter.js";
import { filterWords } from "./filterstore.js";
import { updateSearchIndex } from "./search-index.js";
import { screenPost } from "./screened-urls.js";
import { applyWatchedWords } from "./watched-words.js";

export const MEMBER_MAX_CHARS = 4750;

/**
 * { body, hold, flagged }: the text to store, whether it waits for staff, and
 * the watched words staff want to hear about. `name` is what an error calls
 * it. Watched words see what was typed, before the word filter masks it.
 */
export async function readPostText(env, request, user, fields, { name = "post", canHold = false } = {}) {
  await assertKidText(env, user.id, fields.body, fields.title);
  const maximum = bodyCapFor(user.role, MEMBER_MAX_CHARS);
  const typed = requiredText(normalizeBodyText(fields.body), name, maximum);
  const watched = await applyWatchedWords(env, request, user, typed, { canHold, maximum });
  return { ...watched, body: applyWordFilter(watched.body, filterWords(env)) };
}

/** Tells staff about the watched words in a stored post. Never fails the write. */
export async function reportWatchedWords(env, { postId, authorId, words }) {
  if (!words.length) return;
  await automodReport(db(env), { targetId: postId, authorId, reason: `Watched words: ${words.join(", ")}`, now: nowSeconds() }).run()
    .catch((error) => console.error("reporting a watched word failed:", error?.message ?? error));
}

/** After the text of a post anyone may read was stored or changed. */
export function afterTextStored(env, request, ctx, { postId, body }) {
  updateSearchIndex(env, request, ctx, [postId]);
  inBackground(ctx, "checking a post's links", () => screenPost(env, request, { postId, body }));
}
