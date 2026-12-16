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

// People & Body, part 1: hands and body parts. Everything with a skin is in
// `toned`, so it gets all five skin tones as well as the default yellow.

import { C, svg, circle, ellipse, rect, path, line, heart } from "../kit.mjs";
import { skin, capsule, hand, sideFist, frontFist, motionLines, turn, flip, shrink } from "../body.mjs";

const backLines = (s) => line("M44 96Q64 104 84 96", s.shade, 3);
const palmLines = (s) => line("M50 88Q62 100 82 90", s.shade, 3);
// The back of an upright hand: mirrored so the thumb sits on the right.
const back = (s, opts) => flip(hand(s, opts), backLines(s));
const pointUp = (s) => back(s, { fingers: ["up", "fold", "fold", "fold"], thumb: "in" });
const nail = (x, y, fill) => ellipse(x, y, 5, 6, fill);
const HEART_D = "M64 112C56 104 14 80 14 50C14 30 28 20 42 20C52 20 60 26 64 34C68 26 76 20 86 20C100 20 114 30 114 50C114 80 72 104 64 112Z";
const sparks = () => [line("M20 18L28 30M64 4V18M108 18L100 30", C.yellow, 5)];
const two = (t) => [skin(t[0]), skin(t[1] ?? t[0])];

const handshake = (t) => { const [a, b] = two(t); return svg(
    rect(0, 50, 30, 34, C.blue, 6), rect(98, 50, 30, 34, C.purple, 6),
    rect(24, 48, 62, 38, a.shade, 18), rect(26.5, 50.5, 57, 33, a.fill, 16),
    rect(46, 56, 58, 40, b.shade, 18), rect(48.5, 58.5, 53, 35, b.fill, 16),
    line("M56 66H86M56 76H86", b.shade, 3), capsule(40, 50, 64, 40, 14, a)); };

export const toned = {
  // hand-fingers-open
  "1F44B": (t) => svg(turn(-18, hand(skin(t[0]), { spread: 6 }), palmLines(skin(t[0]))), motionLines("right"), motionLines("left")),
  "1F91A": (t) => svg(back(skin(t[0]), {})),
  "1F590 FE0F": (t) => svg(hand(skin(t[0]), { spread: 12 }), palmLines(skin(t[0]))),
  "270B": (t) => svg(hand(skin(t[0])), palmLines(skin(t[0]))),
  "1F596": (t) => svg(hand(skin(t[0]), { fingers: [-9, -9, 9, 9] }), palmLines(skin(t[0]))),
  "1FAF1": (t) => svg(turn(90, hand(skin(t[0]), { thumb: "up" }))),
  "1FAF2": (t) => svg(turn(-90, flip(hand(skin(t[0]), { thumb: "up" })))),
  "1FAF3": (t) => svg(shrink(1, 0, 10, turn(90, back(skin(t[0]), { thumb: "tuck" })))),
  "1FAF4": (t) => svg(shrink(1, 0, 10, turn(90, hand(skin(t[0]), { thumb: "tuck" }), palmLines(skin(t[0]))))),
  "1FAF7": (t) => svg(turn(-10, hand(skin(t[0]))), motionLines("left")),
  "1FAF8": (t) => svg(flip(turn(-10, hand(skin(t[0])))), motionLines("right")),
  // hand-fingers-partial
  "1F44C": (t) => { const s = skin(t[0]); return svg(hand(s, { fingers: ["fold", "up", "up", "up"], thumb: "tuck" }), line("M30 72a13 13 0 1 0 0.1 0", s.shade, 19), line("M30 72a13 13 0 1 0 0.1 0", s.fill, 14)); },
  "1F90C": (t) => svg(hand(skin(t[0]), { fingers: [14, 5, -5, -14], thumb: "up" })),
  "1F90F": (t) => svg(hand(skin(t[0]), { fingers: ["half", "fold", "fold", "fold"], thumb: "up" })),
  "270C FE0F": (t) => svg(hand(skin(t[0]), { fingers: [-12, 12, "fold", "fold"], thumb: "in" })),
  "1F91E": (t) => svg(hand(skin(t[0]), { fingers: [12, -14, "fold", "fold"], thumb: "in" })),
  "1FAF0": (t) => svg(hand(skin(t[0]), { fingers: [22, "fold", "fold", "fold"], thumb: "up" }), heart(58, 14, 22, C.red)),
  "1F91F": (t) => svg(hand(skin(t[0]), { fingers: ["up", "fold", "fold", "up"], thumb: "out" })),
  "1F918": (t) => svg(hand(skin(t[0]), { fingers: ["up", "fold", "fold", "up"], thumb: "in" })),
  "1F919": (t) => svg(turn(-35, hand(skin(t[0]), { fingers: ["fold", "fold", "fold", "up"], thumb: "out" }))),
  // hand-single-finger
  "1F448": (t) => svg(turn(-90, pointUp(skin(t[0])))),
  "1F449": (t) => svg(turn(90, pointUp(skin(t[0])))),
  "1F446": (t) => svg(pointUp(skin(t[0]))),
  "1F595": (t) => svg(back(skin(t[0]), { fingers: ["fold", "up", "fold", "fold"], thumb: "in" })),
  "1F447": (t) => svg(turn(180, pointUp(skin(t[0])))),
  "261D FE0F": (t) => svg(hand(skin(t[0]), { fingers: ["up", "fold", "fold", "fold"], thumb: "in" })),
  "1FAF5": (t) => { const s = skin(t[0]); return svg(frontFist(s), circle(64, 62, 17, s.shade), circle(64, 62, 14, s.fill), nail(64, 58, "#fecdd3")); },
  // hand-fingers-closed
  "1F44D": (t) => svg(sideFist(skin(t[0]), { thumbUp: true })),
  "1F44E": (t) => svg(turn(180, sideFist(skin(t[0]), { thumbUp: true }))),
  "1FAF9": (t) => svg(turn(-90, sideFist(skin(t[0]), { thumbUp: true }))),
  "1FAFA": (t) => svg(turn(90, flip(sideFist(skin(t[0]), { thumbUp: true })))),
  "270A": (t) => svg(frontFist(skin(t[0]))),
  "1F44A": (t) => svg(shrink(0.86, 9, 12, frontFist(skin(t[0]))), line("M10 30L22 40M4 64H18M10 98L22 88M118 30L106 40M124 64H110M118 98L106 88", C.gray, 4)),
  "1F91B": (t) => svg(flip(sideFist(skin(t[0])))),
  "1F91C": (t) => svg(sideFist(skin(t[0]))),
  // hands
  "1F44F": (t) => svg(shrink(0.78, 4, 26, turn(-24, hand(skin(t[0]), { thumb: "tuck" }))), shrink(0.78, 24, 26, turn(18, flip(hand(skin(t[0]), { thumb: "tuck" })))), motionLines("right"), motionLines("left")),
  "1F64C": (t) => svg(shrink(0.62, 0, 44, turn(-12, hand(skin(t[0])))), shrink(0.62, 48, 44, turn(12, flip(hand(skin(t[0]))))), sparks()),
  "1FAF6": (t) => { const s = skin(t[0]); return svg(line(HEART_D, s.shade, 25), line(HEART_D, s.fill, 19), line("M64 34V20M64 112V96", s.shade, 3)); },
  "1F450": (t) => svg(shrink(0.64, -2, 40, turn(-24, hand(skin(t[0])))), shrink(0.64, 50, 40, turn(24, flip(hand(skin(t[0]))))), motionLines("right"), motionLines("left")),
  "1F932": (t) => { const cup = { fingers: ["half", "half", "half", "half"], thumb: "out" };
    return svg(shrink(0.6, 6, 46, turn(-6, hand(skin(t[0]), cup))), shrink(0.6, 46, 46, turn(6, flip(hand(skin(t[0]), cup))))); },
  "1F91D": handshake,
  // Mixed-tone handshakes (rightward hand 1FAF1 + leftward hand 1FAF2) use the same art.
  "1FAF1 200D 1FAF2": handshake,
  "1F64F": (t) => { const s = skin(t[0]); return svg(
    path("M62 10Q40 30 36 74L28 116H62Z", s.shade), path("M60 15Q43 33 40 74L32 112H60Z", s.fill),
    path("M66 10Q88 30 92 74L100 116H66Z", s.shade), path("M68 15Q85 33 88 74L96 112H68Z", s.fill), sparks()); },
  // hand-prop
  "270D FE0F": (t) => svg(rect(14, 102, 60, 8, C.grayLight, 2), line("M30 104L92 24", C.yellow, 10), path("M26 112L30 98L38 104Z", C.ink), shrink(0.8, 40, 30, sideFist(skin(t[0])))),
  "1F485": (t) => { const s = skin(t[0]); return svg(turn(-20, hand(s, { spread: 5 }), nail(41, 20, C.red), nail(56, 12, C.red), nail(71, 17, C.red), nail(86, 30, C.red)),
    rect(92, 92, 26, 30, C.red, 6), rect(98, 74, 14, 20, C.ink, 3)); },
  "1F933": (t) => { const s = skin(t[0]); return svg(rect(34, 8, 54, 92, C.ink, 10), rect(39, 16, 44, 70, C.sky, 4), circle(61, 93, 3, C.grayDark),
    rect(28, 84, 70, 40, s.shade, 16), rect(30.5, 86.5, 65, 35, s.fill, 14), capsule(32, 88, 34, 60, 14, s)); },
  // body-parts
  "1F4AA": (t) => { const s = skin(t[0]); return svg(capsule(14, 100, 64, 100, 32, s), ellipse(42, 86, 22, 16, s.fill), capsule(66, 100, 78, 42, 28, s), circle(80, 30, 22, s.shade), circle(80, 30, 19, s.fill), line("M70 22Q80 18 90 24", s.shade, 3)); },
  "1F9B5": (t) => { const s = skin(t[0]); return svg(capsule(56, 8, 62, 66, 32, s), capsule(62, 66, 50, 104, 26, s), ellipse(66, 112, 30, 11, s.shade), ellipse(66, 111, 27, 8.5, s.fill)); },
  "1F9B6": (t) => { const s = skin(t[0]); return svg(
    path("M40 120Q20 120 22 96Q26 70 34 44Q40 20 60 18Q84 18 92 40Q100 64 90 88Q84 104 74 112Q62 120 40 120Z", s.shade),
    path("M41 117Q24 116 25 96Q29 71 37 45Q42 23 60 21Q82 21 89 41Q97 64 87 87Q81 102 72 110Q61 117 41 117Z", s.fill),
    circle(40, 18, 9, s.fill), circle(56, 12, 8, s.fill), circle(70, 14, 7, s.fill), circle(82, 20, 6, s.fill), circle(90, 30, 5, s.fill)); },
  "1F442": (t) => { const s = skin(t[0]); return svg(
    path("M70 8C40 8 24 30 24 56C24 76 34 84 42 96C50 110 58 122 74 120C92 118 96 100 92 88C88 76 104 66 104 44C104 22 90 8 70 8Z", s.shade),
    path("M70 12C43 12 28 32 28 56C28 74 37 82 45 94C53 107 60 117 74 116C88 115 92 100 88 89C84 76 100 66 100 44C100 24 88 12 70 12Z", s.fill),
    line("M48 52Q50 30 70 30Q86 32 84 50Q82 64 70 70Q62 76 66 88", s.shade, 6)); },
  "1F9BB": (t) => { const s = skin(t[0]); return svg(
    path("M70 12C43 12 28 32 28 56C28 74 37 82 45 94C53 107 60 117 74 116C88 115 92 100 88 89C84 76 100 66 100 44C100 24 88 12 70 12Z", s.shade),
    path("M70 16C46 16 32 34 32 56C32 73 40 81 48 92C55 104 62 112 74 112C85 111 88 99 84 89C80 76 96 66 96 44C96 26 86 16 70 16Z", s.fill),
    line("M48 52Q50 30 70 30Q86 32 84 50", s.shade, 6), path("M96 30Q114 34 112 62Q110 78 94 78L90 64Q100 60 98 48Q96 40 90 40Z", "#f5f5f4"), circle(66, 60, 6, C.grayDark)); },
  "1F443": (t) => { const s = skin(t[0]); return svg(
    path("M60 8Q76 8 78 30L94 82Q104 98 92 110Q82 118 64 112Q46 118 36 110Q24 98 34 82L46 30Q48 8 60 8Z", s.shade),
    path("M60 12Q73 12 74 31L90 83Q99 97 89 107Q80 113 64 108Q48 113 39 107Q29 97 38 83L50 31Q51 12 60 12Z", s.fill),
    ellipse(50, 98, 7, 5, s.shade), ellipse(78, 98, 7, 5, s.shade)); },
};

export default {
  "1F9BE": () => svg(capsule(14, 100, 64, 100, 32, { fill: C.gray, shade: C.grayDark }), capsule(66, 100, 78, 42, 28, { fill: C.gray, shade: C.grayDark }),
    circle(80, 30, 22, C.grayDark), circle(80, 30, 19, C.gray), circle(66, 100, 8, C.grayDark), circle(30, 100, 4, C.grayDark), circle(48, 100, 4, C.grayDark)),
  "1F9BF": () => svg(capsule(56, 8, 62, 66, 30, { fill: C.gray, shade: C.grayDark }), capsule(62, 66, 54, 104, 16, { fill: C.grayDark, shade: C.black }),
    circle(62, 66, 9, C.black), path("M30 104H96Q100 120 84 120H34Q26 120 30 104Z", C.grayDark)),
  "1F9E0": () => svg(path("M64 16C40 8 14 24 14 50C6 66 14 90 34 96C40 112 60 116 64 104C68 116 88 112 94 96C114 90 122 66 114 50C114 24 88 8 64 16Z", C.pink),
    line("M64 18V104M34 40Q46 44 42 56Q36 66 46 74M94 40Q82 44 86 56Q92 66 82 74M24 70Q34 74 34 86M104 70Q94 74 94 86", "#db2777", 4)),
  "1FAC0": () => svg(rect(44, 4, 12, 30, C.blue, 5), rect(64, 2, 12, 30, C.red, 5), rect(82, 10, 12, 26, C.blueDark, 5),
    path("M64 120C30 114 12 84 18 56C22 34 44 26 64 36C84 22 112 30 112 60C112 90 90 116 64 120Z", C.red), line("M40 58Q52 76 50 98M82 50Q76 74 84 96", C.redDark, 4)),
  "1FAC1": () => svg(rect(58, 4, 12, 48, C.grayLight, 5), line("M64 48L40 62M64 48L88 62", C.grayLight, 8),
    path("M52 56Q20 46 12 82Q8 112 36 114Q54 116 56 96Z", C.pink), path("M76 56Q108 46 116 82Q120 112 92 114Q74 116 72 96Z", C.pink)),
  "1F9B7": () => svg(path("M24 30Q24 8 46 10Q56 12 64 18Q72 12 82 10Q104 8 104 30Q104 54 94 70L90 110Q88 122 80 118L72 82Q64 74 56 82L48 118Q40 122 38 110L34 70Q24 54 24 30Z", C.white),
    line("M24 30Q24 8 46 10Q56 12 64 18Q72 12 82 10Q104 8 104 30Q104 54 94 70L90 110Q88 122 80 118L72 82Q64 74 56 82L48 118Q40 122 38 110L34 70Q24 54 24 30Z", C.gray, 3)),
  "1F9B4": () => {
    const bone = (fill, grow) => [rect(30, 54 - grow, 68, 20 + 2 * grow, fill),
      ...[[28, 54], [28, 74], [100, 54], [100, 74]].map(([x, y]) => circle(x, y, 14 + grow, fill))];
    return svg(turn(-40, ...bone("#a8a29e", 3), ...bone("#e7e5e4", 0)));
  },
  "1F440": () => svg(ellipse(40, 64, 26, 38, C.white), ellipse(88, 64, 26, 38, C.white), line("M40 26A26 38 0 0 1 40 102A26 38 0 0 1 40 26ZM88 26A26 38 0 0 1 88 102A26 38 0 0 1 88 26Z", C.gray, 3),
    circle(30, 66, 13, C.ink), circle(78, 66, 13, C.ink), circle(26, 61, 4, C.white), circle(74, 61, 4, C.white)),
  "1F441 FE0F": () => svg(path("M4 64Q64 0 124 64Q64 128 4 64Z", C.white), line("M4 64Q64 0 124 64Q64 128 4 64Z", C.gray, 3), circle(64, 64, 26, C.brownLight), circle(64, 64, 13, C.ink), circle(72, 56, 6, C.white)),
  "1F445": () => svg(path("M24 30H104V64Q104 120 64 120Q24 120 24 64Z", C.tongue), path("M24 30H104V40Q64 50 24 40Z", "#e11d48"), line("M64 50V96", "#e11d48", 4)),
  "1F444": () => svg(path("M6 62Q34 26 56 40Q64 36 72 40Q94 26 122 62Z", C.red), path("M6 62Q64 74 122 62Q96 104 64 104Q32 104 6 62Z", C.redDark), path("M6 62Q64 70 122 62Q64 66 6 62Z", C.mouth)),
  "1FAE6": () => svg(path("M8 52Q64 40 120 52Q100 104 64 104Q28 104 8 52Z", C.redDark), rect(36, 46, 56, 18, C.white, 4), line("M50 46V64M64 46V64M78 46V64", C.grayLight, 2), path("M8 52Q64 66 120 52", C.red)),
};

