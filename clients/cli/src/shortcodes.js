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

// The forum's own :shortcodes: and their pictures. Most of these aren't
// Unicode emoji, so posts write them by name: ":trans_flag:" shows
// /img/twemoji-flags/trans_flag.svg. Shared by the browser and the community
// emoji API, which won't let anyone take one of these names.
//
// Pride flags: b3yc0d3/twemoji-flags v1.3.0. Faces and the other flags:
// MOREmoji by alleZSoyez, https://moremoji.allezsoyez.com/. Both CC-BY 4.0 and
// credited in the footer. The forum's own set is original art, CC-BY 4.0.
const names = (text) => Object.freeze(text.trim().split(/\s+/));

export const PRIDE_FLAGS = names(`
  abrosexual_flag achillean_flag agender_flag androsexual_flag aroace_flag aromantic_flag asexual_flag aspec_flag
  bi_flag ceres_flag demiboy_flag demiflux_flag demigender_flag demigirl_flag demiromantic_flag demisexual_flag
  femboy_flag gay_men_flag genderfluid_flag genderflux_flag genderqueer_nb1_flag genderqueer_nb_flag gynesexual_flag
  hetero_flag intersexualtiy_flag lesbian_flag nb_flag neutrois_flag omni_flag pan_flag polyamory1_flag polyamory_flag
  polysexual_flag progress_pride_flag queer_flag sapphic_flag straight_ally_flag trans_flag transfem_flag
`);

export const MORE_FLAGS = names(`
  bigender_flag deminonbinary_flag intersex_progress_pride_flag original_pride_flag pangender_flag
  philadelphia_pride_flag transmasc_flag two_spirit_flag xenogender_flag
`);

export const FACES = names(`
  cold coy cringe down eww facepalm forcedsmile horror hot irritated kawaii kirakira maniacal nervous ninja_face o3o
  ohnoes owo owocat owocry owonervous owosneaky pirate pout puke pwease really smug snrk squee trepidation unimpressed
  uwu wat weep wtf yawn zombie_face
`);

export const FORUM_EMOJI = names("admin ban_hammer forum v2 welcome mac terminal bruh");

const from = (folder, list) => list.map((name) => [name, `/img/${folder}/${name}.svg`]);

const PICTURES = new Map([
  ...from("twemoji-flags", PRIDE_FLAGS),
  ...from("moremoji", [...FACES, ...MORE_FLAGS]),
  ...from("forum-emoji", FORUM_EMOJI),
  // An older name that posts still use.
  ["colon_three", "/img/moremoji/owo.svg"],
]);

/** The picture for ":name:", or null when the forum has none of that name. */
export const shortcodePicture = (name) => PICTURES.get(name) ?? null;
