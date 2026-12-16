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

// Skin tones and hands. A hand is a rounded palm plus capsule fingers, each
// drawn as an outline in the skin's shade and a fill in the skin colour, so
// fingers that overlap keep a thin line between them.

import { C, line, rect, path, group } from "./kit.mjs";

// Tone 0 is the default yellow; 1..5 are Unicode's light .. dark modifiers.
export const SKINS = Object.freeze([
  { fill: C.face, shade: "#e9a90c", hair: "#78350f" },
  { fill: "#fde4d0", shade: "#e9b896", hair: "#a16207" },
  { fill: "#f0c69e", shade: "#d39b6c", hair: "#78350f" },
  { fill: "#c68f5f", shade: "#a26d42", hair: "#422006" },
  { fill: "#986039", shade: "#764525", hair: "#291409" },
  { fill: "#5f3b26", shade: "#3f2618", hair: "#1c0f07" },
]);
export const skin = (tone = 0) => SKINS[tone] ?? SKINS[0];

// A capsule from (x1, y1) to (x2, y2): outline, then fill.
export function capsule(x1, y1, x2, y2, w, s) {
  const d = `M${x1} ${y1}L${x2} ${y2}`;
  return [line(d, s.shade, w + 5), line(d, s.fill, w)];
}

// An upright hand, palm to the viewer, thumb on the left. fingers is
// [index, middle, ring, pinky] with each "up", "half" or "fold", or a
// number: the angle in degrees to lean that finger (still extended).
// thumb: "out" | "up" | "in" | "tuck".
const FINGER_X = [41, 56, 71, 86];
const FINGER_TOP = [16, 8, 13, 26];
export function hand(s, { fingers = ["up", "up", "up", "up"], thumb = "out", spread = 0 } = {}) {
  const parts = [];
  parts.push(rect(28, 56, 68, 64, s.shade, 26), rect(30.5, 58.5, 63, 59, s.fill, 24));
  const thumbPath = {
    out: [36, 98, 12, 66],
    up: [34, 90, 26, 40],
    in: [36, 102, 70, 92],
    tuck: [36, 100, 50, 88],
  }[thumb];
  fingers.forEach((state, i) => {
    const x = FINGER_X[i];
    if (state === "fold") { parts.push(capsule(x, 70, x, 60, 14, s)); return; }
    const top = state === "half" ? 44 : FINGER_TOP[i];
    const lean = typeof state === "number" ? state : (i - 1.5) * spread;
    const len = 70 - top;
    const rad = (lean * Math.PI) / 180;
    parts.push(capsule(x, 72, x + len * Math.sin(rad), 72 - len * Math.cos(rad), 14, s));
  });
  if (thumbPath) parts.push(capsule(...thumbPath, 16, s));
  return parts;
}

// A fist seen from the side with the thumb on top, knuckles to the right.
// thumbUp puts the thumb straight up (thumbs-up); otherwise it lies on top.
export function sideFist(s, { thumbUp = false, index = false } = {}) {
  const parts = [rect(26, 54, 74, 66, s.shade, 18), rect(28.5, 56.5, 69, 61, s.fill, 16)];
  for (const y of [70, 84, 98]) parts.push(line(`M76 ${y}H98`, s.shade, 3));
  if (thumbUp) parts.push(capsule(42, 60, 42, 16, 18, s));
  else parts.push(capsule(34, 62, 80, 60, 16, s));
  if (index) parts.push(capsule(88, 66, 122, 66, 14, s));
  return parts;
}

// A fist from the front: four knuckles on top, thumb across the fingers.
export function frontFist(s) {
  return [
    rect(24, 38, 80, 82, s.shade, 26), rect(26.5, 40.5, 75, 77, s.fill, 24),
    line("M44 42V70M64 42V70M84 42V70", s.shade, 3),
    capsule(32, 82, 74, 74, 16, s),
  ];
}

export const motionLines = (side = "right") => side === "right"
  ? line("M104 20Q116 30 116 44M110 6Q126 22 124 44", C.gray, 4)
  : line("M24 20Q12 30 12 44M18 6Q2 22 4 44", C.gray, 4);

// Turn a part around the glyph centre.
export const turn = (deg, ...parts) => group(`rotate(${deg} 64 64)`, ...parts);
export const flip = (...parts) => group("translate(128 0) scale(-1 1)", ...parts);
export const shrink = (k, x, y, ...parts) => group(`translate(${x} ${y}) scale(${k})`, ...parts);
export { path };
