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

// People & Body, the people themselves: every age, hair colour and style,
// in all five skin tones. Built from the bust in ../people.mjs.

import { C, svg, line, circle } from "../kit.mjs";
import { bust, scaleBottom, trio, gendered, HAIR_COLORS, EYES, MOUTH } from "../people.mjs";

const child = (t, opts) => scaleBottom(0.84, bust(t, opts));

// Hair components: red, curly, white, bald (U+1F9B0..1F9B3).
const hairVariant = (code, opts) => trio(code, (t, who) => svg(bust(t, { who, ...opts })));

export const toned = {
  "1F476": (t) => svg(scaleBottom(0.9, bust(t, { hair: "none", outfit: C.skyLight, face: [EYES.closed(), MOUTH.smile()] })),
    line("M60 30Q58 20 66 20Q70 22 66 26", "#78350f", 4)),
  "1F9D2": (t) => svg(child(t, { hair: "medium" })),
  "1F466": (t) => svg(child(t, { who: "man", outfit: C.green })),
  "1F467": (t) => svg(child(t, { who: "woman", outfit: C.pink, hat: [circle(36, 26, 7, C.pink), circle(46, 24, 5, C.pink)] })),
  "1F9D1": (t) => svg(bust(t)),
  "1F468": (t) => svg(bust(t, { who: "man" })),
  "1F469": (t) => svg(bust(t, { who: "woman" })),
  ...gendered("1F471", (t, who) => svg(bust(t, { who, hairColor: HAIR_COLORS.blond }))),
  ...gendered("1F9D4", (t, who) => svg(bust(t, { who, beard: true }))),
  ...hairVariant("1F9B0", { hairColor: HAIR_COLORS.red }),
  ...hairVariant("1F9B1", { hair: "curly" }),
  ...hairVariant("1F9B3", { hairColor: HAIR_COLORS.white }),
  ...hairVariant("1F9B2", { hair: "bald" }),
  "1F9D3": (t) => svg(bust(t, { hairColor: HAIR_COLORS.white, glasses: true, outfit: C.grayDark })),
  "1F474": (t) => svg(bust(t, { who: "man", hair: "sides", hairColor: HAIR_COLORS.white, glasses: true, outfit: C.grayDark })),
  "1F475": (t) => svg(bust(t, { who: "woman", hair: "bun", hairColor: HAIR_COLORS.gray, glasses: true, outfit: C.purple })),
};

