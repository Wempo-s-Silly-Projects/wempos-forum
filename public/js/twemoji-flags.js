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

// Pride flags in Twemoji's style, from b3yc0d3/twemoji-flags v1.3.0
// (graphics CC-BY 4.0, credited in the footer). Most of these aren't Unicode
// emoji, so posts write them as shortcodes: ":trans_flag:" shows
// public/img/twemoji-flags/trans_flag.svg. The SVGs are self-hosted.
export const FLAG_NAMES = Object.freeze(new Set([
  "abrosexual_flag",
  "achillean_flag",
  "agender_flag",
  "androsexual_flag",
  "aroace_flag",
  "aromantic_flag",
  "asexual_flag",
  "aspec_flag",
  "bi_flag",
  "ceres_flag",
  "demiboy_flag",
  "demiflux_flag",
  "demigender_flag",
  "demigirl_flag",
  "demiromantic_flag",
  "demisexual_flag",
  "femboy_flag",
  "gay_men_flag",
  "genderfluid_flag",
  "genderflux_flag",
  "genderqueer_nb1_flag",
  "genderqueer_nb_flag",
  "gynesexual_flag",
  "hetero_flag",
  "intersexualtiy_flag",
  "lesbian_flag",
  "nb_flag",
  "neutrois_flag",
  "omni_flag",
  "pan_flag",
  "polyamory1_flag",
  "polyamory_flag",
  "polysexual_flag",
  "progress_pride_flag",
  "queer_flag",
  "sapphic_flag",
  "straight_ally_flag",
  "trans_flag",
  "transfem_flag",
]));

export const flagSrc = (name        )         => `/img/twemoji-flags/${name}.svg`;

// More Twemoji-style emoji from MOREmoji by alleZSoyez
// (https://moremoji.allezsoyez.com/, a derivative of Twemoji, graphics CC-BY
// 4.0, credited in the footer): extra faces as ":owo:"-style shortcodes, and
// the pride flags twemoji-flags doesn't draw. Self-hosted in public/img/moremoji/.
export const MOREMOJI_FACES = Object.freeze(new Set([
  "cold", "coy", "cringe", "down", "eww", "facepalm", "forcedsmile", "horror",
  "hot", "irritated", "kawaii", "kirakira", "maniacal", "nervous", "ninja_face", "o3o",
  "ohnoes", "owo", "owocat", "owocry", "owonervous", "owosneaky", "pirate", "pout",
  "puke", "pwease", "really", "smug", "snrk", "squee", "trepidation", "unimpressed",
  "uwu", "wat", "weep", "wtf", "yawn", "zombie_face",
]));
export const MOREMOJI_FLAGS = Object.freeze(new Set([
  "bigender_flag", "deminonbinary_flag", "intersex_progress_pride_flag", "original_pride_flag",
  "pangender_flag", "philadelphia_pride_flag", "transmasc_flag", "two_spirit_flag", "xenogender_flag",
]));

// Our own Twemoji-style emoji (forum roles plus a few for Wempo's interests).
// Original art, CC-BY 4.0, self-hosted in public/img/forum-emoji/. Wempo cut
// the set down to these on 2026-12-18; the rest stay plain text in old posts.
export const FORUM_EMOJI = Object.freeze(new Set([
  "admin", "ban_hammer", "forum", "v2", "welcome", "mac", "terminal", "bruh",
]));

// Old names that now draw another picture. :colon_three: was our own face
// until Wempo picked MOREmoji's human :3, :owo:, for it (2026-12-18), so posts that
// already say :colon_three: keep showing a :3 face.
export const SHORTCODE_ALIASES                                   = Object.freeze({ colon_three: "owo" });

// Every ":name:" shortcode the forum draws, and its picture; null leaves the
// text as it is.
export function shortcodeSrc(name        )                {
  const alias = Object.hasOwn(SHORTCODE_ALIASES, name) ? SHORTCODE_ALIASES[name] : undefined;
  if (alias) return shortcodeSrc(alias);
  if (FLAG_NAMES.has(name)) return flagSrc(name);
  if (MOREMOJI_FACES.has(name) || MOREMOJI_FLAGS.has(name)) return `/img/moremoji/${name}.svg`;
  if (FORUM_EMOJI.has(name)) return `/img/forum-emoji/${name}.svg`;
  return null;
}
