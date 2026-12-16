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
