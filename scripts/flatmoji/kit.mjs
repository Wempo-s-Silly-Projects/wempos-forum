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

// Flatmoji drawing kit: the palette and the little shapes every glyph is
// built from. Flat fills only (no gradients), because the font is COLRv0:
// one solid colour per layer, which Chrome, Firefox and Safari all draw.
// Strokes are fine here; the font build (picosvg) turns them into fills.
// Every glyph lives on a 128 x 128 grid.

export const SIZE = 128;

// svgkit's look: Tailwind-ish colours, slate-900 for line work.
export const C = Object.freeze({
  ink: "#0f172a",        // slate-900: eyes, brows, feature lines
  white: "#f8fafc",      // slate-50
  face: "#fcd34d",       // amber-300
  faceShade: "#fbbf24",  // amber-400: the lower crescent on faces
  mouth: "#9f1239",      // rose-800: inside an open mouth
  tongue: "#fb7185",     // rose-400
  blush: "#fda4af",      // rose-300
  red: "#ef4444",        // red-500
  redDark: "#b91c1c",    // red-700
  pink: "#f472b6",       // pink-400
  orange: "#fb923c",     // orange-400
  yellow: "#facc15",     // yellow-400
  green: "#22c55e",      // green-500
  greenDark: "#15803d",  // green-700
  sky: "#38bdf8",        // sky-400: tears, sweat
  skyLight: "#bae6fd",   // sky-200
  blue: "#3b82f6",       // blue-500
  blueDark: "#1d4ed8",   // blue-700
  purple: "#a855f7",     // purple-500
  violet: "#7c3aed",     // violet-600
  brown: "#92400e",      // amber-800
  brownLight: "#d97706", // amber-600
  gray: "#94a3b8",       // slate-400
  grayLight: "#e2e8f0",  // slate-200
  grayDark: "#475569",   // slate-600
  black: "#1e293b",      // slate-800
});

const num = (n) => Number(n.toFixed(2));

export function svg(...children) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIZE} ${SIZE}">${children.flat(Infinity).filter(Boolean).join("")}</svg>`;
}

export const circle = (cx, cy, r, fill) => `<circle cx="${num(cx)}" cy="${num(cy)}" r="${num(r)}" fill="${fill}"/>`;
export const ellipse = (cx, cy, rx, ry, fill, rot = 0) =>
  `<ellipse cx="${num(cx)}" cy="${num(cy)}" rx="${num(rx)}" ry="${num(ry)}" fill="${fill}"${rot ? ` transform="rotate(${rot} ${num(cx)} ${num(cy)})"` : ""}/>`;
export const rect = (x, y, w, h, fill, rx = 0, rot = 0) =>
  `<rect x="${num(x)}" y="${num(y)}" width="${num(w)}" height="${num(h)}"${rx ? ` rx="${num(rx)}"` : ""} fill="${fill}"${rot ? ` transform="rotate(${rot} ${num(x + w / 2)} ${num(y + h / 2)})"` : ""}/>`;
export const path = (d, fill) => `<path d="${d}" fill="${fill}"/>`;
export const line = (d, color, width = 7) =>
  `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
export const group = (transform, ...children) => `<g transform="${transform}">${children.flat(Infinity).filter(Boolean).join("")}</g>`;
export const mirrorX = (...children) => group(`translate(${SIZE} 0) scale(-1 1)`, ...children);

// A star with n points centred on (cx, cy).
export function star(cx, cy, outer, inner, fill, points = 5, rot = -90) {
  const pts = [];
  for (let i = 0; i < points * 2; i += 1) {
    const r = i % 2 ? inner : outer;
    const a = ((rot + (i * 180) / points) * Math.PI) / 180;
    pts.push(`${num(cx + r * Math.cos(a))} ${num(cy + r * Math.sin(a))}`);
  }
  return `<path d="M${pts.join("L")}Z" fill="${fill}"/>`;
}

// A heart centred on (cx, cy), w wide.
export function heart(cx, cy, w, fill) {
  const s = w / 100;
  const p = (x, y) => `${num(cx + x * s)} ${num(cy + y * s)}`;
  return path(
    `M${p(0, 38)}C${p(-10, 30)} ${p(-50, 4)} ${p(-50, -18)}C${p(-50, -38)} ${p(-34, -48)} ${p(-22, -48)}C${p(-10, -48)} ${p(-2, -40)} ${p(0, -32)}` +
      `C${p(2, -40)} ${p(10, -48)} ${p(22, -48)}C${p(34, -48)} ${p(50, -38)} ${p(50, -18)}C${p(50, 4)} ${p(10, 30)} ${p(0, 38)}Z`,
    fill,
  );
}

// A water drop (tear, sweat) with its tip pointing up.
export function drop(cx, cy, r, fill) {
  return path(
    `M${num(cx)} ${num(cy - r * 2)}C${num(cx + r * 0.4)} ${num(cy - r)} ${num(cx + r)} ${num(cy - r * 0.4)} ${num(cx + r)} ${num(cy + r * 0.2)}` +
      `A${num(r)} ${num(r)} 0 0 1 ${num(cx - r)} ${num(cy + r * 0.2)}C${num(cx - r)} ${num(cy - r * 0.4)} ${num(cx - r * 0.4)} ${num(cy - r)} ${num(cx)} ${num(cy - r * 2)}Z`,
    fill,
  );
}

// ---- Style B: ink line art over soft fills (owner's pick, 2026-12-16) ----
// Every glyph is drawn flat, then inkStyle() turns it into svgkit-style line
// art: coloured shapes get a soft tint and an ink outline, the skin "shade"
// colours (which were already the outlines round hands and bodies) become
// ink, and ink features stay as they are. Tiny bits (dots, small tears) get
// no outline so they don't turn into blobs.
export const OUTLINE = 6;
const SHADES = new Set(["#e9b896", "#d39b6c", "#a26d42", "#764525", "#3f2618", "#e9a90c"]);
// Outline strokes round yellow hands on faces.
const INK_STROKES = new Set(["#eab308", "#d97706"]);
const INKS = new Set([C.ink, C.black]);
const SKIN_FILLS = new Set(["#fde4d0", "#f0c69e", "#c68f5f", "#986039", "#5f3b26"]);
const RECOLOUR = new Map([[C.face, "#fde68a"], [C.faceShade, "#fde68a"]]);
const NO_OUTLINE = new Set([C.faceShade, C.mouth, C.blush, C.white]);

// Mix a #rrggbb colour toward white by t (0..1).
export function tint(hex, t) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (s) => Math.round(((n >> s) & 255) + (255 - ((n >> s) & 255)) * t).toString(16).padStart(2, "0");
  return `#${ch(16)}${ch(8)}${ch(0)}`;
}

// Rough size of a shape from its own attributes (path: its absolute points).
function extent(tag, attrs) {
  const a = (k) => Number(new RegExp(`\\s${k}="([-\\d.]+)"`).exec(attrs)?.[1] ?? 0);
  if (tag === "circle") return a("r") * 2;
  if (tag === "ellipse") return Math.min(a("rx"), a("ry")) * 2;
  if (tag === "rect") return Math.min(a("width"), a("height"));
  const d = /\sd="([^"]+)"/.exec(attrs)?.[1] ?? "";
  const nums = (d.match(/-?\d*\.?\d+/g) ?? []).map(Number);
  const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1);
  if (xs.length < 2) return 0;
  return Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
}

const SMALL = 9;
const colour = (c) => (c ? c.toLowerCase() : c);

function restyleShape(tag, attrs) {
  const stroke = colour(/\sstroke="([^"]+)"/.exec(attrs)?.[1]);
  const fill = colour(/\sfill="([^"]+)"/.exec(attrs)?.[1]);
  if (stroke && stroke !== "none") {
    const to = SHADES.has(stroke) || INK_STROKES.has(stroke) ? C.ink : RECOLOUR.get(stroke) ?? stroke;
    return `<${tag}${attrs.replace(/\sstroke="[^"]+"/, ` stroke="${to}"`)}/>`;
  }
  if (!fill || fill === "none") return `<${tag}${attrs}/>`;
  if (INKS.has(fill) || SHADES.has(fill)) return `<${tag}${attrs.replace(/\sfill="[^"]+"/, ` fill="${C.ink}"`)}/>`;
  const soft = RECOLOUR.get(fill) ?? (SKIN_FILLS.has(fill) ? fill : tint(fill, 0.35));
  const body = attrs.replace(/\sfill="[^"]+"/, ` fill="${soft}"`);
  // Skin paths and rects already sit inside a shade outline (hands, necks);
  // skin circles/ellipses (heads) and every other colour get an ink outline.
  const skinPart = (SKIN_FILLS.has(fill) || fill === C.face) && (tag === "path" || tag === "rect");
  if (NO_OUTLINE.has(fill) || skinPart || extent(tag, attrs) < SMALL) return `<${tag}${body}/>`;
  return `<${tag}${body} stroke="${C.ink}" stroke-width="${OUTLINE}" stroke-linejoin="round"/>`;
}

export function inkStyle(svgText) {
  return svgText.replace(/<(circle|ellipse|rect|path)(\s[^>]*?)\/>/g, (_, tag, attrs) => restyleShape(tag, attrs));
}
