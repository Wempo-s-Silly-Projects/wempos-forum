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

export const flagSrc = (name) => `/img/twemoji-flags/${name}.svg`;
