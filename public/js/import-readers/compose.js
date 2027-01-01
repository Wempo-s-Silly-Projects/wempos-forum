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

// The finished text of an old post: the line it answers, its own words, and the
// reactions it had.
import { maskSpoilers } from "../shared/markdown-core.js";

const QUOTE_CHARS = 120;

const oneLine = (text) => text.replace(/\s+/g, " ").trim();

/** "> @name: the start of it". Spoilers are masked before the cut, so a quote never shows one. */
export function quoteLine({ author, body }) {
  const text = oneLine(maskSpoilers(body));
  return `> @${oneLine(author)}: ${text.length > QUOTE_CHARS ? text.slice(0, QUOTE_CHARS) + "…" : text}\n`;
}

/** "*reactions: 👍 12 · 🎉 3*", or "" without any. */
export function reactionsLine(reactions) {
  const parts = (reactions ?? [])
    .filter((reaction) => typeof reaction?.emoji === "string" && reaction.emoji.trim() && reaction.count > 0)
    .map(({ emoji, count }) => `${emoji.trim().replace(/\*/g, "")} ${Math.floor(count)}`);
  return parts.length ? `*reactions: ${parts.join(" · ")}*` : "";
}

/**
 * The finished text, or null when there is nothing to show. A zero character
 * shows nothing, and SQLite takes a text that starts with one for empty.
 */
export function composeBody(post, quote, hasPictures) {
  const reactions = reactionsLine(post.reactions);
  const written = String(post.body ?? "").replaceAll("\0", "");
  const main = written.trim() ? written : hasPictures ? "*(picture)*" : "";
  const text = quote + main + (reactions ? "\n\n" + reactions : "");
  return text.trim() ? text : null;
}
