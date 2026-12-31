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
// Draws a parsed world with three.js (pass the module in). Builds no HTML from file data.
import { layout, parseColor, drawKind } from './layout.js';
import { SHAPE_MESHES } from './shapes.js';

const MAX_LABELS = 100;
// More than this and turning the view would hang a phone.
const MAX_MESHES = 10000;
const MAX_TRIANGLES = 2e6;
// See-through parts in one spot are each painted over the last.
const MAX_CLEAR = 1000;
const STAND_IN = 0x8c8c8c;

/** The shape's own name, or Brick for anything a file made up. */
export const shapeName = (shape) => (typeof shape === 'string' && Object.hasOwn(SHAPE_MESHES, shape) ? shape : 'Brick');

/** Non-indexed positions and normals for one engine shape, re-wound counter-clockwise. */
export function shapeArrays(name) {
	const mesh = SHAPE_MESHES[shapeName(name)];
	const at = (i) => [mesh.p[3 * i] / 1e4, mesh.p[3 * i + 1] / 1e4, mesh.p[3 * i + 2] / 1e4];
	const faces = [];
	const around = new Map();
	for (let t = 0; t < mesh.i.length; t += 3) {
		const ids = [mesh.i[t], mesh.i[t + 2], mesh.i[t + 1]];
		const [a, b, c] = ids.map(at);
		const u = b.map((n, k) => n - a[k]), v = c.map((n, k) => n - a[k]);
		const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
		const len = Math.hypot(...n);
		if (len < 1e-10) continue;
		const face = { ids, n, unit: n.map((x) => x / len) };
		faces.push(face);
		for (const id of ids) around.set(id, [...(around.get(id) ?? []), face]);
	}
	const positions = [], normals = [];
	for (const face of faces) {
		for (const id of face.ids) {
			const sum = [0, 0, 0];
			for (const other of around.get(id)) {
				// Smooth only across shallow edges, so curves look round and corners stay sharp.
				if (face.unit[0] * other.unit[0] + face.unit[1] * other.unit[1] + face.unit[2] * other.unit[2] < 0.75) continue;
				for (let k = 0; k < 3; k++) sum[k] += other.n[k];
			}
			const len = Math.hypot(...sum) || 1;
			positions.push(...at(id));
			normals.push(sum[0] / len, sum[1] / len, sum[2] / len);
		}
	}
	return { positions, normals };
}

function standInLabel(THREE) {
	const canvas = document.createElement('canvas');
	canvas.width = 256;
	canvas.height = 64;
	const g = canvas.getContext('2d');
	g.fillStyle = 'rgba(0,0,0,0.7)';
	g.fillRect(0, 0, 256, 64);
	g.fillStyle = '#fff';
	g.font = '32px sans-serif';
	g.textAlign = 'center';
	g.textBaseline = 'middle';
	g.fillText('stand-in', 128, 32);
	return new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(canvas) });
}

export function createViewer(THREE, container, world, { onSelect } = {}) {
	// First: a file can be odd enough to stop here, and then nothing is left open.
	const placed = layout(world.root);
	const renderer = new THREE.WebGLRenderer({ antialias: true });
	try {
		return show(THREE, container, placed, renderer, onSelect);
	} catch (error) {
		// A browser only has room for a few of these.
		renderer.dispose();
		renderer.forceContextLoss();
		throw error;
	}
}

function show(THREE, container, placed, renderer, onSelect) {
	renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
	const canvas = renderer.domElement;
	canvas.style.display = 'block';
	canvas.style.touchAction = 'none';
	container.replaceChildren(canvas);

	const scene = new THREE.Scene();
	scene.background = new THREE.Color(0x9ec7e8);
	scene.add(new THREE.HemisphereLight(0xffffff, 0x555560, 0.75 * Math.PI));
	const sun = new THREE.DirectionalLight(0xffffff, 0.45 * Math.PI);
	sun.position.set(0.5, 1, 0.3);
	scene.add(sun);
	const camera = new THREE.PerspectiveCamera(70, 1, 0.1, 10000);

	const geometries = new Map();
	const geometry = (shape) => {
		let g = geometries.get(shape);
		if (!g) {
			const { positions, normals } = shapeArrays(shape);
			g = new THREE.BufferGeometry();
			g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
			g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
			geometries.set(shape, g);
		}
		return g;
	};
	const materials = new Map();
	const material = (rgb, alpha, neon, flat) => {
		const key = `${rgb}/${alpha}/${neon}/${flat}`;
		let m = materials.get(key);
		if (!m) {
			const Kind = neon ? THREE.MeshBasicMaterial : THREE.MeshLambertMaterial;
			m = new Kind({ color: rgb, transparent: alpha < 1, opacity: alpha, depthWrite: alpha >= 1, side: flat ? THREE.DoubleSide : THREE.FrontSide });
			materials.set(key, m);
		}
		return m;
	};

	const meshes = new Map();
	const bounds = new THREE.Box3();
	let labelMaterial = null, labels = 0, triangles = 0, clear = 0;
	for (const [node, t] of placed) {
		const kind = drawKind(node);
		if (!kind || t.hidden) continue;
		const shape = kind === 'part' ? shapeName(node.props.Shape ?? (node.className === 'Truss' ? 'Truss' : 'Brick')) : 'Brick';
		triangles += SHAPE_MESHES[shape].i.length / 3;
		if (meshes.size >= MAX_MESHES || triangles > MAX_TRIANGLES) break;
		let mesh;
		if (kind === 'part') {
			const { rgb, alpha } = parseColor(node.props.Color);
			if (alpha < 1 && ++clear > MAX_CLEAR) continue;
			mesh = new THREE.Mesh(geometry(shape), material(rgb, alpha, node.props.Material === 'Neon', false));
			mesh.visible = alpha > 0;
		} else {
			mesh = new THREE.Mesh(geometry('Brick'), material(STAND_IN, 1, false, false));
		}
		mesh.position.set(...t.pos);
		mesh.quaternion.set(...t.quat);
		mesh.scale.set(t.size[0], t.size[1], kind === 'flat' ? 0.05 : t.size[2]);
		mesh.userData.node = node;
		scene.add(mesh);
		meshes.set(node, mesh);
		mesh.updateMatrixWorld();
		bounds.expandByObject(mesh);
		if (kind !== 'part' && labels < MAX_LABELS) {
			labels++;
			const sprite = new THREE.Sprite(labelMaterial ??= standInLabel(THREE));
			// Sized with the object, so labels shrink with distance instead of piling up.
			const width = Math.min(Math.max(t.size[0], t.size[2], 1), 4);
			sprite.position.set(t.pos[0], t.pos[1] + t.size[1] / 2 + width / 6, t.pos[2]);
			sprite.scale.set(width, width / 4, 1);
			scene.add(sprite);
		}
	}

	// Tiny orbit control: drag turns, right/shift drag pans, wheel zooms.
	const target = new THREE.Vector3();
	let radius = 30, yaw = 0.7, pitch = 0.5;
	let span = 0;
	if (!bounds.isEmpty()) {
		span = bounds.getSize(new THREE.Vector3()).length();
		// Frame the build, not a huge baseplate: leave out anything far bigger than the typical object.
		const extent = (m) => Math.max(m.scale.x, m.scale.y, m.scale.z);
		const sizes = [...meshes.values()].map(extent).sort((a, b) => a - b);
		const limit = sizes[Math.floor((sizes.length - 1) / 2)] * 10;
		const focus = new THREE.Box3();
		for (const m of meshes.values()) if (extent(m) <= limit) focus.expandByObject(m);
		const box = focus.isEmpty() ? bounds : focus;
		box.getCenter(target);
		radius = Math.min(Math.max(box.getSize(new THREE.Vector3()).length() * 0.8, 20), 1e6);
	}
	const reach = Math.min(Math.max(radius, span), 1e6);
	camera.near = Math.max(radius / 500, 0.05);
	camera.far = reach * 40;
	let selected = null, outline = null, drag = null;

	let frame = 0;
	const draw = () => {
		frame = 0;
		camera.position.set(
			target.x + radius * Math.cos(pitch) * Math.sin(yaw),
			target.y + radius * Math.sin(pitch),
			target.z + radius * Math.cos(pitch) * Math.cos(yaw),
		);
		camera.lookAt(target);
		renderer.render(scene, camera);
	};
	// Once per picture on the screen, however often the mouse moves.
	const render = () => { frame ||= requestAnimationFrame(draw); };
	const resize = () => {
		const w = container.clientWidth || 640, h = container.clientHeight || 480;
		renderer.setSize(w, h, false);
		canvas.style.width = '100%';
		canvas.style.height = '100%';
		camera.aspect = w / h;
		camera.updateProjectionMatrix();
		render();
	};
	const select = (node) => {
		if (outline) { scene.remove(outline); outline.geometry.dispose(); outline.material.dispose(); outline = null; }
		selected = node;
		const mesh = meshes.get(node);
		if (mesh) {
			outline = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, 25), new THREE.LineBasicMaterial({ color: 0xffd400, depthTest: false }));
			outline.position.copy(mesh.position);
			outline.quaternion.copy(mesh.quaternion);
			outline.scale.copy(mesh.scale);
			outline.renderOrder = 1;
			scene.add(outline);
		}
		render();
	};

	const ray = new THREE.Raycaster();
	const pick = (event) => {
		const r = canvas.getBoundingClientRect();
		ray.setFromCamera({ x: ((event.clientX - r.left) / r.width) * 2 - 1, y: 1 - ((event.clientY - r.top) / r.height) * 2 }, camera);
		const hit = ray.intersectObjects([...meshes.values()].filter((m) => m.visible))[0];
		const node = hit ? hit.object.userData.node : null;
		select(node);
		onSelect?.(node);
	};
	canvas.addEventListener('pointerdown', (e) => {
		drag = { x: e.clientX, y: e.clientY, moved: 0, pan: e.button === 2 || e.shiftKey };
		canvas.setPointerCapture(e.pointerId);
	});
	canvas.addEventListener('pointermove', (e) => {
		if (!drag) return;
		const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
		drag.x = e.clientX;
		drag.y = e.clientY;
		drag.moved += Math.abs(dx) + Math.abs(dy);
		if (drag.pan) {
			const k = radius / (canvas.clientHeight || 1);
			camera.updateMatrixWorld();
			target.addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0), -dx * k);
			target.addScaledVector(new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1), dy * k);
		} else {
			yaw -= dx * 0.008;
			pitch = Math.min(Math.max(pitch + dy * 0.008, -1.5), 1.5);
		}
		render();
	});
	canvas.addEventListener('pointerup', (e) => { if (drag && drag.moved < 5 && !drag.pan) pick(e); drag = null; });
	canvas.addEventListener('pointercancel', () => { drag = null; });
	canvas.addEventListener('contextmenu', (e) => e.preventDefault());
	canvas.addEventListener('wheel', (e) => {
		e.preventDefault();
		radius = Math.min(Math.max(radius * Math.exp(e.deltaY * 0.001), camera.near * 4), camera.far / 4);
		render();
	}, { passive: false });
	const observer = new ResizeObserver(resize);
	observer.observe(container);
	resize();

	return {
		select,
		get selected() { return selected; },
		drawn: meshes.size,
		dispose() {
			observer.disconnect();
			select(null);
			cancelAnimationFrame(frame);
			for (const g of geometries.values()) g.dispose();
			for (const m of materials.values()) m.dispose();
			labelMaterial?.map.dispose();
			labelMaterial?.dispose();
			renderer.dispose();
			renderer.forceContextLoss();
			canvas.remove();
		},
	};
}
