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
// SPDX-License-Identifier: AGPL-3.0-or-later AND MPL-2.0
// SPDX-FileCopyrightText: 2026 ItsWempo

// This file contains logic derived from Polytoria (https://github.com/Polytoria/polytoria-game), MPL-2.0
// World transforms as Dynamic.cs computes them. Pure: no DOM, no three.js.
// Rotation is in degrees, Godot's default Node3D order YXZ: R = Ry * Rx * Rz. Right-handed, Y up.
import { isA } from './poly-format.js';

const MIN_SCALE = 0.001;
// Far past any real world. Without it a file's numbers multiply to Infinity.
const MAX_SIZE = 1e6;
const HIDDEN = ['HiddenBase', 'Hidden', 'ServerHidden', 'PlayerDefaults', 'Inventory', 'Temporary'];

export function eulerToQuat(x, y, z) {
	const h = Math.PI / 360;
	const qx = [Math.sin(x * h), 0, 0, Math.cos(x * h)];
	const qy = [0, Math.sin(y * h), 0, Math.cos(y * h)];
	const qz = [0, 0, Math.sin(z * h), Math.cos(z * h)];
	return mulQuat(mulQuat(qy, qx), qz);
}
export function mulQuat([ax, ay, az, aw], [bx, by, bz, bw]) {
	return [
		aw * bx + ax * bw + ay * bz - az * by,
		aw * by - ax * bz + ay * bw + az * bx,
		aw * bz + ax * by - ay * bx + az * bw,
		aw * bw - ax * bx - ay * by - az * bz,
	];
}
export function rotate(q, v) {
	const p = mulQuat(mulQuat(q, [v[0], v[1], v[2], 0]), [-q[0], -q[1], -q[2], q[3]]);
	return [p[0], p[1], p[2]];
}

const vec = (v) => {
	if (!Array.isArray(v) || v.length !== 3) return null;
	return v.map((n) => bounded(typeof n === 'number' || typeof n === 'string' ? Number(n) : 0));
};
const bounded = (n) => (Number.isFinite(n) ? Math.min(Math.max(n, -MAX_SIZE), MAX_SIZE) : 0);
const size = (v) => v.map((n) => Math.min(Math.max(n, MIN_SCALE), MAX_SIZE));

const conj = ([x, y, z, w]) => [-x, -y, -z, w];

/** Returns Map<node, {pos, quat, size, hidden, localPos, localQuat, localEuler, localSize}> for every node; props apply in file order, as the engine does. */
export function layout(root) {
	const out = new Map();
	const stack = [{ node: root, parent: null, hidden: false }];
	while (stack.length) {
		const { node, parent, hidden } = stack.pop();
		const dynamic = isA(node.className, 'Dynamic');
		// A non-Dynamic node is a plain Godot Node, which breaks transform inheritance.
		const up = parent && isA(parent.className, 'Dynamic') ? out.get(parent) : null;
		let pos = up ? up.pos : [0, 0, 0];
		let quat = up ? up.quat : [0, 0, 0, 1];
		let scale = [1, 1, 1];
		let localEuler = [0, 0, 0]; // null once a global Rotation replaced it
		const ps = up ? up.size : [1, 1, 1];
		if (dynamic) {
			for (const [key, value] of Object.entries(node.props)) {
				const v = vec(value);
				if (!v) continue;
				if (key === 'Position') pos = v;
				else if (key === 'Rotation') { quat = eulerToQuat(...v); localEuler = null; }
				else if (key === 'Size') scale = size(v);
				else if (key === 'LocalPosition') {
					const local = [v[0] * ps[0], v[1] * ps[1], v[2] * ps[2]];
					pos = up ? rotate(up.quat, local).map((n, i) => bounded(n + up.pos[i])) : local.map(bounded);
				} else if (key === 'LocalRotation') {
					quat = up ? mulQuat(up.quat, eulerToQuat(...v)) : eulerToQuat(...v);
					localEuler = v;
				}
				else if (key === 'LocalSize') scale = size(size(v).map((n, i) => n * ps[i]));
			}
		}
		const hide = hidden || HIDDEN.includes(node.className);
		const localQuat = up ? mulQuat(conj(up.quat), quat) : quat;
		const offset = up ? rotate(conj(up.quat), pos.map((n, i) => n - up.pos[i])) : pos;
		const localPos = offset.map((n, i) => n / ps[i]);
		const localSize = scale.map((n, i) => n / ps[i]);
		out.set(node, { pos, quat, size: scale, hidden: hide, localPos, localQuat, localEuler, localSize });
		for (const child of node.children) stack.push({ node: child, parent: node, hidden: hide });
	}
	return out;
}

/** 'rrggbb[aa]' (Godot Color.ToHtml) to {rgb, alpha}; anything else is white, as in the engine. */
export function parseColor(value) {
	// Legacy XML colors stay as [r, g, b, a] floats.
	if (Array.isArray(value)) {
		const [r, g, b, a = 1] = value.map((n) => Math.min(1, Math.max(0, Number(typeof n === 'object' ? 0 : n) || 0)));
		return { rgb: (Math.round(r * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(b * 255), alpha: a };
	}
	let s = typeof value === 'string' ? value.replace(/^#/, '') : '';
	if (!/^([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s)) return { rgb: 0xffffff, alpha: 1 };
	if (s.length < 6) s = [...s].map((c) => c + c).join('');
	return { rgb: parseInt(s.slice(0, 6), 16), alpha: s.length === 8 ? parseInt(s.slice(6), 16) / 255 : 1 };
}

/** What the viewer draws for a node: 'part', 'box' or 'flat' stand-in, or null. */
export function drawKind(node) {
	const c = node.className;
	if (isA(c, 'Part')) return 'part';
	if (c === 'Mesh' || isA(c, 'CharacterModel')) return 'box';
	if ((c === 'NPC' || c === 'Player') && !node.children.some((n) => isA(n.className, 'CharacterModel'))) return 'box';
	if (c === 'Image3D' || c === 'Decal' || c === 'Text3D') return 'flat';
	return null;
}
