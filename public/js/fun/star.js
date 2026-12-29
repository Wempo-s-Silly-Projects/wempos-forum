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

// A gold star that pops in and turns, one second long, as Lottie data.
const POINTS = [[0, -40], [11, -14], [38, -12], [17, 5], [24, 32], [0, 17], [-24, 32], [-17, 5], [-38, -12], [-11, -14]];
const NO_CURVE = POINTS.map(() => [0, 0]);
const fixed = (k) => ({ a: 0, k });
const moving = (...k) => ({ a: 1, k });
// Slow, then quick; `over` above 1 shoots past the end and comes back.
const ease = (over) => ({ i: { x: [0.3], y: [over] }, o: { x: [0.7], y: [0] } });

export const STAR = Object.freeze({
  v: "5.7.0", fr: 30, ip: 0, op: 30, w: 100, h: 100, nm: "badge-star", ddd: 0, assets: [],
  layers: [{
    ddd: 0, ind: 1, ty: 4, nm: "star", sr: 1, ip: 0, op: 30, st: 0, bm: 0,
    ks: {
      o: fixed(100),
      r: moving({ t: 0, s: [-30], ...ease(1) }, { t: 24, s: [0] }),
      p: fixed([50, 50, 0]),
      a: fixed([0, 0, 0]),
      s: moving({ t: 0, s: [0, 0, 100], ...ease(1.6) }, { t: 18, s: [100, 100, 100] }),
    },
    shapes: [{ ty: "gr", nm: "shape", it: [
      { ty: "sh", ks: fixed({ c: true, v: POINTS, i: NO_CURVE, o: NO_CURVE }) },
      { ty: "fl", c: fixed([0.96, 0.73, 0.18, 1]), o: fixed(100), r: 1 },
      { ty: "st", c: fixed([0.7, 0.45, 0.05, 1]), o: fixed(100), w: fixed(3), lc: 2, lj: 2 },
      { ty: "tr", p: fixed([0, 0]), a: fixed([0, 0]), s: fixed([100, 100]), r: fixed(0), o: fixed(100) },
    ] }],
  }],
});
