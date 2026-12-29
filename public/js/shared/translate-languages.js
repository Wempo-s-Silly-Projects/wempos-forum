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

// The languages a post can be translated between: the ones the m2m100 model
// knows (github.com/facebookresearch/fairseq/tree/main/examples/m2m_100, read
// 2026-12-15). The page and the Worker share this list.
export const TRANSLATION_LANGUAGES = Object.freeze(new Set([
  "af", "am", "ar", "ast", "az", "ba", "be", "bg", "bn", "br", "bs", "ca", "ceb", "cs", "cy", "da", "de",
  "el", "en", "es", "et", "fa", "ff", "fi", "fr", "fy", "ga", "gd", "gl", "gu", "ha", "he", "hi", "hr",
  "ht", "hu", "hy", "id", "ig", "ilo", "is", "it", "ja", "jv", "ka", "kk", "km", "kn", "ko", "lb", "lg",
  "ln", "lo", "lt", "lv", "mg", "mk", "ml", "mn", "mr", "ms", "my", "ne", "nl", "no", "ns", "oc", "or",
  "pa", "pl", "ps", "pt", "ro", "ru", "sd", "si", "sk", "sl", "so", "sq", "sr", "ss", "su", "sv", "sw",
  "ta", "th", "tl", "tn", "tr", "uk", "ur", "uz", "vi", "wo", "xh", "yi", "yo", "zh", "zu",
]));

// Older names, or other names, for the same language.
const ALIASES = Object.freeze({ nb: "no", nn: "no", iw: "he", fil: "tl", in: "id", ji: "yi" });

/** A language tag (pt-BR, zh-Hant, nb) as the model's code, or null. */
export function modelLanguage(tag) {
  const [base] = String(tag ?? "").trim().toLowerCase().split(/[-_]/);
  const code = Object.hasOwn(ALIASES, base) ? ALIASES[base] : base;
  return TRANSLATION_LANGUAGES.has(code) ? code : null;
}
