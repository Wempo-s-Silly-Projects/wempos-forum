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

// Emoji our Twemoji doesn't have yet (Unicode 18.0 so far), drawn by us in
// Twemoji's style: its 36x36 grid, its palette, flat shapes, no outlines.
// Where Unicode adds a variant of an emoji Twemoji already draws, we adapt
// Twemoji's own art (turned, mirrored or recoloured), so these drawings are
// CC-BY 4.0 like the rest of the set and credited with it.
//
// Keys are emoji-test.txt sequences. `from` names Twemoji files (as in the
// fork's assets/svg/, without .svg) the build fetches and hands to draw().

// One extra: the Twemoji files it starts from (if any) and how to draw it.
export interface TwemojiExtra {
  readonly from?: readonly string[];
  readonly draw: (...sources: string[]) => string;
}
type Num = number | string;

const svg = (...parts: string[]): string => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 36 36">${parts.join("")}</svg>`;
// The drawing inside a Twemoji SVG, without its <svg> wrapper.
const inner = (src: string): string => src.replace(/^[\s\S]*?<svg\b[^>]*>/, "").replace(/<\/svg>\s*$/, "");
const recolor = (src: string, map: Readonly<Record<string, string>>): string => src.replace(/#[0-9A-Fa-f]{6}\b/g, (hex) => map[hex.toUpperCase()] ?? hex);
const path = (d: string, fill: string): string => `<path fill="${fill}" d="${d}"/>`;
const circle = (cx: Num, cy: Num, r: Num, fill: string): string => `<circle fill="${fill}" cx="${cx}" cy="${cy}" r="${r}"/>`;
const line = (d: string, stroke: string, width: Num): string =>
  `<path fill="none" stroke="${stroke}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round" d="${d}"/>`;

const TONES = ["", "1F3FB", "1F3FC", "1F3FD", "1F3FE", "1F3FF"];
const toneFile = (base: string, tone: string): string => (tone ? `${base}-${tone.toLowerCase()}` : base);
const toned = (base: string, from: string, draw: (src: string) => string): Record<string, TwemojiExtra> => Object.fromEntries(TONES.map((tone) =>
  [tone ? `${base} ${tone}` : base, { from: [toneFile(from, tone)], draw }]));

// 👍 turned on its side: thumb to the left; the right one is its mirror image.
const leftThumb = (thumbsUp: string): string => svg(`<g transform="rotate(-90 18 18)">${inner(thumbsUp)}</g>`);
const rightThumb = (thumbsUp: string): string => svg(`<g transform="matrix(-1 0 0 1 36 0)"><g transform="rotate(-90 18 18)">${inner(thumbsUp)}</g></g>`);

const FACE = "#FFCC4D", FEATURE = "#664500";

export const TWEMOJI_EXTRAS: Readonly<Record<string, TwemojiExtra>> = Object.freeze({
  // 🫫 cracking face: Twemoji's face, wide eyes, a flat mouth and a crack down from the top
  "1FAEB": {
    draw: () => svg(
      circle(18, 18, 18, FACE),
      `<ellipse fill="${FEATURE}" cx="11.5" cy="15" rx="2.5" ry="3.5"/><ellipse fill="${FEATURE}" cx="24.5" cy="15" rx="2.5" ry="3.5"/>`,
      line("M12 26.5h12", FEATURE, 2),
      line("M20 .3l-3 4.7 4 3.5-3.5 3.6 2.5 3", FEATURE, 1.5),
      line("M17 5l-3.5 1.6M21 8.5l3.2.7", FEATURE, 1.2),
    ),
  },
  // 🫹 leftwards / 🫺 rightwards thumb sign, every skin tone
  ...toned("1FAF9", "1f44d", leftThumb),
  ...toned("1FAFA", "1f44d", rightThumb),
  // 🫌 monarch butterfly: Twemoji's 🦋 with orange wings; its black outlines and
  // body stay, and the light wing panel is just a shade lighter so the wings read
  // as one shape at small sizes
  "1FACC": {
    from: ["1f98b"],
    draw: (butterfly) => svg(inner(recolor(butterfly, { "#1C6399": "#F4900C", "#55ACEE": "#FFAC33" }))),
  },
  // 🫝 pickle: Twemoji's 🥒 in two close pickle greens, so the bumps stay subtle
  "1FADD": {
    from: ["1f952"],
    draw: (cucumber) => svg(inner(recolor(cucumber, { "#5C913B": "#6B7F24", "#77B255": "#7F9530" }))),
  },
  // 🛙 lighthouse: red and white tower on a rock, lit lamp under a red roof,
  // beams out both sides. Few parts, so it still reads at 16px.
  "1F6D9": {
    draw: () => svg(
      path("M15 9L0 4v10z", "#FFE8B6"), path("M21 9L36 4v10z", "#FFE8B6"),
      path("M0 36l4-5h28l4 5z", "#66757F"),
      path("M12 31l.667-6h10.666l.667 6z", "#DD2E44"),
      path("M12.667 25l.666-6h9.334l.666 6z", "#F5F8FA"),
      path("M13.333 19l.667-6h8l.667 6z", "#DD2E44"),
      `<rect fill="#FFCC4D" x="14.5" y="7" width="7" height="6"/>`,
      path("M13 7.5L18 2l5 5.5z", "#DD2E44"),
    ),
  },
  // 🪋 meteor: a glowing rock with a fiery tail
  "1FA8B": {
    draw: () => svg(
      path("M5 22C13 13 23 6 35 .5c-3.5 7.5-11 17.5-19.5 29z", "#F4900C"),
      path("M9 24C16.5 17 24.5 10 32.5 4c-4 6.5-10 15-16.5 22.5z", "#FFCC4D"),
      circle(11, 25, 10.5, "#FFAC33"),
      circle(11, 25, 9, "#8A4B38"),
      circle(7.5, 22.5, 2.2, "#662113"), circle(14, 28.5, 1.7, "#662113"),
      circle(13.5, 21, 1.3, "#662113"), circle(8, 29, 1.1, "#662113"),
    ),
  },
  // 🪌 eraser: a pink and blue block, tilted, with a few crumbs
  "1FA8C": {
    draw: () => svg(
      `<g transform="rotate(-35 18 18)">`,
      `<rect fill="#EA596E" x="3" y="17" width="30" height="9" rx="2"/>`,
      `<rect fill="#3B88C3" x="13" y="17" width="20" height="9"/>`,
      `<rect fill="#F4ABBA" x="3" y="11" width="30" height="10" rx="2"/>`,
      `<rect fill="#55ACEE" x="13" y="11" width="20" height="10"/>`,
      `<rect fill="#88C9F9" x="13" y="11" width="20" height="2.5"/>`,
      `<rect fill="#3B88C3" x="31" y="11" width="2" height="15"/>`,
      `</g>`,
      circle(4.5, 32, 1.3, "#F4ABBA"), circle(8.5, 34, 1, "#F4ABBA"), circle(2.5, 28, .9, "#EA596E"),
    ),
  },
  // 🪍 net with handle: a hoop of netting on a wooden handle
  "1FA8D": {
    draw: () => svg(
      line("M3.5 32.5L15.5 20.5", "#C1694F", 3.2),
      circle(23, 13, 10.5, "#99AAB5"),
      circle(23, 13, 9, "#E1E8ED"),
      `<clipPath id="net"><circle cx="23" cy="13" r="9"/></clipPath>`,
      `<g clip-path="url(#net)">`,
      line("M8 13l15-15M8 19l21-21M10 23l23-23M14 25l19-19M18 27l15-15M20 31l13-13", "#99AAB5", .9),
      line("M38 13L23-2M38 19L17-2M36 23L13 0M32 25L13 6M28 27L13 12M26 31L13 18", "#99AAB5", .9),
      `</g>`,
      line("M3.5 32.5l2-2", "#8A4B38", 3.2),
    ),
  },
});
