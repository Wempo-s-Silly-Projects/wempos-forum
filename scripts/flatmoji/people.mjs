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

// People as a bust: shoulders in an outfit colour, a round head in the skin
// tone, and hair that says person / man / woman the way the emoji names do
// (medium / short / long). Roles, gestures and costumes add parts on top.

import { C, circle, ellipse, rect, path, line, group } from "./kit.mjs";
import { skin, hand, turn, flip, shrink } from "./body.mjs";

export const HAIR_COLORS = Object.freeze({ red: "#c2410c", white: "#e2e8f0", blond: "#facc15", gray: "#94a3b8" });
const GENDER_HAIR = { person: "medium", man: "short", woman: "long" };
export const SHIRT = "#38bdf8";

const backHair = {
  long: (c) => rect(29, 36, 70, 72, c, 24),
  curly: (c) => [circle(38, 76, 14, c), circle(90, 76, 14, c), circle(36, 94, 13, c), circle(92, 94, 13, c)],
  bun: (c) => circle(64, 18, 13, c),
};
const frontHair = {
  short: (c) => path("M34 52Q30 18 64 19Q98 18 94 52Q90 36 78 33Q64 40 46 35Q38 40 34 52Z", c),
  medium: (c) => path("M33 64Q26 17 64 19Q102 17 95 64Q92 42 84 37Q66 44 44 37Q36 44 33 64Z", c),
  long: (c) => path("M32 70Q24 17 64 19Q104 17 96 70Q94 44 86 38Q66 32 52 40Q40 44 32 70Z", c),
  curly: (c) => [36, 46, 56, 66, 76, 86, 94].map((x, i) => circle(x, i % 2 ? 26 : 32, 11, c))
    .concat([circle(33, 44, 9, c), circle(95, 44, 9, c)]),
  bun: (c) => path("M33 56Q28 18 64 20Q100 18 95 56Q90 38 64 34Q38 38 33 56Z", c),
  bald: () => null,
  sides: (c) => [ellipse(35, 48, 6, 12, c), ellipse(93, 48, 6, 12, c)],
  none: () => null,
};

export const smile = () => [ellipse(53, 56, 3.5, 5, C.ink), ellipse(75, 56, 3.5, 5, C.ink), line("M56 68Q64 74 72 68", C.ink, 4)];
export const faceWith = (eyes, mouth) => [eyes, mouth];
export const EYES = {
  dot: () => [ellipse(53, 56, 3.5, 5, C.ink), ellipse(75, 56, 3.5, 5, C.ink)],
  closed: () => line("M48 57Q53 61 58 57M70 57Q75 61 80 57", C.ink, 3.5),
  frown: () => [ellipse(53, 57, 3.5, 4.5, C.ink), ellipse(75, 57, 3.5, 4.5, C.ink), line("M47 47L58 50M81 47L70 50", C.ink, 3.5)],
  sad: () => [ellipse(53, 57, 3.5, 4.5, C.ink), ellipse(75, 57, 3.5, 4.5, C.ink), line("M47 50L58 46M81 50L70 46", C.ink, 3.5)],
};
export const MOUTH = {
  smile: () => line("M56 68Q64 74 72 68", C.ink, 4),
  frown: () => line("M56 72Q64 66 72 72", C.ink, 4),
  pout: () => ellipse(64, 70, 5, 4, C.mouth),
  open: () => ellipse(64, 70, 6, 5, C.mouth),
  flat: () => line("M57 70H71", C.ink, 4),
};

// The shoulders and neck. outfit: shirt colour; collar: parts drawn on top.
export const torso = (s, outfit = SHIRT) => [
  rect(55, 76, 18, 20, s.shade, 6), rect(57, 76, 14, 18, s.fill, 5),
  path("M12 128V118Q12 92 44 90H84Q116 92 116 118V128Z", outfit),
];

// opts: who, hair (style), hairColor, outfit, clothes (over the torso),
// face (replaces the default face), hat (over everything), behind (under
// everything), beard, glasses, noTorso.
export function bust(tone, opts = {}) {
  // tone: the loader's tone list ([] or [n]), a tone number, or a skin object.
  const s = Array.isArray(tone) ? skin(tone[0]) : typeof tone === "object" ? tone : skin(tone);
  const who = opts.who ?? "person";
  const style = opts.hair ?? GENDER_HAIR[who];
  const hc = opts.hairColor ?? s.hair;
  return [
    opts.behind,
    backHair[style]?.(hc),
    opts.noTorso ? null : [torso(s, opts.outfit), opts.clothes],
    circle(34, 58, 8, s.shade), circle(94, 58, 8, s.shade),
    circle(34, 58, 6, s.fill), circle(94, 58, 6, s.fill),
    circle(64, 52, 32, s.shade), circle(64, 52, 30, s.fill),
    opts.face ?? smile(),
    opts.beard ? [path("M36 58Q36 92 64 92Q92 92 92 58Q86 74 64 76Q42 74 36 58Z", hc), path("M52 66Q64 60 76 66Q64 70 52 66Z", hc), line("M58 70Q64 73 70 70", C.ink, 3)] : null,
    opts.glasses ? [line("M44 56a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M66 56a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M62 55H66", C.black, 3)] : null,
    frontHair[style]?.(hc),
    opts.hat,
  ];
}

// Shrink a whole drawing towards the bottom centre (children, small figures).
export const scaleBottom = (k, ...parts) => group(`translate(${64 * (1 - k)} ${128 * (1 - k)}) scale(${k})`, ...parts);

// A small hand of a bust, at (x, y), scaled k, turned rot degrees.
export const smallHand = (s, x, y, k, rot, opts, mirror = false) =>
  shrink(k, x, y, turn(rot, mirror ? flip(hand(s, opts)) : hand(s, opts)));

// Glyph keys for the person / man / woman forms of one design.
// trio("1F393") -> 1F9D1 200D 1F393, 1F468 200D 1F393, 1F469 200D 1F393.
export const trio = (obj, draw) => Object.fromEntries([["1F9D1", "person"], ["1F468", "man"], ["1F469", "woman"]]
  .map(([cp, who]) => [`${cp} 200D ${obj}`, (t) => draw(t, who)]));
// gendered("1F46E") -> 1F46E, 1F46E 200D 2642, 1F46E 200D 2640 (FE0F is ignored by the loader).
export const gendered = (cp, draw) => ({
  [cp]: (t) => draw(t, "person"),
  [`${cp} 200D 2642`]: (t) => draw(t, "man"),
  [`${cp} 200D 2640`]: (t) => draw(t, "woman"),
});
export { skin };
