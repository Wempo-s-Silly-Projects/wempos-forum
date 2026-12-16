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

// Flatmoji v2 glyphs, keyed by code points (lower-case hex joined by "-",
// no FE0F). Built only from kit.mjs, so they share one system.
import {
  PAL, faceBase, cheeks, featureInk, shape, inner, dot, oval, fillPath, blob, roundRect,
  ellipsePath, inkFor, shadeFor, shapeLit, svg,
} from "./kit.mjs";

const F = featureInk;
const eyes = (y = 31, dx = 10.5, rx = 3.1, ry = 4.6) => oval(36 - dx, y, rx, ry, F) + oval(36 + dx, y, rx, ry, F);
const brows = (y = 21, tilt = 0) =>
  `<path d="M${19} ${y + tilt}Q${25.5} ${y - 3} ${31} ${y}M${41} ${y}Q${46.5} ${y - 3} ${53} ${y + tilt}" fill="none" stroke="${F}" stroke-width="2.6" stroke-linecap="round"/>`;

// --- shared hand/limb shape -------------------------------------------------
function capsule(x1, y1, x2, y2, r) {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const nx = Math.cos(ang + Math.PI / 2) * r, ny = Math.sin(ang + Math.PI / 2) * r;
  const f = (v) => v.toFixed(2);
  return `M${f(x1 + nx)} ${f(y1 + ny)}L${f(x2 + nx)} ${f(y2 + ny)}A${r} ${r} 0 0 0 ${f(x2 - nx)} ${f(y2 - ny)}` +
    `L${f(x1 - nx)} ${f(y1 - ny)}A${r} ${r} 0 0 0 ${f(x1 + nx)} ${f(y1 + ny)}Z`;
}


const mouthSmile = (y = 46, w = 11, depth = 6) =>
  `<path d="M${36 - w} ${y}Q36 ${y + depth} ${36 + w} ${y}" fill="none" stroke="${F}" stroke-width="2.8" stroke-linecap="round"/>`;
const closedEye = (cx, y, up = true) =>
  `<path d="M${cx - 5} ${y}Q${cx} ${up ? y - 5 : y + 5} ${cx + 5} ${y}" fill="none" stroke="${F}" stroke-width="2.8" stroke-linecap="round"/>`;
const tearBlue = "#7CC4F2";

// One thumb hand, four directions, drawn in place (not rotated) so the
// light still comes from the upper left.
function thumbHand(dir) {
  const skin = PAL.skin;
  const lit = (make) => shapeLit(make, skin);
  if (dir === "up") {
    return lit((dx, dy) => capsule(27 + dx * 0.6, 42 + dy * 0.6, 30 + dx * 0.6, 13 + dy * 0.6, 9)) +
      lit((dx, dy) => roundRect(15 + dx, 34 + dy, 42, 31, 11)) +
      inner("M38 44H55M38 51.5H55M38 59H54", skin) + inner("M22 40Q28 43 35 41", skin);
  }
  if (dir === "down") {
    return lit((dx, dy) => capsule(42 + dx * 0.6, 30 + dy * 0.6, 42 + dx * 0.6, 59 + dy * 0.6, 9)) +
      lit((dx, dy) => roundRect(15 + dx, 7 + dy, 42, 31, 11)) +
      inner("M17 13H34M17 20.5H34M18 28H34", skin) + inner("M37 31Q43 29 50 32", skin);
  }
  const left = dir === "left";
  const thumb = left ? [42, 24, 10, 26] : [30, 24, 62, 26];
  const block = left ? [30, 15, 31, 42] : [11, 15, 31, 42];
  const creases = left ? "M37 41V55M44.5 41V55M52 41V54" : "M20 41V55M27.5 41V55M35 41V54";
  return lit((dx, dy) => capsule(thumb[0] + dx * 0.6, thumb[1] + dy * 0.6, thumb[2] + dx * 0.6, thumb[3] + dy * 0.6, 8.5)) +
    lit((dx, dy) => roundRect(block[0] + dx, block[1] + dy, block[2], block[3], 11)) + inner(creases, skin);
}

// Open hand: a palm and fingers (index..pinky as [x, top]), thumb optional.
function openHand(fingers, { thumb = null, palm = [17, 34, 38, 30] } = {}) {
  const skin = PAL.skin;
  let out = "";
  if (thumb) out += shapeLit((dx, dy) => capsule(thumb[0] + dx * 0.6, thumb[1] + dy * 0.6, thumb[2] + dx * 0.6, thumb[3] + dy * 0.6, 6.5), skin);
  for (const [x, top, bottom = 42] of fingers) {
    out += shapeLit((dx, dy) => capsule(x + dx * 0.5, bottom + dy * 0.5, x + dx * 0.5, top + dy * 0.5, 5.4), skin);
  }
  return out + shapeLit((dx, dy) => roundRect(palm[0] + dx, palm[1] + dy, palm[2], palm[3], 12), skin);
}

// One person template: shoulders, head, hair; outfits go on top.
function person({ top = PAL.blue, hair = PAL.hair, hairShape = "short", skin = PAL.skin, extraBody = "", hat = "", face = true } = {}) {
  const shoulders = shapeLit((dx, dy) => `M${12 + dx} ${70 + dy}Q${12 + dx} ${49 + dy} ${36 + dx} ${49 + dy}Q${60 + dx} ${49 + dy} ${60 + dx} ${70 + dy}Z`, top);
  const back = hairShape === "long"
    ? shapeLit((dx, dy) => `M${17 + dx * 0.4} ${44 + dy * 0.4}Q${14 + dx * 0.4} ${12 + dy * 0.4} ${36 + dx * 0.4} ${12 + dy * 0.4}Q${58 + dx * 0.4} ${12 + dy * 0.4} ${55 + dx * 0.4} ${44 + dy * 0.4}Z`, hair)
    : "";
  const head = shapeLit((dx, dy) => blob(36 + dx * 0.7, 30 + dy * 0.7, 16, 0.4), skin);
  const fringe = hat ? "" : shapeLit((dx, dy) => `M${19 + dx * 0.5} ${30 + dy * 0.5}Q${18 + dx * 0.5} ${12 + dy * 0.5} ${36 + dx * 0.5} ${12 + dy * 0.5}Q${54 + dx * 0.5} ${12 + dy * 0.5} ${53 + dx * 0.5} ${30 + dy * 0.5}Q${49 + dx * 0.5} ${21 + dy * 0.5} ${36 + dx * 0.5} ${21 + dy * 0.5}Q${24 + dx * 0.5} ${21 + dy * 0.5} ${19 + dx * 0.5} ${30 + dy * 0.5}Z`, hair);
  const features = face
    ? oval(30, 32, 2.2, 3.2, F) + oval(42, 32, 2.2, 3.2, F) + mouthSmile(39, 5, 3.5).replace('stroke-width="2.8"', 'stroke-width="2.2"') +
      cheeks(36, 9).replaceAll('rx="5.2" ry="3.2"', 'rx="3" ry="2"')
    : "";
  return back + shoulders + extraBody + head + fringe + hat + features;
}

export const GLYPHS = {
  // ---------------------------------------------------------------- faces
  "1f600": () => svg(faceBase() + eyes() + cheeks(46) +
    shape("M17 41Q36 44 55 41Q53 62 36 62Q19 62 17 41Z", F, {
      ink: F, extra: fillPath("M17 40Q36 44 55 40V48Q36 51 17 48Z", PAL.white) + oval(36, 62, 11, 6, PAL.tongue),
    })),
  // 🥹 face holding back tears
  "1f979": () => svg(faceBase() + brows(19, 3) +
    shape(ellipsePath(25.5, 32, 6.5, 7.5), PAL.white, { outline: 1.6, extra: fillPath("M18 34Q25.5 40 33 34V42H18Z", tearBlue) }) +
    shape(ellipsePath(46.5, 32, 6.5, 7.5), PAL.white, { outline: 1.6, extra: fillPath("M39 34Q46.5 40 54 34V42H39Z", tearBlue) }) +
    dot(26.5, 32, 4, F) + dot(47.5, 32, 4, F) + dot(28, 30, 1.4, PAL.white) + dot(49, 30, 1.4, PAL.white) +
    `<path d="M29 50Q32.5 47 36 49.5Q39.5 47 43 50" fill="none" stroke="${F}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>` + cheeks(47, 18)),
  // 😎 smiling face with sunglasses
  "1f60e": () => svg(faceBase() + mouthSmile(47, 11, 7) +
    shape("M13 26H59V30Q57 40 47 40Q39 40 37 31H35Q33 40 25 40Q15 40 13 30Z", PAL.black, {
      glint: "M18 29L24 29L20 35Z M42 29L48 29L44 35Z",
    })),
  // 😭 loudly crying face
  "1f62d": () => svg(faceBase() + closedEye(25.5, 30, false) + closedEye(46.5, 30, false) + brows(20, 3) +
    shape("M22 26Q20 50 23 66H29Q32 50 30 30Z", tearBlue, { outline: 1.6 }) +
    shape("M50 26Q52 50 49 66H43Q40 50 42 30Z", tearBlue, { outline: 1.6 }) +
    shape(ellipsePath(36, 50, 9, 7.5), F, { ink: F, extra: oval(36, 56, 6, 3.5, PAL.tongue) })),
  // 🙃 upside-down face (features flipped; the light stays upper left)
  "1f643": () => svg(faceBase() + oval(25.5, 45, 3.1, 4.6, F) + oval(46.5, 45, 3.1, 4.6, F) +
    shape("M20 30Q36 12 52 30Q36 24 20 30Z", F, { ink: F }) + cheeks(30, 17)),
  // 🥴 woozy face
  "1f974": () => svg(faceBase() + oval(25, 30, 3.6, 5.2, F) + closedEye(47, 31) +
    `<path d="M22 49Q27 44 32 49T42 49T51 46" fill="none" stroke="${F}" stroke-width="2.8" stroke-linecap="round"/>` +
    cheeks(43, 18, PAL.coral).replaceAll('fill-opacity="0.45"', 'fill-opacity="0.7"')),
  // 🥱 yawning face
  "1f971": () => svg(faceBase() + closedEye(25.5, 29, false) + closedEye(46.5, 29, false) +
    `<path d="M19 21L28 19M53 21L44 19" fill="none" stroke="${F}" stroke-width="2.6" stroke-linecap="round"/>` +
    shape(ellipsePath(36, 49, 8, 11), F, { ink: F, extra: oval(36, 57, 5.5, 4, PAL.tongue) }) + cheeks(44, 19)),
  // 🫫 cracking face (E18)
  "1faeb": () => svg(faceBase() + eyes(31, 10.5, 2.8, 4) +
    `<path d="M27 48H45" fill="none" stroke="${F}" stroke-width="2.8" stroke-linecap="round"/>` +
    inner("M36 7L32 15L38 20L33 27M59 31L52 33L54 40L48 43M14 45L21 46L19 53", PAL.yellow, 2)),

  // ---------------------------------------------------------------- hands
  // 👋 waving hand
  "1f44b": () => svg(
    `<path d="M8 22Q6 30 9 37M13 17Q10 28 13 38M60 46Q64 52 61 60" fill="none" stroke="${inkFor(PAL.sky)}" stroke-width="2.2" stroke-linecap="round"/>` +
    openHand([[24, 12], [32, 8], [40, 10], [48, 17, 44]], { thumb: [20, 50, 12, 36], palm: [17, 32, 38, 32] }) +
    inner("M24 40V34M32 40V33M40 40V34", PAL.skin)),
  "1f44d": () => svg(thumbHand("up")),
  "1f44e": () => svg(thumbHand("down")),
  "1faf9": () => svg(thumbHand("left")),
  "1fafa": () => svg(thumbHand("right")),
  // ✌ victory hand
  "270c": () => svg(
    shapeLit((dx, dy) => capsule(28 + dx * 0.5, 40 + dy * 0.5, 21 + dx * 0.5, 9 + dy * 0.5, 5.6), PAL.skin) +
    shapeLit((dx, dy) => capsule(38 + dx * 0.5, 40 + dy * 0.5, 47 + dx * 0.5, 10 + dy * 0.5, 5.6), PAL.skin) +
    shapeLit((dx, dy) => roundRect(19 + dx, 35 + dy, 36, 30, 12), PAL.skin) +
    inner("M38 46H53M38 53.5H53", PAL.skin) + inner("M22 44Q28 48 35 45", PAL.skin)),
  // 🫶 heart hands
  "1faf6": () => svg(
    fillPath("M36 58L16 36Q10 26 18 19Q27 13 36 25Q45 13 54 19Q62 26 56 36Z", PAL.pink, "0.35") +
    shapeLit((dx, dy) => `M${36 + dx * 0.5} ${60 + dy * 0.5}L${13 + dx * 0.5} ${37 + dy * 0.5}Q${5 + dx * 0.5} ${24 + dy * 0.5} ${16 + dx * 0.5} ${15 + dy * 0.5}Q${27 + dx * 0.5} ${8 + dy * 0.5} ${36 + dx * 0.5} ${20 + dy * 0.5}L${36 + dx * 0.5} ${28 + dy * 0.5}Q${27 + dx * 0.5} ${17 + dy * 0.5} ${20 + dx * 0.5} ${22 + dy * 0.5}Q${14 + dx * 0.5} ${27 + dy * 0.5} ${19 + dx * 0.5} ${35 + dy * 0.5}L${36 + dx * 0.5} ${52 + dy * 0.5}Z`, PAL.skin) +
    shapeLit((dx, dy) => `M${36 + dx * 0.5} ${60 + dy * 0.5}L${59 + dx * 0.5} ${37 + dy * 0.5}Q${67 + dx * 0.5} ${24 + dy * 0.5} ${56 + dx * 0.5} ${15 + dy * 0.5}Q${45 + dx * 0.5} ${8 + dy * 0.5} ${36 + dx * 0.5} ${20 + dy * 0.5}L${36 + dx * 0.5} ${28 + dy * 0.5}Q${45 + dx * 0.5} ${17 + dy * 0.5} ${52 + dx * 0.5} ${22 + dy * 0.5}Q${58 + dx * 0.5} ${27 + dy * 0.5} ${53 + dx * 0.5} ${35 + dy * 0.5}L${36 + dx * 0.5} ${52 + dy * 0.5}Z`, PAL.skin) +
    inner("M10 27Q14 22 20 22M9 33Q14 28 21 28M62 27Q58 22 52 22M63 33Q58 28 51 28", PAL.skin) +
    shapeLit((dx, dy) => capsule(24 + dx * 0.4, 47 + dy * 0.4, 34 + dx * 0.4, 57 + dy * 0.4, 5), PAL.skin) +
    shapeLit((dx, dy) => capsule(48 + dx * 0.4, 47 + dy * 0.4, 38 + dx * 0.4, 57 + dy * 0.4, 5), PAL.skin)),
  // ☝ index pointing up
  "261d": () => svg(
    shapeLit((dx, dy) => capsule(27 + dx * 0.5, 40 + dy * 0.5, 27 + dx * 0.5, 7 + dy * 0.5, 6), PAL.skin) +
    shapeLit((dx, dy) => roundRect(19 + dx, 33 + dy, 36, 32, 12), PAL.skin) +
    inner("M36 43H53M36 50.5H53M36 58H52", PAL.skin) + inner("M21 46Q24 50 29 49", PAL.skin)),

  // ---------------------------------------------------------------- objects
  // 🫌 monarch butterfly (E18)
  "1facc": () => svg(
    shapeLit((dx, dy) => `M${34 + dx * 0.4} ${34 + dy * 0.4}Q${18 + dx * 0.4} ${6 + dy * 0.4} ${7 + dx * 0.4} ${16 + dy * 0.4}Q${3 + dx * 0.4} ${32 + dy * 0.4} ${33 + dx * 0.4} ${38 + dy * 0.4}Z`, PAL.tangerine) +
    shapeLit((dx, dy) => `M${38 + dx * 0.4} ${34 + dy * 0.4}Q${54 + dx * 0.4} ${6 + dy * 0.4} ${65 + dx * 0.4} ${16 + dy * 0.4}Q${69 + dx * 0.4} ${32 + dy * 0.4} ${39 + dx * 0.4} ${38 + dy * 0.4}Z`, PAL.tangerine) +
    shapeLit((dx, dy) => `M${33 + dx * 0.4} ${40 + dy * 0.4}Q${12 + dx * 0.4} ${42 + dy * 0.4} ${15 + dx * 0.4} ${58 + dy * 0.4}Q${24 + dx * 0.4} ${64 + dy * 0.4} ${34 + dx * 0.4} ${46 + dy * 0.4}Z`, PAL.tangerine) +
    shapeLit((dx, dy) => `M${39 + dx * 0.4} ${40 + dy * 0.4}Q${60 + dx * 0.4} ${42 + dy * 0.4} ${57 + dx * 0.4} ${58 + dy * 0.4}Q${48 + dx * 0.4} ${64 + dy * 0.4} ${38 + dx * 0.4} ${46 + dy * 0.4}Z`, PAL.tangerine) +
    inner("M32 33Q20 20 10 18M33 36Q20 30 8 27M32 44Q24 48 18 55M40 33Q52 20 62 18M39 36Q52 30 64 27M40 44Q48 48 54 55", PAL.tangerine, 1.8) +
    [[10, 17], [7, 24], [14, 11], [62, 17], [65, 24], [58, 11], [17, 57], [55, 57]].map(([x, y]) => dot(x, y, 1.5, PAL.white)).join("") +
    shape(capsule(36, 58, 36, 26, 3.2), PAL.black) +
    `<path d="M35 27Q31 19 27 17M37 27Q41 19 45 17" fill="none" stroke="${PAL.black}" stroke-width="1.8" stroke-linecap="round"/>`),
  // 🫝 pickle (E18)
  "1fadd": () => svg(
    shapeLit((dx, dy) => capsule(17 + dx * 0.4, 57 + dy * 0.4, 55 + dx * 0.4, 15 + dy * 0.4, 12), PAL.olive, { glint: capsule(19, 45, 36, 26, 2) }) +
    [[24, 46], [32, 37], [40, 29], [28, 53], [44, 38], [36, 46], [48, 26], [21, 39], [52, 32]].map(([x, y]) => dot(x, y, 1.7, inkFor(PAL.olive))).join("")),
  // 🛙 lighthouse (E18)
  "1f6d9": () => svg(
    shapeLit((dx, dy) => blob(36 + dx * 0.3, 64 + dy * 0.3, 22, 1).replace(/^/, "") , PAL.grey) +
    shapeLit((dx, dy) => `M${26 + dx * 0.5} ${60 + dy * 0.5}L${29 + dx * 0.5} ${26 + dy * 0.5}H${43 + dx * 0.5}L${46 + dx * 0.5} ${60 + dy * 0.5}Z`, PAL.white,
      { extra: fillPath("M20 32H52V40H20Z M20 48H52V56H20Z", PAL.red) }) +
    shape(roundRect(28, 14, 16, 13, 3), PAL.yellow, { extra: fillPath("M28 14H36V27H28Z", PAL.white, "0.5") }) +
    shapeLit((dx, dy) => `M${25 + dx * 0.4} ${15 + dy * 0.4}L${36 + dx * 0.4} ${5 + dy * 0.4}L${47 + dx * 0.4} ${15 + dy * 0.4}Z`, PAL.red) +
    `<path d="M47 20L64 15M47 22L64 26M25 20L8 15M25 22L8 26" stroke="${PAL.yellow}" stroke-width="2.4" stroke-linecap="round"/>`),
  // 🪋 meteor (E18)
  "1fa8b": () => svg(
    shape("M38 44L8 10Q22 14 30 22L14 8Q34 14 46 34Z", PAL.tangerine, { extra: fillPath("M40 40L18 14Q30 20 44 34Z", PAL.yellow) }) +
    shapeLit((dx, dy) => blob(46 + dx * 0.6, 46 + dy * 0.6, 15, 1.4, 2), PAL.brown) +
    dot(41, 43, 2.6, shadeFor(PAL.brown)) + dot(51, 50, 3.2, shadeFor(PAL.brown)) + dot(48, 40, 1.8, shadeFor(PAL.brown))),
  // 🪌 eraser (E18)
  "1fa8c": () => svg(
    shapeLit((dx, dy) => `M${8 + dx * 0.5} ${44 + dy * 0.5}L${36 + dx * 0.5} ${16 + dy * 0.5}L${64 + dx * 0.5} ${32 + dy * 0.5}L${36 + dx * 0.5} ${60 + dy * 0.5}Z`, PAL.pink) +
    shape("M26 26L36 16L64 32L54 42Z", PAL.blue) +
    inner("M30 22L58 38", PAL.blue)),
  // 🪍 net with handle (E18)
  "1fa8d": () => svg(
    shape(capsule(12, 64, 32, 40, 3.4), PAL.brown) +
    shape(ellipsePath(46, 26, 19, 19), PAL.white, { outline: 0, extra: "" }).replace(/fill="#F7F4EE"/, 'fill="#F7F4EE" fill-opacity="0.35"') +
    inner("M30 14L62 38M27 24L56 45M34 9L64 30M35 44L57 9M28 35L48 7M45 45L64 20", PAL.cloud, 1.4) +
    `<path d="${ellipsePath(46, 26, 19, 19)}" fill="none" stroke="${PAL.slate}" stroke-width="3.4"/>`),
  // 🧠 brain
  "1f9e0": () => svg(
    shapeLit((dx, dy) => blob(36 + dx * 0.6, 37 + dy * 0.6, 28, 2.2, 1.3), PAL.pink, { glint: ellipsePath(22, 20, 5, 2.6) }) +
    inner("M36 11V63M20 24Q28 28 26 36Q20 40 22 48M52 24Q44 28 46 36Q52 40 50 48M14 36Q20 34 22 40M58 36Q52 34 50 40M28 54Q32 50 36 52M44 54Q40 50 36 52", PAL.pink, 2)),
  // 🫁 lungs
  "1fac1": () => svg(
    shape(capsule(36, 30, 36, 8, 3.6), PAL.cloud) +
    shapeLit((dx, dy) => `M${32 + dx * 0.5} ${26 + dy * 0.5}Q${10 + dx * 0.5} ${18 + dy * 0.5} ${9 + dx * 0.5} ${48 + dy * 0.5}Q${10 + dx * 0.5} ${66 + dy * 0.5} ${26 + dx * 0.5} ${62 + dy * 0.5}Q${33 + dx * 0.5} ${58 + dy * 0.5} ${33 + dx * 0.5} ${40 + dy * 0.5}Z`, PAL.coral) +
    shapeLit((dx, dy) => `M${40 + dx * 0.5} ${26 + dy * 0.5}Q${62 + dx * 0.5} ${18 + dy * 0.5} ${63 + dx * 0.5} ${48 + dy * 0.5}Q${62 + dx * 0.5} ${66 + dy * 0.5} ${46 + dx * 0.5} ${62 + dy * 0.5}Q${39 + dx * 0.5} ${58 + dy * 0.5} ${39 + dx * 0.5} ${40 + dy * 0.5}Z`, PAL.coral) +
    inner("M36 28L27 36L20 44M27 36L25 50M36 28L45 36L52 44M45 36L47 50", PAL.coral, 1.8)),

  // ---------------------------------------------------------------- people
  "1f9d1": () => svg(person()),
  // 👩‍🚀 woman astronaut
  "1f469-200d-1f680": () => svg(
    shapeLit((dx, dy) => `M${10 + dx} ${70 + dy}Q${10 + dx} ${47 + dy} ${36 + dx} ${47 + dy}Q${62 + dx} ${47 + dy} ${62 + dx} ${70 + dy}Z`, PAL.white) +
    shape(roundRect(29, 55, 14, 9, 3), PAL.coral, { outline: 1.6 }) +
    shapeLit((dx, dy) => blob(36 + dx * 0.8, 29 + dy * 0.8, 21, 0.3), PAL.white) +
    shape(roundRect(20, 17, 32, 26, 12), PAL.navy, {
      glint: "M25 21Q29 19 33 20L26 28Z",
      extra: shape(blob(36, 33, 13, 0.2), PAL.hair, { outline: 0 }) + shape(blob(36, 33, 9.5, 0.2), PAL.skin, { outline: 0 }) +
        oval(32.5, 32, 1.8, 2.6, F) + oval(39.5, 32, 1.8, 2.6, F),
    }) +
    shape(ellipsePath(13, 30, 3.5, 6), PAL.cloud, { outline: 1.6 }) + shape(ellipsePath(59, 30, 3.5, 6), PAL.cloud, { outline: 1.6 })),
  // 🧑‍🔬 scientist
  "1f9d1-200d-1f52c": () => svg(person({
    top: PAL.white,
    extraBody: fillPath("M31 50L36 60L41 50Z", PAL.sky) + inner("M36 60V70", PAL.white),
    hat: shape(roundRect(20, 17, 32, 7, 3.5), PAL.slate, { extra: dot(28, 20.5, 2.6, PAL.sky) + dot(44, 20.5, 2.6, PAL.sky) }),
  }) + shapeLit((dx, dy) => `M${50 + dx * 0.4} ${44 + dy * 0.4}V${52 + dy * 0.4}L${44 + dx * 0.4} ${64 + dy * 0.4}H${64 + dx * 0.4}L${58 + dx * 0.4} ${52 + dy * 0.4}V${44 + dy * 0.4}Z`, PAL.sky, { extra: fillPath("M46 58H62L64 64H44Z", PAL.green) })),
  // 🧑‍🚒 firefighter
  "1f9d1-200d-1f692": () => svg(person({
    top: PAL.navy, extraBody: fillPath("M14 62H58V66H14Z", PAL.yellow),
    hat: shapeLit((dx, dy) => `M${15 + dx * 0.4} ${26 + dy * 0.4}Q${16 + dx * 0.4} ${8 + dy * 0.4} ${36 + dx * 0.4} ${8 + dy * 0.4}Q${56 + dx * 0.4} ${8 + dy * 0.4} ${57 + dx * 0.4} ${26 + dy * 0.4}Z`, PAL.red) +
      shape(roundRect(31, 11, 10, 9, 2), PAL.yellow, { outline: 1.4 }),
  })),
  // 🧑‍⚖ judge
  "1f9d1-200d-2696": () => svg(person({
    top: PAL.black, hairShape: "short",
    extraBody: shape("M28 50L36 58L44 50Z", PAL.white, { outline: 1.6 }),
  }) + shape(capsule(49, 66, 59, 56, 2.2), PAL.brown) + shape(capsule(52, 50, 62, 60, 4.5), PAL.brown)),
  // 🧜 merperson
  "1f9dc": () => svg(
    shapeLit((dx, dy) => `M${26 + dx * 0.5} ${44 + dy * 0.5}Q${22 + dx * 0.5} ${58 + dy * 0.5} ${40 + dx * 0.5} ${60 + dy * 0.5}Q${50 + dx * 0.5} ${60 + dy * 0.5} ${54 + dx * 0.5} ${54 + dy * 0.5}L${62 + dx * 0.5} ${48 + dy * 0.5}L${60 + dx * 0.5} ${60 + dy * 0.5}L${66 + dx * 0.5} ${68 + dy * 0.5}L${54 + dx * 0.5} ${64 + dy * 0.5}Q${42 + dx * 0.5} ${70 + dy * 0.5} ${30 + dx * 0.5} ${64 + dy * 0.5}Q${18 + dx * 0.5} ${58 + dy * 0.5} ${22 + dx * 0.5} ${44 + dy * 0.5}Z`, "#2FB3A3") +
    inner("M28 54Q32 56 36 54M34 60Q38 62 42 60", "#2FB3A3") +
    shapeLit((dx, dy) => `M${14 + dx * 0.6} ${46 + dy * 0.6}Q${14 + dx * 0.6} ${36 + dy * 0.6} ${30 + dx * 0.6} ${36 + dy * 0.6}Q${44 + dx * 0.6} ${36 + dy * 0.6} ${44 + dx * 0.6} ${46 + dy * 0.6}Z`, PAL.skin) +
    shapeLit((dx, dy) => `M${12 + dx * 0.4} ${36 + dy * 0.4}Q${10 + dx * 0.4} ${6 + dy * 0.4} ${30 + dx * 0.4} ${6 + dy * 0.4}Q${50 + dx * 0.4} ${6 + dy * 0.4} ${48 + dx * 0.4} ${36 + dy * 0.4}Z`, PAL.coral) +
    shapeLit((dx, dy) => blob(30 + dx * 0.7, 22 + dy * 0.7, 12, 0.3), PAL.skin) +
    oval(26, 23, 1.8, 2.6, F) + oval(34, 23, 1.8, 2.6, F) +
    `<path d="M27 28Q30 30.5 33 28" fill="none" stroke="${F}" stroke-width="2" stroke-linecap="round"/>`),

  // ---------------------------------------------------------------- animals
  // 🐈 cat
  "1f408": () => svg(
    `<path d="M50 60Q66 58 62 44Q60 38 54 40" fill="none" stroke="${inkFor(PAL.tangerine)}" stroke-width="8" stroke-linecap="round"/>` +
    `<path d="M50 60Q66 58 62 44Q60 38 54 40" fill="none" stroke="${PAL.tangerine}" stroke-width="4.4" stroke-linecap="round"/>` +
    shapeLit((dx, dy) => ellipsePath(38 + dx * 0.6, 52 + dy * 0.6, 18, 14), PAL.tangerine) +
    shapeLit((dx, dy) => `M${12 + dx * 0.5} ${16 + dy * 0.5}L${16 + dx * 0.5} ${32 + dy * 0.5}L${26 + dx * 0.5} ${24 + dy * 0.5}Z`, PAL.tangerine) +
    shapeLit((dx, dy) => `M${40 + dx * 0.5} ${16 + dy * 0.5}L${36 + dx * 0.5} ${32 + dy * 0.5}L${26 + dx * 0.5} ${24 + dy * 0.5}Z`, PAL.tangerine) +
    shapeLit((dx, dy) => blob(26 + dx * 0.6, 34 + dy * 0.6, 14, 0.4), PAL.tangerine) +
    inner("M50 42L46 48M54 46L49 51", PAL.tangerine, 1.8) +
    oval(21, 33, 2, 3, F) + oval(31, 33, 2, 3, F) + dot(26, 38, 1.8, PAL.coral) +
    `<path d="M23 41Q26 43 29 41" fill="none" stroke="${F}" stroke-width="1.8" stroke-linecap="round"/>`),
  // 🐧 penguin
  "1f427": () => svg(
    shapeLit((dx, dy) => `M${36 + dx * 0.6} ${6 + dy * 0.6}Q${58 + dx * 0.6} ${8 + dy * 0.6} ${58 + dx * 0.6} ${40 + dy * 0.6}Q${58 + dx * 0.6} ${64 + dy * 0.6} ${36 + dx * 0.6} ${64 + dy * 0.6}Q${14 + dx * 0.6} ${64 + dy * 0.6} ${14 + dx * 0.6} ${40 + dy * 0.6}Q${14 + dx * 0.6} ${8 + dy * 0.6} ${36 + dx * 0.6} ${6 + dy * 0.6}Z`, PAL.slate) +
    shape("M36 24Q50 24 50 42Q50 60 36 60Q22 60 22 42Q22 24 36 24Z", PAL.white, { outline: 0 }) +
    shape("M27 20Q36 14 45 20Q45 30 36 30Q27 30 27 20Z", PAL.white, { outline: 0 }) +
    oval(30, 20, 2, 3, F) + oval(42, 20, 2, 3, F) +
    shape("M31 25L41 25L36 31Z", PAL.tangerine, { outline: 1.6 }) +
    shape(ellipsePath(28, 65, 7, 3.4), PAL.tangerine, { outline: 1.6 }) + shape(ellipsePath(44, 65, 7, 3.4), PAL.tangerine, { outline: 1.6 })),
  // 🐸 frog
  "1f438": () => svg(
    shapeLit((dx, dy) => blob(21 + dx * 0.6, 24 + dy * 0.6, 11, 0.3), PAL.green) +
    shapeLit((dx, dy) => blob(51 + dx * 0.6, 24 + dy * 0.6, 11, 0.3, 1), PAL.green) +
    shapeLit((dx, dy) => ellipsePath(36 + dx, 44 + dy, 30, 21), PAL.green, { glint: ellipsePath(20, 34, 5, 2.6) }) +
    shape(ellipsePath(21, 24, 6, 6.5), PAL.white, { outline: 1.6 }) + dot(22, 25, 3.2, F) +
    shape(ellipsePath(51, 24, 6, 6.5), PAL.white, { outline: 1.6 }) + dot(50, 25, 3.2, F) +
    inner("M18 47Q36 58 54 47", PAL.green, 2.2) + cheeks(49, 20)),
  // 🐌 snail
  "1f40c": () => svg(
    shapeLit((dx, dy) => `M${6 + dx * 0.5} ${62 + dy * 0.5}Q${8 + dx * 0.5} ${54 + dy * 0.5} ${20 + dx * 0.5} ${54 + dy * 0.5}H${56 + dx * 0.5}Q${58 + dx * 0.5} ${40 + dy * 0.5} ${60 + dx * 0.5} ${34 + dy * 0.5}Q${68 + dx * 0.5} ${36 + dy * 0.5} ${66 + dx * 0.5} ${50 + dy * 0.5}Q${64 + dx * 0.5} ${64 + dy * 0.5} ${50 + dx * 0.5} ${64 + dy * 0.5}Z`, "#C9B48A") +
    `<path d="M59 36L56 24M64 36L66 25" stroke="${inkFor("#C9B48A")}" stroke-width="2" stroke-linecap="round"/>` + dot(56, 23, 2.4, F) + dot(66, 24, 2.4, F) +
    shapeLit((dx, dy) => blob(32 + dx * 0.6, 37 + dy * 0.6, 19, 0.5), PAL.tangerine) +
    inner("M32 37m-3 0a3 3 0 1 1 6 0a7 7 0 1 1 -13 0a11 11 0 1 1 22 1", PAL.tangerine, 2)),
  // 🐟 fish
  "1f41f": () => svg(
    shapeLit((dx, dy) => `M${14 + dx * 0.4} ${20 + dy * 0.4}L${26 + dx * 0.4} ${36 + dy * 0.4}L${14 + dx * 0.4} ${52 + dy * 0.4}Q${8 + dx * 0.4} ${36 + dy * 0.4} ${14 + dx * 0.4} ${20 + dy * 0.4}Z`, PAL.blue) +
    shapeLit((dx, dy) => ellipsePath(42 + dx * 0.7, 36 + dy * 0.7, 24, 16), PAL.blue, { glint: ellipsePath(36, 26, 7, 2.4) }) +
    shape("M36 22Q44 12 52 22Z", PAL.sky, { outline: 1.6 }) +
    inner("M32 26Q28 36 32 46", PAL.blue, 1.8) + inner("M40 40Q44 46 48 42", PAL.blue, 1.8) +
    shape(ellipsePath(54, 32, 4.2, 4.2), PAL.white, { outline: 1.4 }) + dot(55, 32, 2.2, F)),
};

// The review order: the 35-glyph sample sheet.
export const SAMPLE_SHEET = [
  "1f600", "1f979", "1f60e", "1f62d", "1f643", "1f974", "1f971", "1faeb",
  "1f44b", "1f44d", "1f44e", "1faf9", "1fafa", "270c", "1faf6", "261d",
  "1facc", "1fadd", "1f6d9", "1fa8b", "1fa8c", "1fa8d", "1f9e0", "1fac1",
  "1f9d1", "1f469-200d-1f680", "1f9d1-200d-1f52c", "1f9d1-200d-1f692", "1f9d1-200d-2696", "1f9dc",
  "1f408", "1f427", "1f438", "1f40c", "1f41f",
];
