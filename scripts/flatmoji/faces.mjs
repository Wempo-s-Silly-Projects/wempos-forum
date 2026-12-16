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

// Face parts for the smileys: one round amber face, and the eyes, brows,
// mouths and props that get mixed on top of it. On the 128 grid the eyes
// sit around y 52 and the mouth around y 86.

import { C, circle, ellipse, rect, path, line, heart, star, drop, group, mirrorX, svg } from "./kit.mjs";

// The face: amber disc plus a thin darker crescent along the bottom.
export function faceBase(fill = C.face, shade = C.faceShade) {
  return [
    circle(64, 64, 58, fill),
    path("M6.08 61A58 58 0 1 0 121.92 61A58 58 0 0 1 6.08 61Z", shade),
  ];
}

export const face = (...parts) => svg(faceBase(), ...parts);
export const faceColored = (fill, shade, ...parts) => svg(faceBase(fill, shade), ...parts);

// Both sides of a symmetric part: draw the left one, mirror it for the right.
export const both = (...left) => [left, mirrorX(...left)];

export const eyes = {
  dot: () => both(ellipse(44, 52, 6, 9, C.ink)),
  tall: () => both(ellipse(44, 48, 7, 13, C.ink)),
  round: () => both(circle(44, 52, 7, C.ink)),
  wide: () => both(circle(44, 50, 13, C.white), circle(44, 50, 6, C.ink)),
  happy: () => both(line("M34 56Q44 42 54 56", C.ink)),
  closed: () => both(line("M34 52Q44 60 54 52", C.ink)),
  sleepy: () => both(line("M34 54Q44 62 54 54", C.ink), line("M32 46L40 48", C.ink, 4)),
  flat: () => both(line("M35 52H53", C.ink)),
  squint: () => both(line("M34 42L52 51L34 60", C.ink)),
  squeeze: () => both(line("M34 44L50 52L34 58", C.ink, 6), line("M36 52H48", C.ink, 6)),
  wink: () => [ellipse(44, 52, 6, 9, C.ink), line("M74 54Q84 42 94 54", C.ink)],
  winkClosed: () => [ellipse(44, 52, 6, 9, C.ink), line("M74 52H94", C.ink)],
  heart: () => both(heart(44, 50, 30, C.red)),
  star: () => both(star(44, 50, 16, 7, C.yellow), star(44, 50, 9, 4, C.white)),
  cross: () => both(line("M36 44L52 60M52 44L36 60", C.ink, 6)),
  side: () => both(circle(44, 52, 11, C.white), circle(49, 52, 5, C.ink)),
  up: () => both(circle(44, 52, 12, C.white), circle(44, 44, 5, C.ink)),
  spiral: () => both(line("M44 52a3 3 0 1 1 5 -1a7 7 0 1 1 -11 -5a11 11 0 1 1 16 9", C.ink, 4)),
  dollar: () => both(rect(30, 42, 28, 20, C.green, 4), line("M48 47H41A3 3 0 0 0 41 52H47A3 3 0 0 1 47 57H39M44 44V60", C.white, 3)),
  pleading: () => both(ellipse(44, 52, 13, 15, C.ink), circle(48, 46, 5, C.white), circle(39, 58, 2.5, C.white)),
  holdingTears: () => both(ellipse(44, 52, 13, 15, C.ink), circle(48, 46, 5, C.white), path("M31 56Q44 70 57 56L57 60Q44 74 31 60Z", C.sky)),
  sad: () => both(ellipse(44, 54, 6, 8, C.ink)),
  dizzyX: () => both(line("M36 44L52 60M52 44L36 60", C.ink, 6)),
  woozy: () => [line("M32 52Q42 44 52 52", C.ink), ellipse(84, 52, 6, 9, C.ink)],
  bags: () => both(ellipse(44, 50, 6, 8, C.ink), line("M34 64Q44 70 54 64", C.brownLight, 4)),
  tearful: () => both(ellipse(44, 52, 6, 9, C.ink), drop(36, 70, 5, C.sky)),
};

export const brows = {
  worried: () => both(line("M34 38L52 31", C.ink, 6)),
  sad: () => both(line("M32 40L50 33", C.ink, 5)),
  angry: () => both(line("M32 34L54 43", C.ink, 6)),
  raised: () => both(line("M34 34Q44 26 54 34", C.ink, 6)),
  one: () => line("M74 30Q84 22 94 30", C.ink, 6),
  flat: () => both(line("M34 36H54", C.ink, 6)),
};

export const mouths = {
  smile: () => line("M40 80Q64 102 88 80", C.ink),
  smallSmile: () => line("M46 84Q64 96 82 84", C.ink),
  flat: () => line("M46 88H82", C.ink),
  frown: () => line("M44 96Q64 78 84 96", C.ink),
  smallFrown: () => line("M48 94Q64 84 80 94", C.ink),
  smirk: () => line("M54 90Q74 92 86 80", C.ink),
  diagonal: () => line("M46 94L84 84", C.ink),
  wavy: () => line("M40 90Q46 82 52 90T64 90T76 90T88 90", C.ink, 6),
  o: () => ellipse(64, 90, 9, 11, C.mouth),
  bigO: () => ellipse(64, 92, 14, 18, C.mouth),
  scream: () => ellipse(64, 96, 13, 22, C.mouth),
  small: () => ellipse(64, 90, 6, 5, C.mouth),
  kiss: () => line("M60 78Q72 82 62 88Q72 94 60 98", C.ink, 6),
  zipper: () => [line("M40 88H88", C.ink, 6), line("M48 82V94M58 82V94M68 82V94M78 82V94", C.ink, 3), rect(84, 82, 10, 16, C.gray, 3)],
  grin: () => [
    path("M34 74H94Q94 106 64 106Q34 106 34 74Z", C.mouth),
    path("M34 74H94Q93.6 80 92.5 83H35.5Q34.4 80 34 74Z", C.white),
    path("M46 101Q64 88 82 101Q74 106 64 106Q54 106 46 101Z", C.tongue),
  ],
  beam: () => [
    path("M32 76H96Q96 106 64 106Q32 106 32 76Z", C.white),
    line("M34 90H94", C.ink, 3),
  ],
  grimace: () => [
    rect(30, 76, 68, 24, C.white, 6),
    line("M30 88H98M47 76V100M64 76V100M81 76V100", C.ink, 3),
    line("M36 76H92A6 6 0 0 1 98 82V94A6 6 0 0 1 92 100H36A6 6 0 0 1 30 94V82A6 6 0 0 1 36 76Z", C.ink, 4),
  ],
  tongueOut: () => [line("M40 80Q64 98 88 80", C.ink), path("M54 88H80V100A13 13 0 0 1 54 100Z", C.tongue), line("M67 90V100", C.mouth, 3)],
  tongueOpen: () => [
    path("M36 76H92Q92 104 64 104Q36 104 36 76Z", C.mouth),
    path("M50 86H82V104A16 16 0 0 1 50 104Z", C.tongue),
  ],
  tongueSide: () => [line("M40 82Q64 98 88 80", C.ink), path("M68 90L88 86L94 100A11 11 0 0 1 74 106Z", C.tongue)],
  sadOpen: () => path("M40 102Q64 70 88 102Q64 94 40 102Z", C.mouth),
  anguish: () => [path("M38 104Q40 78 64 78Q88 78 90 104Z", C.mouth), path("M42 82Q64 74 86 82V88H42Z", C.white)],
  yawn: () => ellipse(64, 94, 16, 20, C.mouth),
  cry: () => [path("M34 104Q38 72 64 72Q90 72 94 104Q64 96 34 104Z", C.mouth), path("M42 98Q64 90 86 98Q64 106 42 98Z", C.tongue)],
  drool: () => [line("M42 80Q64 98 86 80", C.ink), drop(78, 104, 6, C.sky)],
};

// Props that sit on or around the face.
export const props = {
  blush: () => both(ellipse(28, 72, 10, 6, C.blush)),
  sweat: () => drop(102, 34, 8, C.sky),
  bigSweat: () => drop(100, 36, 11, C.sky),
  tearsOfJoy: () => both(path("M30 58Q12 66 8 90Q26 86 36 64Z", C.sky)),
  tearStream: () => both(path("M38 60H50V120Q44 124 38 120Z", C.sky)),
  singleTear: () => drop(36, 74, 6, C.sky),
  halo: () => [ellipse(64, 10, 34, 9, C.sky), ellipse(64, 10, 24, 4, C.white)],
  zzz: () => [line("M88 16H104L88 32H104", C.blue, 5), line("M108 4H118L108 14H118", C.blue, 4)],
  steam: () => both(path("M38 100Q22 104 20 116Q30 124 44 114Q48 106 38 100Z", C.grayLight)),
  hand: (x, y, rot = 0, s = 1) => group(`translate(${x} ${y}) rotate(${rot}) scale(${s})`,
    path("M-22 -6Q-22 -20 -12 -20H14Q24 -20 24 -8V10Q24 24 8 24H-8Q-22 24 -22 10Z", C.face),
    line("M-22 -6Q-22 -20 -12 -20H14Q24 -20 24 -8V10Q24 24 8 24H-8Q-22 24 -22 10Z", C.brownLight, 3),
    line("M-10 -20V2M2 -20V2M14 -20V2", C.brownLight, 3)),
  cowboyHat: () => [path("M4 34Q64 52 124 34Q120 44 64 50Q8 44 4 34Z", C.brown), path("M30 36Q28 6 48 4Q64 12 80 4Q100 6 98 36Q64 46 30 36Z", C.brownLight), path("M30 28Q64 38 98 28V36Q64 46 30 36Z", C.brown)],
  partyHat: () => [path("M50 16L80 6L72 36Z", C.purple), circle(80, 6, 6, C.yellow), line("M56 18L74 14M60 28L76 22", C.pink, 4)],
  blower: () => [rect(66, 86, 28, 8, C.blue, 3, -10), path("M92 80Q110 72 116 84Q110 94 96 92Z", C.pink)],
  confetti: () => [rect(14, 20, 6, 10, C.blue, 1, 20), rect(106, 50, 6, 10, C.green, 1, -30), circle(20, 100, 4, C.pink), rect(100, 104, 6, 10, C.orange, 1, 40)],
  sunglasses: () => [path("M18 42H110V50Q106 68 88 68Q72 68 68 52H60Q56 68 40 68Q22 68 18 50Z", C.ink), path("M26 48H50Q48 56 40 58Z", C.grayDark)],
  nerdGlasses: () => [both(circle(42, 52, 16, C.ink), circle(42, 52, 11, C.white), circle(44, 52, 5, C.ink)), rect(56, 48, 16, 6, C.ink)],
  nerdTeeth: () => [line("M42 84Q64 100 86 84", C.ink), rect(56, 88, 8, 10, C.white, 1), rect(64, 88, 8, 10, C.white, 1)],
  monocle: () => [circle(84, 52, 17, C.ink), circle(84, 52, 12, C.skyLight), circle(84, 52, 5, C.ink), line("M100 58Q108 90 96 116", C.yellow, 3)],
  disguise: () => [
    both(circle(42, 52, 15, C.ink), circle(42, 52, 10, C.white), circle(44, 52, 5, C.ink)), rect(54, 48, 20, 5, C.ink),
    both(line("M30 36L54 30", C.ink, 7)),
    ellipse(64, 72, 10, 13, C.blush),
    path("M38 86Q50 78 64 84Q78 78 90 86Q80 94 64 88Q48 94 38 86Z", C.ink),
  ],
  mask: () => [path("M26 66Q64 58 102 66V92Q64 112 26 92Z", C.white), line("M26 70L10 56M102 70L118 56M26 88L12 96M102 88L116 96", C.grayLight, 3), line("M38 76H90M40 86H88", C.grayLight, 3)],
  thermometer: () => [rect(70, 82, 48, 9, C.white, 4.5, -25), circle(72, 98, 8, C.red)],
  bandage: () => [path("M14 32Q64 6 114 32V46Q64 22 14 46Z", C.white), rect(54, 18, 18, 14, C.blush, 2)],
  tissue: () => [path("M70 78Q96 66 112 82Q114 104 92 112Q70 108 70 78Z", C.white)],
  horns: () => both(path("M16 26Q14 4 28 0Q24 14 34 22Z", C.violet)),
  ears: () => both(path("M14 44L14 4L48 22Z", C.orange), path("M20 36L20 14L40 26Z", C.blush)),
  cloud: () => [circle(30, 70, 22, C.grayLight), circle(64, 74, 26, C.grayLight), circle(98, 70, 22, C.grayLight), circle(46, 92, 20, C.grayLight), circle(84, 92, 20, C.grayLight)],
  steamNose: () => both(path("M48 96Q30 92 22 102Q22 114 38 112Q46 108 48 96Z", C.white)),
};

// Hearts drawn in the plain heart shape, used by the hearts block too.
export const plainHeart = (fill) => svg(heart(64, 68, 116, fill));
