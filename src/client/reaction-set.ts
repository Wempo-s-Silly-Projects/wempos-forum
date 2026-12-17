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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck-client.json (docs/typescript.md)
// The reaction set for emoji reactions on posts (Discourse-parity C5, the
// "discourse-reactions" module; Discourse's discourse_reactions_enabled_reactions
// and discourse_reactions_reaction_for_like). Pure and import-free, so the
// server (api/core/site-settings.ts, api/post-emoji-reactions.ts) and the
// browser check a set the same way. Unicode emoji only: no uploads, no
// :shortcodes:, nothing that could carry markup.

export const REACTIONS_MODULE = "discourse-reactions";
export const MAX_REACTION_SET = 10;
export const MAX_EMOJI_BYTES = 32;
export const DEFAULT_REACTION_SET = "❤️ 👍 😆 😮 👏 🎊 🤗";
export const DEFAULT_MAIN_REACTION = "❤️";

// One emoji (with skin tone, ZWJ joins, flags and keycaps), and nothing else.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|[\u{E0020}-\u{E007F}])*(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})*)*)$/u;

const byteLength = (text) => new TextEncoder().encode(text).length;

// isSingleEmoji(text) -> true for exactly one emoji of at most 32 bytes.
export function isSingleEmoji(text) {
  return typeof text === "string" && text.length > 0 && byteLength(text) <= MAX_EMOJI_BYTES && EMOJI.test(text);
}

// cleanEmojiList(raw) -> the set as one space-separated string: deduped,
// at most MAX_REACTION_SET. Throws RangeError("not-emoji" | "too-many")
// on anything else (the settings writer turns the code into its 400 text).
export function cleanEmojiList(raw) {
  const items = String(raw ?? "").trim().split(/\s+/u).filter(Boolean);
  const bad = items.find((item) => !isSingleEmoji(item));
  if (bad !== undefined) throw new RangeError("not-emoji");
  const unique = [...new Set(items)];
  if (unique.length > MAX_REACTION_SET) throw new RangeError("too-many");
  return unique.join(" ");
}

// reactionSet(raw) -> the set as an array; a bad stored value reads as the
// default instead of breaking posts.
export function reactionSet(raw) {
  try {
    const text = cleanEmojiList(raw);
    return text ? text.split(" ") : [];
  } catch {
    return DEFAULT_REACTION_SET.split(" ");
  }
}

// mainReaction(raw) -> the one-click emoji shown on the like button.
export const mainReaction = (raw) => (isSingleEmoji(String(raw ?? "").trim()) ? String(raw).trim() : DEFAULT_MAIN_REACTION);
