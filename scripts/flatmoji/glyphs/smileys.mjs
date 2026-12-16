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

// Smileys & Emotion (all 172). Keys are the emoji's code points in hex,
// joined by spaces, exactly as Unicode's emoji-test.txt lists them.

import { C, svg, circle, ellipse, rect, path, line, heart, star, drop, group } from "../kit.mjs";
import { face, faceColored, faceBase, both, eyes, brows, mouths, props } from "../faces.mjs";

const turn = (deg, ...parts) => svg(group(`rotate(${deg} 64 64)`, faceBase(), ...parts));
// A pale blue wash over the top of the face (fear).
const blueCap = () => path("M11.2 40A58 58 0 0 1 116.8 40Z", C.skyLight);
const motion = (vertical) => vertical
  ? [line("M40 2Q64 -4 88 2M40 126Q64 132 88 126", C.gray, 4)]
  : [line("M2 40Q-4 64 2 88M126 40Q132 64 126 88", C.gray, 4)];
const smallHearts = () => [heart(16, 30, 22, C.red), heart(110, 44, 20, C.red), heart(104, 100, 18, C.red)];

// Cats: an orange face with ears and whiskers.
const cat = (...parts) => svg(
  props.ears(), circle(64, 68, 54, C.orange), path("M10.5 74A54 54 0 0 0 117.5 74A54 54 0 0 1 10.5 74Z", C.brownLight),
  ellipse(64, 80, 30, 20, C.white),
  both(line("M8 70L30 74M8 84L30 82", C.ink, 3)),
  ...parts,
);
const catNose = () => path("M58 70H70L64 76Z", C.pink);

// Monkeys: brown head, tan face, round ears.
const monkey = (...parts) => svg(
  both(circle(14, 62, 14, C.brown), circle(14, 62, 8, C.blush)),
  circle(64, 64, 52, C.brown),
  path("M30 46Q30 30 48 32Q64 38 80 32Q98 30 98 46Q108 76 96 96Q82 114 64 114Q46 114 32 96Q20 76 30 46Z", "#fcd9a8"),
  ellipse(64, 76, 8, 4, C.brown),
  ...parts,
);
const monkeyHand = (x, y, rot = 0) => group(`translate(${x} ${y}) rotate(${rot})`,
  path("M-20 -12Q-20 -24 -8 -24H10Q22 -24 22 -10V12Q22 24 8 24H-8Q-20 24 -20 10Z", "#fcd9a8"),
  line("M-8 -24V-4M2 -24V-4M12 -24V-4", C.brownLight, 3));

const skull = (s = 1, dy = 0) => group(`translate(${64 - 64 * s} ${dy}) scale(${s})`,
  path("M64 8C34 8 14 28 14 56C14 74 24 86 36 92V112Q36 120 44 120H84Q92 120 92 112V92C104 86 114 74 114 56C114 28 94 8 64 8Z", C.grayLight),
  both(ellipse(44, 60, 13, 15, C.ink)),
  path("M64 76L57 90H71Z", C.ink),
  line("M50 104V120M64 104V120M78 104V120", C.gray, 4));

// A bubble outline with a tail at the lower left or right.
const bubble = (fill, edge, tailRight = false) => {
  const tail = tailRight ? "M84 96L104 120L98 94Z" : "M44 96L24 120L30 94Z";
  return [path(tail, edge), ellipse(64, 58, 56, 44, edge), ellipse(64, 58, 50, 38, fill), path(tailRight ? "M86 92L100 112L96 92Z" : "M42 92L28 112L32 92Z", fill)];
};

const heartGlyph = (fill, edge) => svg(edge ? heart(64, 68, 120, edge) : null, heart(64, 68, edge ? 108 : 116, fill));

export default {
  // face-smiling
  "1F600": () => face(eyes.dot(), mouths.grin()),
  "1F603": () => face(eyes.tall(), mouths.grin()),
  "1F604": () => face(eyes.happy(), mouths.grin()),
  "1F601": () => face(eyes.happy(), mouths.beam()),
  "1F606": () => face(eyes.squint(), mouths.grin()),
  "1F605": () => face(eyes.happy(), mouths.grin(), props.sweat()),
  "1F923": () => turn(-28, eyes.squint(), mouths.grin(), props.tearsOfJoy()),
  "1F602": () => face(eyes.happy(), mouths.grin(), props.tearsOfJoy()),
  "1F642": () => face(eyes.dot(), mouths.smallSmile()),
  "1F643": () => turn(180, eyes.dot(), mouths.smallSmile()),
  "1FAE0": () => svg(
    path("M10 82C6 40 30 10 64 10C98 10 122 40 118 82Q116 96 108 96Q102 104 92 102Q90 120 74 118Q62 124 52 112Q36 118 34 104Q20 108 18 96Q10 96 10 82Z", C.face),
    path("M6 108Q64 98 122 108Q124 122 64 124Q4 122 6 108Z", C.faceShade),
    ellipse(44, 54, 6, 9, C.ink), ellipse(84, 60, 6, 9, C.ink), line("M44 84Q64 96 84 82", C.ink)),
  "1FAEB": () => face(eyes.dot(), mouths.flat(), line("M64 6L56 28L70 40L58 58", C.ink, 4), line("M70 40L84 48", C.ink, 3)),
  // face-affection
  "1F609": () => face(eyes.wink(), mouths.smile()),
  "1F60A": () => face(eyes.happy(), mouths.smallSmile(), props.blush()),
  "1F607": () => face(eyes.happy(), mouths.smile(), props.halo()),
  "1F970": () => face(eyes.happy(), mouths.smallSmile(), props.blush(), smallHearts()),
  "1F60D": () => face(eyes.heart(), mouths.grin()),
  "1F929": () => face(eyes.star(), mouths.grin()),
  "1F618": () => face(eyes.wink(), mouths.kiss(), heart(96, 96, 26, C.red)),
  "1F617": () => face(eyes.dot(), mouths.kiss()),
  "263A FE0F": () => face(eyes.closed(), mouths.smile(), props.blush()),
  "1F61A": () => face(eyes.closed(), mouths.kiss(), props.blush()),
  "1F619": () => face(eyes.happy(), mouths.kiss()),
  "1F972": () => face(eyes.happy(), mouths.smallSmile(), props.singleTear()),
  // face-tongue
  "1F60B": () => face(eyes.happy(), mouths.tongueSide()),
  "1F61B": () => face(eyes.dot(), mouths.tongueOut()),
  "1F61C": () => face(eyes.wink(), mouths.tongueOpen()),
  "1F92A": () => face(circle(42, 50, 15, C.white), circle(44, 52, 6, C.ink), ellipse(86, 56, 5, 7, C.ink), mouths.tongueSide()),
  "1F61D": () => face(eyes.squint(), mouths.tongueOpen()),
  "1F911": () => face(eyes.dollar(), line("M40 80Q64 98 88 80", C.ink), path("M52 88H80V102A14 14 0 0 1 52 102Z", C.green), line("M70 92H62A3 3 0 0 0 62 98H68A3 3 0 0 1 68 104H60M66 89V106", C.white, 2.5)),
  // face-hand
  "1F917": () => face(eyes.happy(), mouths.smile(), props.hand(18, 100, -20), props.hand(110, 100, 20)),
  "1F92D": () => face(eyes.happy(), brows.raised(), props.hand(66, 96, -8)),
  "1FAE2": () => face(eyes.wide(), brows.raised(), props.hand(66, 98, -8)),
  "1FAE3": () => face(ellipse(84, 60, 6, 9, C.ink), mouths.small(), props.hand(40, 56, 8, 1.4), props.hand(90, 96, -10, 1.2)),
  "1F92B": () => face(eyes.dot(), mouths.small(), rect(56, 66, 14, 44, C.face, 7), line("M63 66V110", C.brownLight, 2), props.hand(64, 112, 0, 1)),
  "1F914": () => face(eyes.dot(), brows.one(), brows.flat().slice(0, 1), mouths.smirk(), props.hand(40, 104, 30)),
  "1FAE1": () => face(eyes.dot(), mouths.smallSmile(), props.hand(28, 36, -40, 1.1)),
  // face-neutral-skeptical
  "1F910": () => face(eyes.dot(), mouths.zipper()),
  "1F928": () => face(eyes.dot(), brows.one(), line("M34 38H54", C.ink, 6), mouths.flat()),
  "1F610": () => face(eyes.dot(), mouths.flat()),
  "1F611": () => face(eyes.flat(), mouths.flat()),
  "1F636": () => face(eyes.dot()),
  "1FAE5": () => svg(
    Array.from({ length: 24 }, (_, i) => circle(64 + 56 * Math.cos((i * Math.PI) / 12), 64 + 56 * Math.sin((i * Math.PI) / 12), 4, C.gray)),
    circle(44, 50, 4, C.gray), circle(44, 58, 4, C.gray), circle(84, 50, 4, C.gray), circle(84, 58, 4, C.gray),
    circle(48, 86, 4, C.gray), circle(64, 88, 4, C.gray), circle(80, 86, 4, C.gray)),
  "1F636 200D 1F32B FE0F": () => face(eyes.dot(), props.cloud()),
  "1F60F": () => face(both(line("M34 48H54", C.ink, 5), ellipse(48, 54, 5, 5, C.ink)), mouths.smirk()),
  "1F612": () => face(both(path("M30 46H58V50Q58 60 44 60Q30 60 30 50Z", C.white), line("M30 46H58", C.ink, 5), circle(52, 52, 5, C.ink)), mouths.smallFrown()),
  "1F644": () => face(eyes.up(), mouths.flat()),
  "1F62C": () => face(eyes.dot(), mouths.grimace()),
  "1F62E 200D 1F4A8": () => face(eyes.closed(), mouths.o(), path("M76 92Q100 84 112 94Q120 104 108 110Q96 114 86 104Z", C.grayLight)),
  "1F925": () => face(eyes.dot(), mouths.flat(), rect(64, 64, 62, 10, C.faceShade, 5)),
  "1FAE8": () => face(eyes.round(), mouths.o(), motion(false)),
  "1F642 200D 2194 FE0F": () => face(eyes.dot(), mouths.smallSmile(), motion(false)),
  "1F642 200D 2195 FE0F": () => face(eyes.dot(), mouths.smallSmile(), motion(true)),
  // face-sleepy
  "1F60C": () => face(eyes.closed(), mouths.smallSmile(), props.blush()),
  "1F614": () => face(brows.sad(), eyes.closed(), mouths.smallFrown()),
  "1F62A": () => face(eyes.sleepy(), mouths.small(), circle(86, 80, 10, C.skyLight)),
  "1F924": () => face(eyes.happy(), mouths.drool()),
  "1F634": () => face(eyes.closed(), mouths.o(), props.zzz()),
  "1FAE9": () => face(eyes.bags(), mouths.flat()),
  // face-unwell
  "1F637": () => face(eyes.dot(), props.mask()),
  "1F912": () => face(brows.sad(), eyes.dot(), mouths.flat(), props.thermometer()),
  "1F915": () => face(eyes.dot(), mouths.smallFrown(), props.bandage()),
  "1F922": () => faceColored("#86efac", "#4ade80", eyes.closed(), mouths.wavy(), props.blush()),
  "1F92E": () => face(eyes.squeeze(), path("M48 84H80L92 124H36Z", C.green), ellipse(64, 86, 16, 8, C.greenDark)),
  "1F927": () => face(eyes.squeeze(), brows.sad(), props.tissue()),
  "1F975": () => faceColored(C.red, C.redDark, both(ellipse(44, 52, 6, 9, C.ink)), mouths.tongueOpen(), props.sweat()),
  "1F976": () => faceColored("#7dd3fc", C.sky, eyes.dot(), mouths.grimace(), line("M24 20L30 30L36 18L42 28", C.white, 4)),
  "1F974": () => face(eyes.woozy(), mouths.wavy(), props.blush()),
  "1F635": () => face(eyes.cross(), mouths.o()),
  "1F635 200D 1F4AB": () => face(eyes.spiral(), mouths.o()),
  "1F92F": () => svg(
    path("M6 64A58 58 0 0 0 122 64Z", C.face), path("M6.08 61A58 58 0 1 0 121.92 61A58 58 0 0 1 6.08 61Z", C.faceShade),
    path("M8 62Q0 30 24 26Q22 6 46 10Q58 -4 74 8Q96 0 100 22Q126 24 120 62Z", C.orange),
    path("M24 56Q22 34 40 34Q44 20 60 26Q76 16 86 32Q106 32 104 56Z", C.yellow),
    eyes.wide(), mouths.o()),
  // face-hat, face-glasses
  "1F920": () => face(eyes.dot(), mouths.smile(), props.cowboyHat()),
  "1F973": () => face(eyes.happy(), props.blower(), props.partyHat(), props.confetti()),
  "1F978": () => face(props.disguise()),
  "1F60E": () => face(props.sunglasses(), mouths.smile()),
  "1F913": () => face(props.nerdGlasses(), props.nerdTeeth()),
  "1F9D0": () => face(ellipse(44, 52, 6, 9, C.ink), line("M34 36H54", C.ink, 6), line("M74 30L94 36", C.ink, 6), props.monocle(), mouths.flat()),
  // face-concerned
  "1F615": () => face(eyes.dot(), line("M48 90Q64 84 80 92", C.ink)),
  "1FAE4": () => face(eyes.dot(), mouths.diagonal()),
  "1F61F": () => face(brows.worried(), eyes.dot(), mouths.smallFrown()),
  "1F641": () => face(eyes.dot(), mouths.smallFrown()),
  "2639 FE0F": () => face(eyes.dot(), mouths.frown()),
  "1F62E": () => face(eyes.dot(), mouths.o()),
  "1F62F": () => face(brows.raised(), eyes.dot(), mouths.small()),
  "1F632": () => face(eyes.wide(), mouths.bigO()),
  "1F633": () => face(eyes.wide(), mouths.small(), props.blush()),
  "1FAEA": () => svg(group("translate(64 64) skewX(-14) scale(1 0.92) translate(-64 -64)", faceBase(), ellipse(42, 48, 6, 9, C.ink), ellipse(86, 56, 7, 5, C.ink), mouths.wavy())),
  "1F97A": () => face(eyes.pleading(), brows.sad(), mouths.smallFrown()),
  "1F979": () => face(eyes.holdingTears(), brows.sad(), line("M50 92Q57 86 64 92T78 92", C.ink, 5)),
  "1F626": () => face(eyes.dot(), mouths.sadOpen()),
  "1F627": () => face(brows.worried(), eyes.dot(), mouths.anguish()),
  "1F628": () => face(blueCap(), brows.worried(), eyes.dot(), mouths.anguish()),
  "1F630": () => face(blueCap(), brows.worried(), eyes.dot(), mouths.sadOpen(), props.sweat()),
  "1F625": () => face(brows.worried(), eyes.closed(), mouths.smallFrown(), props.sweat()),
  "1F622": () => face(eyes.dot(), mouths.smallFrown(), props.singleTear()),
  "1F62D": () => face(eyes.closed(), mouths.cry(), props.tearStream()),
  "1F631": () => face(blueCap(), eyes.wide(), mouths.scream(), props.hand(14, 92, 10), props.hand(114, 92, -10)),
  "1F616": () => face(eyes.squeeze(), mouths.wavy()),
  "1F623": () => face(eyes.squeeze(), mouths.frown()),
  "1F61E": () => face(brows.sad(), eyes.closed(), mouths.smallFrown()),
  "1F613": () => face(eyes.closed(), mouths.frown(), props.bigSweat()),
  "1F629": () => face(brows.sad(), eyes.squeeze(), mouths.sadOpen()),
  "1F62B": () => face(eyes.squeeze(), mouths.cry()),
  "1F971": () => face(eyes.closed(), mouths.yawn(), props.hand(88, 100, -20)),
  // face-negative
  "1F624": () => face(brows.angry(), eyes.squeeze(), mouths.frown(), props.steamNose()),
  "1F621": () => faceColored(C.red, C.redDark, brows.angry(), eyes.dot(), mouths.frown()),
  "1F620": () => face(brows.angry(), eyes.dot(), mouths.frown()),
  "1F92C": () => faceColored(C.red, C.redDark, brows.angry(), eyes.dot(), rect(30, 78, 68, 26, C.ink, 6),
    line("M38 84V98M44 84V98M35 88H47M35 94H47", C.white, 2.5), star(64, 91, 7, 3, C.yellow), line("M78 84L88 98M88 84L78 98", C.white, 3)),
  "1F608": () => faceColored(C.purple, C.violet, props.horns(), brows.angry(), eyes.dot(), mouths.smile()),
  "1F47F": () => faceColored(C.purple, C.violet, props.horns(), brows.angry(), eyes.dot(), mouths.frown()),
  "1F480": () => svg(skull()),
  "2620 FE0F": () => svg(line("M18 82L110 118M110 82L18 118", C.grayLight, 12), both(circle(14, 78, 7, C.grayLight), circle(20, 86, 7, C.grayLight)),
    both(circle(14, 122, 7, C.grayLight)), skull(0.78, 0)),
  // face-costume
  "1F4A9": () => svg(
    path("M14 112Q4 112 6 100Q8 88 22 86H106Q120 88 122 100Q124 112 114 112Z", C.brown),
    path("M24 88Q16 74 30 66H98Q112 74 104 88Z", C.brown),
    path("M36 68Q30 54 46 48Q60 46 66 36Q70 24 62 14Q88 18 88 40Q96 50 92 68Z", C.brown),
    both(circle(48, 82, 9, C.white), circle(50, 82, 4, C.ink)), line("M48 98Q64 108 80 98", C.ink, 5)),
  "1F921": () => faceColored(C.white, C.grayLight,
    both(circle(16, 40, 16, C.red), circle(26, 24, 14, C.red)), both(path("M40 36L48 46L40 56L32 46Z", C.blue)),
    eyes.dot(), circle(64, 70, 10, C.red), path("M36 84Q64 118 92 84Q64 98 36 84Z", C.red)),
  "1F479": () => faceColored(C.red, C.redDark, both(path("M20 26L10 0L38 16Z", C.white)), brows.angry(), eyes.dot(),
    path("M34 84H94V100Q64 110 34 100Z", C.mouth), both(path("M40 84L46 98L52 84Z", C.white))),
  "1F47A": () => faceColored(C.red, C.redDark, both(line("M28 40Q40 30 54 40", C.white, 6)), both(ellipse(44, 52, 6, 7, C.ink)),
    ellipse(64, 74, 12, 18, C.redDark), path("M30 96Q64 86 98 96Q82 110 64 102Q46 110 30 96Z", C.ink)),
  "1F47B": () => svg(
    path("M18 60Q18 8 64 8Q110 8 110 60V118L96 106L82 120L68 106L54 120L40 106L26 120L18 112Z", C.white),
    line("M18 60Q18 8 64 8Q110 8 110 60V118L96 106L82 120L68 106L54 120L40 106L26 120L18 112Z", C.gray, 3),
    ellipse(48, 50, 7, 11, C.ink), ellipse(82, 48, 7, 11, C.ink), ellipse(66, 80, 10, 12, C.ink), ellipse(66, 86, 6, 6, C.tongue)),
  "1F47D": () => svg(path("M64 6C30 6 12 30 12 56C12 88 44 122 64 122C84 122 116 88 116 56C116 30 98 6 64 6Z", "#cbd5e1"),
    path("M22 58Q40 50 56 70Q50 84 36 80Q22 74 22 58Z", C.ink), path("M106 58Q88 50 72 70Q78 84 92 80Q106 74 106 58Z", C.ink),
    line("M56 102H72", C.ink, 4)),
  "1F47E": () => svg(path("M24 30H36V42H48V30H60V42H68V30H80V42H92V30H104V54H116V90H104V78H96V102H80V90H48V102H32V78H24V90H12V54H24Z", C.purple),
    rect(40, 54, 12, 12, C.white), rect(76, 54, 12, 12, C.white), rect(44, 58, 6, 8, C.ink), rect(80, 58, 6, 8, C.ink)),
  "1F916": () => svg(rect(60, 4, 8, 16, C.gray, 2), circle(64, 6, 7, C.red), rect(4, 52, 12, 32, C.gray, 4), rect(112, 52, 12, 32, C.gray, 4),
    rect(14, 20, 100, 96, "#cbd5e1", 20), rect(24, 32, 80, 48, C.ink, 12), circle(46, 56, 10, C.sky), circle(82, 56, 10, C.sky),
    rect(36, 90, 56, 16, C.white, 4), line("M50 90V106M64 90V106M78 90V106", C.gray, 3)),
  // cat-face
  "1F63A": () => cat(eyes.dot(), catNose(), path("M40 84H88Q86 108 64 108Q42 108 40 84Z", C.mouth)),
  "1F638": () => cat(eyes.happy(), catNose(), path("M40 82H88Q86 104 64 104Q42 104 40 82Z", C.white), line("M41 92H87", C.ink, 3)),
  "1F639": () => cat(eyes.happy(), catNose(), path("M40 84H88Q86 108 64 108Q42 108 40 84Z", C.mouth), props.tearsOfJoy()),
  "1F63B": () => cat(eyes.heart(), catNose(), path("M40 84H88Q86 108 64 108Q42 108 40 84Z", C.mouth)),
  "1F63C": () => cat(both(line("M34 50H54", C.ink, 5)), catNose(), line("M50 94Q72 96 86 84", C.ink, 5)),
  "1F63D": () => cat(eyes.closed(), catNose(), line("M60 84Q72 88 62 94Q72 100 60 104", C.ink, 5), props.blush()),
  "1F640": () => cat(eyes.wide(), catNose(), ellipse(64, 96, 10, 13, C.mouth), props.hand(16, 90, 10, 0.9), props.hand(112, 90, -10, 0.9)),
  "1F63F": () => cat(eyes.dot(), catNose(), line("M50 98Q64 88 78 98", C.ink, 5), drop(40, 74, 6, C.sky)),
  "1F63E": () => cat(brows.angry(), eyes.dot(), catNose(), line("M48 100Q64 90 80 100", C.ink, 5)),
  // monkey-face
  "1F648": () => monkey(ellipse(64, 96, 12, 6, C.brown), monkeyHand(42, 56, -10), monkeyHand(86, 56, 10)),
  "1F649": () => monkey(both(ellipse(46, 60, 6, 8, C.ink)), line("M50 96Q64 104 78 96", C.brown, 5), monkeyHand(14, 64, -15), monkeyHand(114, 64, 15)),
  "1F64A": () => monkey(both(ellipse(46, 56, 6, 8, C.ink)), monkeyHand(52, 98, -10), monkeyHand(78, 98, 10)),
  // heart
  "1F48C": () => svg(rect(8, 28, 112, 76, C.white, 8), line("M14 34L64 70L114 34", C.gray, 4), line("M16 28H112A8 8 0 0 1 120 36V96A8 8 0 0 1 112 104H16A8 8 0 0 1 8 96V36A8 8 0 0 1 16 28Z", C.gray, 3), heart(64, 74, 34, C.red)),
  "1F498": () => svg(line("M14 114L114 14", C.brownLight, 6), path("M100 8H120V28Z", C.gray), heart(64, 68, 96, C.pink), path("M4 104L14 124L24 114Z", C.yellow)),
  "1F49D": () => svg(heart(64, 68, 112, C.red), rect(4, 58, 120, 14, C.yellow), path("M64 64L36 44V84Z", C.orange), path("M64 64L92 44V84Z", C.orange), circle(64, 64, 8, C.yellow)),
  "1F496": () => svg(heart(64, 68, 112, C.pink), star(44, 50, 14, 4, C.white, 4), star(84, 78, 9, 3, C.white, 4), star(66, 40, 6, 2, C.white, 4)),
  "1F497": () => svg(heart(64, 68, 120, C.pink), heart(64, 68, 84, "#f9a8d4"), heart(64, 68, 50, C.pink)),
  "1F493": () => svg(heart(64, 66, 96, C.pink), line("M6 40L18 46M4 64H18M6 88L18 82M122 40L110 46M124 64H110M122 88L110 82", C.pink, 4)),
  "1F49E": () => svg(line("M20 90Q64 128 108 90", C.pink, 4), line("M108 38Q64 0 20 38", C.pink, 4), heart(40, 46, 56, C.pink), heart(88, 84, 56, C.pink)),
  "1F495": () => svg(heart(44, 76, 72, C.pink), heart(88, 40, 54, C.pink)),
  "1F49F": () => svg(rect(8, 8, 112, 112, C.purple, 20), heart(64, 66, 76, C.white)),
  "2763 FE0F": () => svg(heart(64, 46, 96, C.red), circle(64, 108, 12, C.red)),
  "1F494": () => svg(path("M64 30L56 48L68 62L56 78L64 106L58 108C46 98 8 74 8 46C8 26 24 16 36 16C48 16 58 24 62 32Z", C.red),
    path("M68 32C72 24 80 16 92 16C104 16 120 26 120 46C120 74 82 98 70 108L74 106L66 78L78 62L66 48Z", C.red)),
  "2764 FE0F 200D 1F525": () => svg(path("M20 66Q8 40 26 14Q30 36 44 30Q40 10 62 0Q60 24 78 22Q84 6 100 14Q92 32 106 40Q124 52 108 72Z", C.orange),
    path("M34 60Q32 44 44 38Q50 50 60 40Q66 50 78 44Q86 52 94 62Z", C.yellow), heart(64, 76, 100, C.red)),
  "2764 FE0F 200D 1FA79": () => svg(heart(64, 68, 116, C.red), rect(22, 50, 84, 22, "#fde68a", 8, -30), rect(54, 54, 20, 14, "#f5d08a", 3, -30), rect(22, 50, 84, 22, "#fde68a", 8, 30), rect(54, 54, 20, 14, "#f5d08a", 3, 30)),
  "2764 FE0F": () => heartGlyph(C.red),
  "1FA77": () => heartGlyph(C.pink),
  "1F9E1": () => heartGlyph(C.orange),
  "1F49B": () => heartGlyph(C.yellow),
  "1F49A": () => heartGlyph(C.green),
  "1F499": () => heartGlyph(C.blue),
  "1FA75": () => heartGlyph(C.sky),
  "1F49C": () => heartGlyph(C.purple),
  "1F90E": () => heartGlyph(C.brown),
  "1F5A4": () => heartGlyph(C.black),
  "1FA76": () => heartGlyph(C.gray),
  "1F90D": () => heartGlyph(C.white, C.gray),
  // emotion
  "1F48B": () => svg(path("M8 62Q30 34 52 44Q64 40 76 44Q98 34 120 62Q98 70 64 66Q30 70 8 62Z", C.red), path("M8 62Q30 66 64 70Q98 66 120 62Q104 100 64 100Q24 100 8 62Z", C.redDark)),
  "1F4AF": () => svg(line("M14 26L24 22V74", C.red, 9), ellipse(56, 48, 15, 26, C.red), ellipse(56, 48, 6, 17, C.white), ellipse(98, 48, 15, 26, C.red), ellipse(98, 48, 6, 17, C.white),
    line("M10 92Q64 84 118 88M18 110Q64 102 110 106", C.red, 7)),
  "1F4A2": () => svg(both(path("M14 50Q40 50 46 20L54 26Q50 56 18 60Z", C.red), path("M14 78Q40 78 46 108L54 102Q50 72 18 68Z", C.red))),
  "1FAEF": () => svg(circle(42, 60, 28, C.grayLight), circle(80, 52, 32, C.grayLight), circle(64, 86, 30, C.grayLight), circle(96, 84, 22, C.grayLight),
    star(50, 60, 12, 5, C.yellow), star(84, 82, 10, 4, C.yellow), line("M20 100L6 116M110 36L124 24M100 104L116 118", C.ink, 5)),
  "1F4A5": () => svg(star(64, 64, 62, 30, C.orange, 10), star(64, 64, 38, 18, C.yellow, 10), circle(64, 64, 12, C.white)),
  "1F4AB": () => svg(line("M100 98Q60 124 28 98Q4 74 24 48Q44 26 68 40", C.yellow, 6), star(92, 40, 32, 14, C.yellow)),
  "1F4A6": () => svg(drop(36, 52, 16, C.sky), drop(78, 88, 18, C.sky), drop(100, 38, 12, C.sky)),
  "1F4A8": () => svg(line("M8 40H60M16 64H52M8 88H48", C.grayLight, 7), circle(84, 64, 30, C.grayLight), circle(64, 76, 18, C.grayLight), circle(106, 78, 18, C.grayLight)),
  "1F573 FE0F": () => svg(ellipse(64, 76, 58, 24, C.ink), ellipse(64, 80, 48, 16, C.black)),
  "1F4AC": () => svg(bubble(C.white, C.gray)),
  "1F441 FE0F 200D 1F5E8 FE0F": () => svg(bubble(C.white, C.ink), path("M22 58Q64 20 106 58Q64 96 22 58Z", C.ink), circle(64, 58, 18, C.sky), circle(64, 58, 9, C.ink), circle(70, 52, 4, C.white)),
  "1F5E8 FE0F": () => svg(bubble(C.white, C.ink)),
  "1F5EF FE0F": () => svg(star(64, 58, 60, 44, C.ink, 14, 0), star(64, 58, 54, 40, C.white, 14, 0), path("M88 92L108 122L76 98Z", C.ink),
    both(path("M38 44Q50 44 52 34L56 36Q54 50 40 50Z", C.red), path("M38 72Q50 72 52 82L56 80Q54 66 40 66Z", C.red))),
  "1F4AD": () => svg(circle(40, 50, 26, C.gray), circle(70, 40, 32, C.gray), circle(96, 56, 26, C.gray), circle(66, 70, 30, C.gray),
    circle(40, 50, 22, C.white), circle(70, 40, 28, C.white), circle(96, 56, 22, C.white), circle(66, 70, 26, C.white),
    circle(24, 100, 10, C.white), circle(12, 118, 6, C.white)),
  "1F4A4": () => svg(line("M16 74H48L16 110H48", C.blue, 9), line("M58 42H84L58 72H84", C.blue, 8), line("M92 14H112L92 38H112", C.blue, 7)),
};
