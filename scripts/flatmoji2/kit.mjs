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

// Flatmoji v2 "Soft Ink" design system (owner ask 2026-12-16: retry
// Flatmoji as an A/B experiment, with ONE system before any scaling).
// Every glyph is built only from these helpers, so the rules hold by
// construction instead of by eye:
//   - Outline: every shape gets a contour in a darker shade of its OWN fill
//     (inkFor). Never black, never one universal colour. OUTLINE wide at the
//     72-unit canvas, round caps and joins. Inner detail lines use INNER.
//   - Shading: two levels. A base fill, plus one shadow in a darker,
//     warmer-shifted tone (shadeFor), clipped inside the shape. At most one
//     small highlight (glint).
//   - Palette: warm and saturated, but not every colour at full blast (PAL).
//   - Faces: one slightly organic circle (FACE_PATH), dark-brown features,
//     subtle cheeks. Hands: one construction (fist + thumb, open palm).
//   - Corners: rounded, never bubbly.
// Canvas: 72 x 72, content inside 4..68.

export const SIZE = 72;
export const OUTLINE = 2.4;
export const INNER = 1.6;

export const PAL = Object.freeze({
  yellow: "#FFC83D", tangerine: "#FF9A3C", coral: "#F2545B", red: "#E23D3D",
  green: "#6CBF4A", leaf: "#88C057", olive: "#7A9A2E", blue: "#3FA0E8", sky: "#8FD0F5",
  navy: "#2E5A9C", purple: "#8A5BD6", pink: "#FF8FB1", white: "#F7F4EE", cloud: "#E4E1DA",
  grey: "#9A948C", slate: "#5E6470", brown: "#9A6233", hair: "#6B4226", feature: "#4A2C17",
  skin: "#FFC83D", cheek: "#FF7E6B", tongue: "#F06A6A", black: "#3A3530",
});

// --- colour maths (HSL) ---------------------------------------------------
function toHsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h *= 60;
  }
  return [h, s, l];
}
function toHex([h, s, l]) {
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return "#" + [f(0), f(8), f(4)].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("").toUpperCase();
}
// Shift hue toward orange/red (warm) by `deg`, whichever way is shorter.
function warm(h, deg) {
  const target = 20;
  const diff = ((target - h + 540) % 360) - 180;
  return (h + Math.sign(diff) * Math.min(Math.abs(diff), deg) + 360) % 360;
}
// The ink: same hue family, much darker, a bit more saturated.
export function inkFor(fill) {
  const [h, s, l] = toHsl(fill);
  if (s < 0.12) return toHex([h, s, Math.max(0.18, l * 0.42)]);
  return toHex([warm(h, 8), Math.min(1, s * 0.95 + 0.05), Math.max(0.14, l * 0.45)]);
}
// The shadow: darker and warmer than the base, still clearly the same colour.
export function shadeFor(fill) {
  const [h, s, l] = toHsl(fill);
  return toHex([warm(h, 5), s, Math.max(0.1, l * 0.9)]);
}
export function lightFor(fill) {
  const [h, s, l] = toHsl(fill);
  return toHex([h, s * 0.9, Math.min(0.97, l + (1 - l) * 0.55)]);
}

// --- primitives -----------------------------------------------------------
let clipCounter = 0;
export const resetIds = () => { clipCounter = 0; };
const attrs = (o) => Object.entries(o).filter(([, v]) => v !== undefined && v !== null)
  .map(([k, v]) => `${k}="${v}"`).join(" ");

// shape(d, fill, opts): one filled path with its own ink outline and,
// optionally, its shadow (a path clipped to the shape) and a glint.
export function shape(d, fill, { shadow, glint, ink, outline = OUTLINE, extra = "" } = {}) {
  const line = ink || inkFor(fill);
  let body = `<path d="${d}" fill="${fill}"/>`;
  if (shadow || glint || extra) {
    clipCounter += 1;
    const id = `c${clipCounter}`;
    body += `<clipPath id="${id}"><path d="${d}"/></clipPath><g clip-path="url(#${id})">`;
    if (shadow) body += `<path d="${shadow}" fill="${shadeFor(fill)}"/>`;
    if (extra) body += extra;
    if (glint) body += `<path d="${glint}" fill="${lightFor(fill)}"/>`;
    body += `</g>`;
  }
  if (outline > 0) {
    body += `<path d="${d}" fill="none" ${attrs({ stroke: line, "stroke-width": outline, "stroke-linecap": "round", "stroke-linejoin": "round" })}/>`;
  }
  return body;
}
// An inner detail line: thinner, the ink of whatever it sits on.
export const inner = (d, on, width = INNER) =>
  `<path d="${d}" fill="none" stroke="${inkFor(on)}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
export const dot = (cx, cy, r, fill) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${fill}"/>`;
export const oval = (cx, cy, rx, ry, fill) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}"/>`;
export const fillPath = (d, fill, opacity) => `<path d="${d}" fill="${fill}"${opacity ? ` fill-opacity="${opacity}"` : ""}/>`;

// Circle as a path, with a tiny organic wobble (wob = max unit offset).
export function blob(cx, cy, r, wob = 0, phase = 0) {
  const pts = [];
  const n = 8;
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    const rr = r + wob * Math.sin(i * 2.3 + phase);
    pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
  }
  // Catmull-Rom through the points, closed.
  let d = `M${pts[0][0].toFixed(2)} ${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < n; i += 1) {
    const p0 = pts[(i - 1 + n) % n], p1 = pts[i], p2 = pts[(i + 1) % n], p3 = pts[(i + 2) % n];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${c1.map((v) => v.toFixed(2)).join(" ")} ${c2.map((v) => v.toFixed(2)).join(" ")} ${p2[0].toFixed(2)} ${p2[1].toFixed(2)}`;
  }
  return d + "Z";
}
export const roundRect = (x, y, w, h, r) =>
  `M${x + r} ${y}H${x + w - r}Q${x + w} ${y} ${x + w} ${y + r}V${y + h - r}Q${x + w} ${y + h} ${x + w - r} ${y + h}` +
  `H${x + r}Q${x} ${y + h} ${x} ${y + h - r}V${y + r}Q${x} ${y} ${x + r} ${y}Z`;
export const ellipsePath = (cx, cy, rx, ry) =>
  `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`;

// --- the face template ------------------------------------------------------
// Every smiley starts here: the same organic circle, the same shadow
// (lower right), the same glint (upper left). Features go on top.
export const FACE = Object.freeze({ cx: 36, cy: 37, r: 30.5 });
export const FACE_PATH = blob(FACE.cx, FACE.cy, FACE.r, 0.7, 0.4);
export const FACE_SHADOW = `${ellipsePath(48, 52, 34, 30)}`;
export function faceBase(fill = PAL.yellow) {
  // Shadow = the face minus a circle shifted up-left, i.e. a lower-right crescent.
  return shapeLit((dx, dy) => blob(FACE.cx + dx, FACE.cy + dy, FACE.r + (dx ? 1 : 0), 0.7, 0.4), fill, {
    glint: ellipsePath(22, 19, 6.5, 3.6),
  });
}
// The one shading rule: light comes from the upper left, so the shadow is
// the shape minus a copy of itself shifted up-left (a lower-right crescent).
// Pass the shape's own path generator so the copy matches.
export const LIGHT = Object.freeze({ dx: -4.5, dy: -5.5 });
export function crescent(shiftedD) {
  return `<path d="M-10 -10H82V82H-10Z ${shiftedD}" fill-rule="evenodd" class="shade"/>`;
}
export function shapeLit(make, fill, opts = {}) {
  const shadow = crescent(make(LIGHT.dx, LIGHT.dy)).replace('class="shade"', `fill="${shadeFor(fill)}"`);
  return shape(make(0, 0), fill, { ...opts, extra: shadow + (opts.extra || "") });
}

export const cheeks = (y = 47, spread = 17, fill = PAL.cheek) =>
  oval(36 - spread, y, 5.2, 3.2, fill).replace("/>", ' fill-opacity="0.45"/>') +
  oval(36 + spread, y, 5.2, 3.2, fill).replace("/>", ' fill-opacity="0.45"/>');
export const featureInk = PAL.feature;

export function svg(body) {
  resetIds();
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 72 72" width="72" height="72">${body}</svg>`;
}
