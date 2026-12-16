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

// People & Body: fantasy people (angels, Clauses, heroes, mages, fairies,
// vampires, merfolk, elves, genies, zombies, trolls) and the person symbols.

import { C, svg, circle, ellipse, rect, path, line, star } from "../kit.mjs";
import { bust, gendered, scaleBottom, skin, EYES, MOUTH, HAIR_COLORS } from "../people.mjs";

const GOLD = "#eab308";
const GENIE = { fill: "#60a5fa", shade: "#2563eb", hair: "#1e293b" };
const ZOMBIE = { fill: "#86efac", shade: "#22c55e", hair: "#365314" };
const TROLL = { fill: "#a3b18a", shade: "#7c8a62", hair: "#f97316" };
const santaHat = [path("M30 36Q40 0 80 6Q104 12 110 40L96 36Q90 18 74 18Q54 18 50 36Z", C.red), rect(26, 30, 76, 12, C.white, 6), circle(108, 42, 8, C.white)];
const mask = (fill) => path("M36 50H92Q94 64 82 64Q72 64 68 58H60Q56 64 46 64Q34 64 36 50Z", fill);
const wings = (fill) => [ellipse(22, 70, 20, 34, fill, -25), ellipse(106, 70, 20, 34, fill, 25)];
const fangs = [path("M58 72L60 78L62 72Z", C.white), path("M66 72L68 78L70 72Z", C.white)];
const elfEars = (s) => [path("M36 50L14 36L34 66Z", s.shade), path("M92 50L114 36L94 66Z", s.shade), path("M34 52L19 40L33 62Z", s.fill), path("M94 52L109 40L95 62Z", s.fill)];

export const toned = {
  "1F47C": (t) => svg(wings(C.white), wings("#f1f5f9"), scaleBottom(0.9, bust(t, { hair: "none", outfit: C.skyLight, face: [EYES.closed(), MOUTH.smile()] })),
    line("M40 18a24 8 0 1 0 48 0a24 8 0 1 0 -48 0", GOLD, 5)),
  "1F385": (t) => svg(bust(t, { who: "man", outfit: C.red, beard: true, hairColor: HAIR_COLORS.white, clothes: line("M64 90V128", C.white, 8), hat: santaHat })),
  "1F936": (t) => svg(bust(t, { who: "woman", outfit: C.red, hair: "bun", hairColor: HAIR_COLORS.white, glasses: true, clothes: line("M22 100H106", C.white, 6), hat: santaHat })),
  "1F9D1 200D 1F384": (t) => svg(bust(t, { outfit: C.red, hairColor: HAIR_COLORS.white, clothes: line("M64 90V128", C.white, 8), hat: santaHat })),
  ...gendered("1F9B8", (t, who) => svg(path("M10 128L30 88H98L118 128Z", C.red), bust(t, { who, outfit: C.blue,
    clothes: [path("M52 100L64 92L76 100L64 118Z", C.yellow)], hat: mask(C.blueDark) }))),
  ...gendered("1F9B9", (t, who) => svg(path("M8 128L28 84H100L120 128Z", C.black), bust(t, { who, outfit: C.violet,
    clothes: [star(64, 108, 10, 4, C.black)], hat: mask(C.black), face: [EYES.frown(), line("M56 70Q64 66 72 70", C.ink, 4)] }))),
  ...gendered("1F9D9", (t, who) => svg(bust(t, { who, outfit: C.violet, beard: who !== "woman", hairColor: HAIR_COLORS.white,
    hat: [path("M24 36L64 -8L104 36Z", C.violet), ellipse(64, 36, 46, 7, "#6d28d9"), star(62, 16, 7, 3, C.yellow), star(80, 26, 4, 2, C.yellow)] }))),
  ...gendered("1F9DA", (t, who) => svg(wings(C.skyLight), bust(t, { who, outfit: C.pink,
    hat: [star(64, 18, 7, 3, C.yellow)] }))),
  ...gendered("1F9DB", (t, who) => svg(path("M4 128L18 66L44 90H84L110 66L124 128Z", C.black), path("M30 128L40 92H88L98 128Z", C.redDark),
    bust(t, { who, outfit: C.black, hairColor: C.black, clothes: [path("M48 90L64 110L80 90Z", C.white)], face: [EYES.frown(), line("M56 70Q64 74 72 70", C.ink, 3), fangs] }))),
  ...gendered("1F9DC", (t, who) => svg(bust(t, { who, outfit: "#14b8a6",
    clothes: [line("M28 112Q36 104 44 112Q52 104 60 112Q68 104 76 112Q84 104 92 112Q100 104 108 112", "#0f766e", 3)],
    hat: who === "woman" ? [circle(42, 26, 6, C.pink), circle(52, 22, 5, C.pink)] : null }),
    path("M96 128L108 96L104 118L120 100L112 128Z", "#14b8a6"))),
  ...gendered("1F9DD", (t, who) => { const s = skin(t[0]); return svg(elfEars(s), bust(s, { who, outfit: C.greenDark, hairColor: HAIR_COLORS.blond,
    clothes: [path("M44 90L64 104L84 90Z", C.green)] })); }),
  // No skin tones for these: the loader draws them once.
  ...gendered("1F9DE", (_t, who) => svg(path("M40 128Q30 100 64 96Q98 100 88 128Z", "#93c5fd"),
    bust(GENIE, { who, hair: who === "woman" ? "long" : "none", outfit: "#2563eb", clothes: [rect(18, 100, 14, 8, GOLD, 3), rect(96, 100, 14, 8, GOLD, 3)],
      hat: who === "woman" ? null : [path("M54 22Q64 -2 74 22Z", GENIE.hair), circle(64, 22, 6, GOLD)] }))),
  ...gendered("1F9DF", (_t, who) => svg(bust(ZOMBIE, { who, outfit: "#64748b",
    clothes: [path("M30 128L36 116L42 128Z", C.white), path("M84 128L92 114L98 128Z", C.white)],
    face: [circle(53, 56, 5, C.white), circle(75, 56, 5, C.white), circle(53, 57, 2, C.ink), circle(75, 57, 2, C.ink), line("M56 72L60 69L64 72L68 69L72 72", C.ink, 3)] }))),
  "1F9CC": () => svg(bust(TROLL, { hair: "curly", outfit: "#78716c",
    face: [EYES.dot(), ellipse(64, 66, 9, 7, TROLL.shade), line("M54 76Q64 80 74 76", C.ink, 3)] })),
  "1FAC8": () => svg(path("M18 128Q10 60 34 32Q64 6 94 32Q118 60 110 128Z", "#78350f"),
    [24, 40, 56, 72, 88, 104].map((x) => path(`M${x - 8} 128L${x} 112L${x + 8} 128Z`, "#92400e")),
    ellipse(64, 60, 24, 22, "#d6a77a"), EYES.dot(), line("M56 70Q64 74 72 70", C.ink, 4)),
  // person-symbol
  "1F5E3": () => svg(silhouette(C.grayDark, 0), line("M98 40Q108 52 98 64M106 30Q122 52 106 74M114 20Q134 52 114 84", C.grayDark, 5)),
  "1F464": () => svg(silhouette(C.grayDark, 0)),
  "1F465": () => svg(scaleBottom(0.8, silhouette(C.gray, 22)), silhouette(C.grayDark, -14)),
  "1FAC2": () => svg(silhouette(C.sky, -18), silhouette(C.orange, 18), line("M40 112Q64 96 88 112", C.sky, 12)),
  "1F463": () => svg(foot(40, 70, -12), foot(84, 54, 12)),
  "1FAC6": () => svg([10, 20, 30, 40, 50].map((r) => line(`M${64 - r} 70a${r} ${r + 6} 0 0 1 ${2 * r} 0`, C.grayDark, 4)), line("M64 64V110", C.grayDark, 4)),
};

function silhouette(fill, dx) {
  return [circle(64 + dx, 50, 26, fill), path(`M${16 + dx} 128V116Q${16 + dx} 86 ${64 + dx} 84Q${112 + dx} 86 ${112 + dx} 116V128Z`, fill)];
}
function foot(x, y, rot) {
  return [ellipse(x, y + 18, 14, 22, C.grayDark, rot), ...[[-10, -14, 5], [-2, -18, 5], [6, -16, 4.5], [12, -10, 4]].map(([dx, dy, r]) => circle(x + dx, y + dy, r, C.grayDark))];
}
