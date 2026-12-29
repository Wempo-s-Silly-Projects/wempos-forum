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

// The emoji people can react to posts with ("discourse-reactions" module).
// Unicode emoji only: no uploads, no :shortcodes:, nothing that can carry
// markup. Shared by the browser, the settings check and the reactions API.

export const REACTIONS_MODULE = "discourse-reactions";
export const MAX_REACTION_SET = 10;
export const MAX_EMOJI_BYTES = 32;
export const DEFAULT_REACTION_SET = "❤️ 👍 😆 😮 👏 🎊 🤗";
export const DEFAULT_MAIN_REACTION = "❤️";

// One emoji (skin tones, ZWJ sequences, flags, keycaps) and nothing else.
const EMOJI = /^(?:[#*0-9]\uFE0F?\u20E3|\p{Regional_Indicator}{2}|\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier}|[\u{E0020}-\u{E007F}])*(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})*)*)$/u;

/** Exactly one emoji of at most 32 bytes. */
export function isSingleEmoji(text) {
  return typeof text === "string" && text.length > 0 && new TextEncoder().encode(text).length <= MAX_EMOJI_BYTES &&
    EMOJI.test(text);
}

/**
 * The set as one space-separated string, deduplicated. Throws
 * RangeError("not-emoji") or RangeError("too-many").
 */
export function cleanEmojiList(raw) {
  const items = String(raw ?? "").trim().split(/\s+/u).filter(Boolean);
  if (items.some((item) => !isSingleEmoji(item))) throw new RangeError("not-emoji");
  const unique = [...new Set(items)];
  if (unique.length > MAX_REACTION_SET) throw new RangeError("too-many");
  return unique.join(" ");
}

/** The set as an array; a bad stored value reads as the default. */
export function reactionSet(raw) {
  try {
    const text = cleanEmojiList(raw);
    return text ? text.split(" ") : [];
  } catch {
    return DEFAULT_REACTION_SET.split(" ");
  }
}

/** The emoji on the one-click like button. */
export function mainReaction(raw) {
  const text = String(raw ?? "").trim();
  return isSingleEmoji(text) ? text : DEFAULT_MAIN_REACTION;
}
