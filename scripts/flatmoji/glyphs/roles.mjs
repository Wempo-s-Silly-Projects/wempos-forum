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

// People & Body: gestures and jobs. Each is the bust from ../people.mjs plus
// a pose, an outfit, a hat or a prop, drawn for person / man / woman and all
// five skin tones.

import { C, svg, circle, ellipse, rect, path, line, star, group } from "../kit.mjs";
import { capsule } from "../body.mjs";
import { bust, trio, gendered, smallHand, skin, EYES, MOUTH } from "../people.mjs";

const NAVY = "#1e3a8a";
const GOLD = "#eab308";
// White fabric is slate-200, so coats and hats still show on a white page.
const CLOTH = C.grayLight;
const vee = (fill) => path("M50 90L64 112L78 90Z", fill);
const tie = (fill) => [vee(C.white), path("M60 92H68L70 112L64 120L58 112Z", fill)];
const coat = (fill = CLOTH) => [rect(12, 90, 104, 38, fill, 0), vee(C.skyLight), line("M64 112V128", C.gray, 2)];
const cap = (fill, badge) => [path("M32 36Q32 8 64 8Q96 8 96 36Z", fill), rect(28, 32, 72, 8, fill, 4), badge ? circle(64, 22, 6, badge) : null];
const hardHat = (fill) => [path("M30 38Q30 6 64 6Q98 6 98 38Z", fill), rect(24, 34, 80, 8, fill, 4), rect(60, 8, 8, 28, C.white, 3)];
const goggles = (lens) => [rect(42, 48, 44, 16, C.grayDark, 8), circle(53, 56, 7, lens), circle(75, 56, 7, lens)];
const arm = (outfit, x1, y1, x2, y2) => [line(`M${x1} ${y1}L${x2} ${y2}`, outfit, 18)];

// A person with an arm (sleeve in the outfit colour) and a small hand.
const pose = (t, who, extra, opts = {}) => {
  const s = skin(t[0]);
  return svg(bust(s, { who, ...opts }), typeof extra === "function" ? extra(s, opts.outfit ?? "#38bdf8") : extra);
};

export const toned = {
  // person-gesture
  ...gendered("1F64D", (t, who) => svg(bust(t, { who, face: [EYES.sad(), MOUTH.frown()] }))),
  ...gendered("1F64E", (t, who) => svg(bust(t, { who, face: [EYES.frown(), MOUTH.pout()] }))),
  ...gendered("1F645", (t, who) => pose(t, who, (s) => [
    capsule(26, 126, 98, 94, 14, s), capsule(102, 126, 30, 94, 14, s),
    circle(100, 93, 10, s.shade), circle(100, 93, 8, s.fill), circle(28, 93, 10, s.shade), circle(28, 93, 8, s.fill),
  ], { face: [EYES.frown(), MOUTH.flat()] })),
  ...gendered("1F646", (t, who) => pose(t, who, (s, o) => [
    line("M18 110Q4 40 40 16Q64 4 88 16Q124 40 110 110", o, 14),
    circle(64, 9, 10, s.shade), circle(64, 9, 8, s.fill),
  ])),
  ...gendered("1F481", (t, who) => pose(t, who, (s, o) => [arm(o, 96, 124, 108, 92),
    smallHand(s, 88, 46, 0.42, 80, { fingers: [0, 0, 0, 0], thumb: "up" })])),
  ...gendered("1F64B", (t, who) => pose(t, who, (s, o) => [arm(o, 98, 118, 106, 50),
    smallHand(s, 80, -6, 0.42, 8, {})], { face: [EYES.dot(), MOUTH.open()] })),
  ...gendered("1F9CF", (t, who) => pose(t, who, (s) => [
    smallHand(s, 82, 30, 0.38, -30, { fingers: ["up", "fold", "fold", "fold"], thumb: "in" })])),
  ...gendered("1F647", (t, who) => svg(group("translate(0 12)", bust(t, { who, face: [EYES.closed(), MOUTH.flat()] })))),
  ...gendered("1F926", (t, who) => pose(t, who, (s) => [
    smallHand(s, 30, 22, 0.56, -8, { fingers: ["up", "up", "up", "up"], thumb: "out" })], { face: [EYES.closed(), MOUTH.frown()] })),
  ...gendered("1F937", (t, who) => pose(t, who, (s, o) => [
    arm(o, 24, 112, 14, 92), arm(o, 104, 112, 114, 92),
    smallHand(s, -8, 34, 0.36, -60, { fingers: [0, 0, 0, 0], thumb: "up" }),
    smallHand(s, 82, 34, 0.36, 60, { fingers: [0, 0, 0, 0], thumb: "up" }, true),
  ], { face: [EYES.dot(), MOUTH.flat(), line("M46 44Q53 40 60 44M68 44Q75 40 82 44", C.ink, 3)] })),

  // person-role
  ...trio("2695", (t, who) => svg(bust(t, { who, outfit: CLOTH,
    clothes: [coat(), line("M48 92Q46 114 58 118M80 92Q82 114 70 118", C.grayDark, 3), circle(64, 119, 5, C.grayDark)] }))),
  ...trio("1F393", (t, who) => svg(bust(t, { who, outfit: C.black,
    hat: [path("M20 24L64 6L108 24L64 42Z", C.black), rect(40, 26, 48, 14, C.black, 3), line("M104 24V44", GOLD, 3), circle(104, 46, 4, GOLD)] }))),
  ...trio("1F3EB", (t, who) => svg(bust(t, { who, outfit: C.purple, glasses: true,
    behind: [rect(2, 6, 124, 76, C.greenDark, 8), line("M12 20H40M12 32H30M96 24L114 24", C.white, 3)] }))),
  ...trio("2696", (t, who) => svg(bust(t, { who, outfit: C.black, clothes: [path("M44 90L64 106L84 90L80 98L64 114L48 98Z", C.white)] }))),
  ...trio("1F33E", (t, who) => svg(bust(t, { who, outfit: C.green,
    clothes: [rect(38, 100, 52, 28, C.blue, 4), line("M44 90V104M84 90V104", C.blue, 5)],
    hat: [ellipse(64, 30, 50, 10, C.yellow), path("M40 30Q40 6 64 6Q88 6 88 30Z", C.yellow), rect(40, 22, 48, 6, C.red)] }))),
  ...trio("1F373", (t, who) => svg(bust(t, { who, outfit: CLOTH, clothes: [line("M54 96L74 112M74 96L54 112", C.grayLight, 4)],
    hat: [chefHat(C.gray, 2), chefHat(C.white, 0), line("M38 32H90", C.grayLight, 3)] }))),
  ...trio("1F527", (t, who) => svg(bust(t, { who, outfit: C.blueDark, hat: cap(C.blueDark) }),
    line("M96 128L118 80", C.gray, 8), circle(118, 78, 9, C.gray), rect(115, 66, 6, 10, C.white))),
  ...trio("1F3ED", (t, who) => svg(bust(t, { who, outfit: C.grayDark, hat: [hardHat(C.gray), goggles(C.skyLight)], face: MOUTH.flat() }))),
  ...trio("1F4BC", (t, who) => svg(bust(t, { who, outfit: C.grayDark, clothes: tie(C.red) }))),
  ...trio("1F52C", (t, who) => svg(bust(t, { who, outfit: CLOTH, clothes: coat(), hat: goggles(C.skyLight), face: MOUTH.smile() }),
    path("M100 86H112V96L120 120H92L100 96Z", C.green), rect(98, 82, 16, 6, C.grayLight, 2))),
  ...trio("1F4BB", (t, who) => svg(bust(t, { who, outfit: C.purple }), rect(22, 92, 84, 36, C.grayLight, 6), circle(64, 110, 5, C.gray))),
  ...trio("1F3A4", (t, who) => svg(bust(t, { who, outfit: C.violet, face: [EYES.closed(), MOUTH.open()] }),
    line("M92 120L80 84", C.black, 6), circle(78, 78, 10, C.grayDark), line("M70 76H86M72 82H86", C.gray, 2))),
  ...trio("1F3A8", (t, who) => svg(bust(t, { who, outfit: C.orange,
    hat: [ellipse(60, 22, 34, 12, C.red, -8), circle(64, 10, 4, C.red)] }),
    ellipse(96, 110, 28, 18, "#fde68a", -15), circle(86, 104, 5, C.red), circle(98, 100, 5, C.blue), circle(108, 108, 5, C.green), circle(96, 116, 4, "#fffbeb"))),
  ...trio("2708", (t, who) => svg(bust(t, { who, outfit: NAVY, clothes: [vee(C.white), line("M22 100H40M88 100H106", GOLD, 4)],
    hat: [cap(NAVY, GOLD), path("M56 14L64 8L72 14L64 18Z", GOLD)] }))),
  ...trio("1F680", (t, who) => svg(circle(64, 54, 46, C.grayLight), bust(t, { who, outfit: CLOTH,
    clothes: [rect(40, 100, 20, 14, C.blue, 3), circle(84, 108, 6, C.red)] }), line("M18 54a46 46 0 1 0 92 0a46 46 0 1 0 -92 0", C.gray, 4))),
  ...trio("1F692", (t, who) => svg(bust(t, { who, outfit: "#7c2d12", clothes: line("M12 110H116", C.yellow, 6),
    hat: [path("M28 38Q28 4 64 4Q100 4 100 38Z", C.red), ellipse(64, 38, 44, 7, C.redDark), path("M54 10H74L72 30H56Z", GOLD)] }))),
  ...gendered("1F46E", (t, who) => svg(bust(t, { who, outfit: NAVY, clothes: [vee(C.skyLight), star(84, 104, 7, 3, GOLD)], hat: cap(NAVY, GOLD) }))),
  ...gendered("1F575", (t, who) => svg(bust(t, { who, outfit: "#a16207", clothes: [path("M44 90L64 120L84 90Z", "#854d0e")],
    hat: [ellipse(64, 30, 46, 8, "#57534e"), path("M38 30Q36 6 64 8Q92 6 90 30Z", "#57534e"), rect(38, 22, 52, 6, C.black)] }),
    circle(100, 100, 12, C.grayDark), circle(100, 100, 8, C.skyLight), line("M108 110L120 124", C.brown, 6))),
  ...gendered("1F482", (t, who) => svg(bust(t, { who, outfit: C.red, clothes: [line("M64 90V128", GOLD, 3), circle(64, 104, 3, GOLD), circle(64, 118, 3, GOLD)],
    hat: rect(32, -4, 64, 50, C.black, 26), face: [EYES.dot(), MOUTH.flat(), line("M48 72Q64 80 80 72", GOLD, 3)] }))),
  "1F977": (t) => { const s = skin(t[0]); return svg(bust(s, { outfit: C.black, hair: "none",
    hat: [path("M32 52Q30 18 64 18Q98 18 96 52Z", C.black), path("M32 62Q34 90 64 90Q94 90 96 62Z", C.black), rect(34, 46, 60, 18, s.fill, 8), EYES.frown(),
      line("M96 40L118 30M96 46L120 46", C.red, 5)] })); },
  ...gendered("1F477", (t, who) => svg(bust(t, { who, outfit: C.orange, clothes: [line("M30 104H98", C.yellow, 5), line("M52 90V128M76 90V128", C.yellow, 4)],
    hat: hardHat(C.yellow) }))),
  "1FAC5": (t) => svg(bust(t, { outfit: C.purple, hat: crown() })),
  "1F934": (t) => svg(bust(t, { who: "man", outfit: C.blue, clothes: line("M22 98L106 98", GOLD, 4), hat: crown() })),
  "1F478": (t) => svg(bust(t, { who: "woman", outfit: C.pink, hairColor: undefined, hat: crown() })),
  ...gendered("1F473", (t, who) => svg(bust(t, { who, outfit: C.green, hair: who === "woman" ? "long" : "none",
    hat: [path("M30 50Q26 6 64 6Q102 6 98 50Q80 32 64 40Q48 32 30 50Z", C.orange), line("M36 30Q64 16 92 40M40 42Q64 22 88 24", "#ea580c", 4), circle(64, 30, 5, C.red)] }))),
  "1F472": (t) => svg(bust(t, { who: "man", outfit: NAVY, hat: [path("M34 40Q34 12 64 12Q94 12 94 40Z", C.redDark), circle(64, 10, 5, C.black)] })),
  "1F9D5": (t) => svg(bust(t, { who: "woman", hair: "none", outfit: C.violet,
    behind: path("M22 128V60Q22 14 64 14Q106 14 106 60V128Z", "#7c3aed"),
    hat: path("M30 60Q28 16 64 16Q100 16 98 60Q96 30 64 28Q32 30 30 60Z", "#8b5cf6") })),
  ...gendered("1F935", (t, who) => svg(bust(t, { who, outfit: C.black, clothes: [vee(C.white), path("M56 94L64 98L72 94V102L64 98L56 102Z", C.black)] }))),
  ...gendered("1F470", (t, who) => svg(bust(t, { who, outfit: CLOTH,
    behind: path("M20 128Q14 40 40 20Q64 6 88 20Q114 40 108 128Z", "#f1f5f9"), hat: [circle(52, 22, 4, C.white), circle(64, 18, 5, C.white), circle(76, 22, 4, C.white)] }))),
  "1F930": (t) => pregnant(t, "woman"),
  "1FAC3": (t) => pregnant(t, "man"),
  "1FAC4": (t) => pregnant(t, "person"),
  "1F931": (t) => { const s = skin(t[0]); return svg(bust(s, { who: "woman", outfit: C.pink, face: [EYES.closed(), MOUTH.smile()] }),
    ellipse(64, 114, 34, 16, C.skyLight), circle(52, 106, 12, s.shade), circle(52, 106, 10, s.fill)); },
  ...trio("1F37C", (t, who) => { const s = skin(t[0]); return svg(bust(s, { who, outfit: C.green }),
    ellipse(52, 114, 32, 16, C.skyLight), circle(42, 106, 12, s.shade), circle(42, 106, 10, s.fill),
    group("rotate(-40 92 104)", rect(84, 92, 16, 28, C.white, 5), rect(88, 84, 8, 10, C.orange, 3))); }),
};

function chefHat(fill, grow) {
  return [circle(46, 14, 12 + grow, fill), circle(64, 8, 14 + grow, fill), circle(82, 14, 12 + grow, fill), rect(38 - grow, 14, 52 + 2 * grow, 22 + grow, fill, 3)];
}
function crown() {
  return [path("M34 30L38 6L52 20L64 2L76 20L90 6L94 30Z", GOLD), rect(34, 26, 60, 8, GOLD, 2), circle(64, 30, 3, C.red), circle(48, 30, 3, C.blue), circle(80, 30, 3, C.blue)];
}
function pregnant(t, who) {
  const s = skin(t[0]);
  return svg(bust(s, { who, outfit: C.pink }), ellipse(70, 124, 40, 22, "#ec4899"), capsule(40, 108, 72, 112, 10, s));
}
