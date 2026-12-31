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
// (PolyFormat.cs, PackedFormat.cs, XmlFormat.cs, MathUtils.cs). The input file is hostile.
import { inflateRaw, tooBig, zstdDecompress } from './decompress.js';
import { SCHEMA } from './schema.js';

                                                                                          
                                                                                                                   
                                                                                       

export const LIMITS = {
	input: 32 << 20, expanded: 16 << 20, nodes: 50000, depth: 128, props: 256,
	values: 200000, marks: 1000000, string: 1 << 20, zipEntries: 2000, warnings: 200,
};

export const SHAPES = ['Brick', 'Sphere', 'Cylinder', 'Cone', 'Wedge', 'Corner', 'Bevel', 'Concave', 'Truss', 'Frame', 'Octant', 'Torus', 'BeveledCorner', 'ConcaveCorner', 'TriangleCorner', 'TriangleConcaveCorner'];
export const MATERIALS = ['SmoothPlastic', 'Brick', 'Concrete', 'Dirt', 'Fabric', 'Grass', 'Ice', 'Marble', 'Metal', 'MetalGrid', 'MetalPlate', 'Neon', 'Planks', 'Plastic', 'Plywood', 'RustyIron', 'Sand', 'Sandstone', 'Snow', 'Stone', 'Wood'];
// XmlFormat.cs _partShapes / _partMaterials: legacy files index these in a different order.
const XML_SHAPES = ['Brick', 'Sphere', 'Cylinder', 'Wedge', 'Truss', 'Frame', 'Bevel', 'Concave', 'Cone', 'Corner', 'Torus', 'Octant', 'BeveledCorner', 'ConcaveCorner', 'TriangleCorner', 'TriangleConcaveCorner'];
const XML_MATERIALS = ['SmoothPlastic', 'Wood', 'Concrete', 'Neon', 'Metal', 'Brick', 'Grass', 'Dirt', 'Stone', 'Snow', 'Ice', 'RustyIron', 'Sand', 'Sandstone', 'Plastic', 'Plywood', 'Planks', 'MetalGrid', 'MetalPlate', 'Fabric', 'Marble'];

const nil =    ()                    => Object.create(null)                     ;
const has = (o        , k        )          => Object.prototype.hasOwnProperty.call(o, k);

const propCache = new Map                     ();
export function knownProps(className        )                     {
	if (!has(SCHEMA, className)) return null;
	let set = propCache.get(className);
	if (!set) {
		set = new Set        ();
		for (let c = className; c && has(SCHEMA, c); c = SCHEMA[c][0]) for (const p of SCHEMA[c][1].split(' ')) if (p) set.add(p);
		propCache.set(className, set);
	}
	return set;
}
export function isA(className        , base        )          {
	for (let c = className; c && has(SCHEMA, c); c = SCHEMA[c][0]) if (c === base) return true;
	return false;
}

                                                                            
function warn(ctx     , message        )       {
	const m = message.slice(0, 200);
	const n = ctx.warnings.get(m);
	if (n !== undefined) ctx.warnings.set(m, n + 1);
	else if (ctx.warnings.size < LIMITS.warnings) ctx.warnings.set(m, 1);
}
function newNode(ctx     , className        , name        , id        , depth        )       {
	if (++ctx.nodes > LIMITS.nodes) throw tooBig(`more than ${LIMITS.nodes} instances`);
	if (depth > LIMITS.depth) throw tooBig(`instances nested deeper than ${LIMITS.depth}`);
	return { className: className.slice(0, 100), name: name.slice(0, 500), id: id.slice(0, 100), props: nil       (), children: [] };
}

function clean(ctx     , v         , depth        )        {
	if (++ctx.values > LIMITS.values) throw tooBig('too many property values');
	if (v === null || typeof v === 'boolean' || typeof v === 'number') return v;
	if (typeof v === 'string') {
		if (v.length > LIMITS.string) warn(ctx, 'A very long string was cut short');
		return v.slice(0, LIMITS.string);
	}
	if (depth > 16 || typeof v !== 'object') { warn(ctx, 'A deeply nested value was dropped'); return null; }
	if (Array.isArray(v)) return v.map((x) => clean(ctx, x, depth + 1));
	const o = nil       ();
	for (const k of Object.keys(v)) o[k] = clean(ctx, (v                           )[k], depth + 1);
	return o;
}

// PolyFormat.ConvertClassName
function jsonClass(c        )         {
	return c === 'UIHorizontalLayout' ? 'UIHLayout' : c === 'UIVerticalLayout' ? 'UIVLayout' : c === 'Game' ? 'World' : c === 'PhysicalModel' ? 'RigidBody' : c;
}

function enumName(ctx     , list          , v       , what        )        {
	if (typeof v === 'number' && list[v] !== undefined) return list[v];
	if (typeof v === 'string') {
		const hit = list.find((x) => x.toLowerCase() === v.toLowerCase());
		if (hit) return hit;
	}
	warn(ctx, `Unknown ${what} value: ${JSON.stringify(v).slice(0, 40)}`);
	return v;
}

function checkNode(ctx     , node      )       {
	const known = knownProps(node.className);
	if (!known) { warn(ctx, `Unknown class: ${node.className}`); return; }
	if (node.className === 'Player') warn(ctx, 'The engine never loads a saved Player');
	for (const k of Object.keys(node.props)) if (!known.has(k)) warn(ctx, `Unknown property: ${node.className}.${k}`);
}

// ---------- JSON .poly ----------
                                   
                                                                                       

const isObj = (v         )           => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v         )         => (typeof v === 'string' ? v : '');
const list = (v         )            => (Array.isArray(v) ? v : []);
const utf8 = (b            )         => new TextDecoder().decode(b);

// JSON.parse makes everything at once, so what's in there is counted first: a
// few KB can unpack to millions of empty lists and gigabytes of memory.
function countMarks(text) {
	let marks = 0, quoted = false;
	for (let i = 0; i < text.length; i++) {
		const c = text.charCodeAt(i);
		if (quoted) { if (c === 0x5c) i++; else if (c === 0x22) quoted = false; }
		else if (c === 0x22) quoted = true;
		else if ((c === 0x7b || c === 0x5b || c === 0x2c) && ++marks > LIMITS.marks) throw tooBig('too many values');
	}
}

// The keys the reader takes, and whether it takes this value. Anything else is
// listed next to the rest, so staff see what's in a file before they say yes.
const shortValue = (v) => (typeof v === 'string' ? v.length <= 100 : typeof v !== 'object' || v === null);
const TAKES = {
	Version: shortValue, FileType: shortValue, ClassName: shortValue, Name: shortValue, ID: shortValue,
	Objects: Array.isArray, NonInstanceObjects: Array.isArray, Children: Array.isArray, Properties: isObj,
	LinkedModel: (v) => !v, IsLinkedChild: (v) => typeof v === 'boolean',
};
const ROOT_KEYS = ['Version', 'FileType', 'Objects', 'NonInstanceObjects'];
const NODE_KEYS = ['ClassName', 'Name', 'ID', 'Properties', 'Children', 'LinkedModel', 'IsLinkedChild'];
const leftOver = (obj, keys) => Object.keys(obj).filter((k) => !(keys.includes(k) && TAKES[k](obj[k])));

function parseJson(text        )      {
	countMarks(text);
	let data         ;
	try { data = JSON.parse(text); } catch { throw new Error('not valid JSON'); }
	if (!isObj(data)) throw new Error('JSON root is not an object');
	return data;
}

function fromObject(ctx     , obj         , depth        , files              , chain             )       {
	if (!isObj(obj)) throw new Error('an instance entry is not an object');
	const className = jsonClass(str(obj.ClassName));
	const linked = str(obj.LinkedModel);
	let node              = null;
	if (linked && depth > 0) {
		const path = files?.index.get(linked);
		const bytes = path ? files .read(path) : null;
		if (bytes && !chain.has(linked)) {
			chain.add(linked);
			const data = readRoot(bytes);
			const rootObj = list(data.Objects)[0];
			if (rootObj) node = fromObject(ctx, rootObj, depth, files, chain);
			chain.delete(linked);
		} else {
			warn(ctx, chain.has(linked) ? 'Circular linked model was not loaded' : 'A linked model is not in this file; its contents are missing');
		}
	}
	const merged = node !== null;
	if (node) node.name = str(obj.Name).slice(0, 500);
	else node = newNode(ctx, className, str(obj.Name), str(obj.ID), depth);

	const props = isObj(obj.Properties) ? obj.Properties : {};
	const keys = Object.keys(props);
	if (keys.length > LIMITS.props) throw tooBig('an instance has too many properties');
	for (const k of keys) {
		if (k.length > 100) throw new Error('a property name is too long');
		let v = clean(ctx, props[k], 0);
		if (isA(node.className, 'Part')) {
			if (k === 'Shape') v = enumName(ctx, SHAPES, v, 'Shape');
			else if (k === 'Material') v = enumName(ctx, MATERIALS, v, 'Material');
		}
		node.props[k] = v;
	}
	checkNode(ctx, node);
	for (const k of leftOver(obj, NODE_KEYS)) node.props[`? ${k}`] = clean(ctx, obj[k], 0);
	for (const child of list(obj.Children)) {
		// LoadEditableOverrides: a child of a linked model with the same name is overridden, others are added.
		const at = merged && isObj(child) ? node.children.findIndex((c) => c.name === child.Name) : -1;
		const next = fromObject(ctx, child, depth + 1, files, chain);
		if (at >= 0) {
			const base = node.children[at];
			Object.assign(base.props, next.props);
			if (next.children.length) base.children = next.children;
		} else node.children.push(next);
	}
	return node;
}

function readRoot(bytes            )      {
	const raw = bytes[0] === 0x28 && bytes[1] === 0xb5 ? zstdDecompress(bytes, LIMITS.expanded) : bytes;
	return parseJson(utf8(raw));
}

function loadJson(ctx     , data     , files              )                                 {
	const objects = list(data.Objects);
	if (!objects.length) throw new Error('the file has no instances');
	const assets = [...list(data.NonInstanceObjects), ...objects.slice(1)].map((o) => fromObject(ctx, o, 0, null, new Set()));
	for (const k of leftOver(data, ROOT_KEYS)) {
		const node = newNode(ctx, '?', k, '', 0);
		node.props[k] = clean(ctx, data[k], 0);
		assets.push(node);
	}
	return { root: fromObject(ctx, objects[0], 0, files, new Set()), assets };
}

// ---------- packed (zip) ----------
function openZip(b            )                                      {
	const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
	let end = b.length - 22;
	while (end >= 0 && end > b.length - 65558 && v.getUint32(end, true) !== 0x06054b50) end--;
	if (end < 0 || v.getUint32(end, true) !== 0x06054b50) throw new Error('broken zip archive');
	const count = v.getUint16(end + 10, true);
	if (count > LIMITS.zipEntries) throw tooBig('zip archive has too many entries');
	const entries = new Map                                                      ();
	let p = v.getUint32(end + 16, true);
	for (let i = 0; i < count; i++) {
		if (p + 46 > b.length || v.getUint32(p, true) !== 0x02014b50) throw new Error('broken zip archive');
		const nameLen = v.getUint16(p + 28, true);
		const name = utf8(b.subarray(p + 46, p + 46 + nameLen)).replaceAll('\\', '/');
		entries.set(name, { method: v.getUint16(p + 10, true), size: v.getUint32(p + 20, true), at: v.getUint32(p + 42, true) });
		p += 46 + nameLen + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
	}
	const cache = new Map                    ();
	let total = 0;
	return (name) => {
		const hit = cache.get(name);
		if (hit) return hit;
		const e = entries.get(name);
		if (!e) return null;
		if (e.at + 30 > b.length || v.getUint32(e.at, true) !== 0x04034b50) throw new Error('broken zip archive');
		const start = e.at + 30 + v.getUint16(e.at + 26, true) + v.getUint16(e.at + 28, true);
		if (start + e.size > b.length) throw new Error('broken zip archive');
		const raw = b.subarray(start, start + e.size);
		if (e.method !== 0 && e.method !== 8) throw new Error('unsupported zip compression method ' + e.method);
		const out = e.method === 8 ? inflateRaw(raw, LIMITS.expanded - total) : raw;
		total += out.length;
		if (total > LIMITS.expanded) throw tooBig('zip contents are over the size limit');
		cache.set(name, out);
		return out;
	};
}

function loadPacked(ctx     , bytes            )                                                 {
	const read = openZip(bytes);
	const json = (name        )             => { const f = read(name); return f ? parseJson(utf8(f).replace(/^\ufeff/, '')) : null; };
	const index = new Map                ();
	for (const [k, val] of Object.entries(json('index.json') ?? {})) if (typeof val === 'string') index.set(k, val);
	const files        = { index, read };
	const meta = json('meta.json');
	const entry = meta ? str(meta.MainWorld) || 'main.poly' : 'model.ptmodel';
	const main = read(entry);
	if (!main) throw new Error('the archive has no ' + (meta ? 'main world' : 'meta.json or model.ptmodel'));
	warn(ctx, 'Packed file: images, meshes and sounds inside it are not shown');
	const format = meta ? 'packed project' : 'packed model';
	if (main[0] === 0x3c || main[0] === 0xef) return { ...loadXml(ctx, utf8(main)), format };
	return { ...loadJson(ctx, readRoot(main), files), format };
}

// ---------- legacy XML ----------
                                                                                                                                                                    

function decodeEntities(s        )         {
	return s.replace(/&(#x[0-9a-fA-F]{1,6}|#[0-9]{1,7}|amp|lt|gt|quot|apos);/g, (all, e        ) => {
		if (e[0] !== '#') return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }                          )[e];
		const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
		return code <= 0x10ffff ? String.fromCodePoint(code) : all;
	});
}

// No DTD processing and no custom entities.
function scanXml(src        , h     )       {
	let p = 0, depth = 0, tags = 0;
	const skipTo = (end        , from        )         => {
		const i = src.indexOf(end, from);
		if (i < 0) throw new Error('unterminated XML');
		return i;
	};
	const attr = /\s*([^\s=\/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
	while (p < src.length) {
		if (src[p] !== '<') {
			let i = src.indexOf('<', p);
			if (i < 0) i = src.length;
			const t = src.slice(p, i);
			if (t.trim()) h.text(decodeEntities(t));
			p = i;
		} else if (src.startsWith('<!--', p)) p = skipTo('-->', p + 4) + 3;
		else if (src.startsWith('<![CDATA[', p)) { const i = skipTo(']]>', p + 9); h.text(src.slice(p + 9, i)); p = i + 3; }
		else if (src.startsWith('<?', p)) p = skipTo('?>', p + 2) + 2;
		else if (src.startsWith('<!', p)) p = skipTo('>', p + 2) + 1;
		else if (src[p + 1] === '/') {
			const i = skipTo('>', p + 2);
			depth--;
			h.close(src.slice(p + 2, i).trim());
			p = i + 1;
		} else {
			const m = /<([^\s\/>]+)/y;
			m.lastIndex = p;
			const name = m.exec(src)?.[1];
			if (!name) throw new Error('bad XML tag');
			if (++tags > LIMITS.values) throw tooBig('XML has too many tags');
			const attrs = nil        ();
			p = attr.lastIndex = m.lastIndex;
			for (let a = attr.exec(src); a; a = attr.exec(src)) { attrs[a[1]] = decodeEntities(a[2] ?? a[3]); p = attr.lastIndex; }
			const i = skipTo('>', p);
			const selfClosing = src[i - 1] === '/';
			p = i + 1;
			h.open(name, attrs);
			if (selfClosing) h.empty(name);
			else if (++depth > LIMITS.depth + 8) throw tooBig('XML nested too deeply');
		}
	}
}

// XmlFormat.ConvertClassName
const XML_CLASS = new Map([['ScriptInstance', 'ServerScript'], ['LocalScript', 'ClientScript'], ['MeshPart', 'Mesh'], ['Backpack', 'Inventory'], ['Spotlight', 'SpotLight'], ['Signal', 'BindableEvent'], ['Decal', 'Image3D'], ['UIHorizontalLayout', 'UIHLayout'], ['UIVerticalLayout', 'UIVLayout'], ['Game', 'World']]);
const FIXED_NAMES = new Set(['Environment', 'Lighting', 'Players', 'ScriptService', 'Hidden', 'ServerHidden', 'PlayerDefaults', 'PlayerGUI']);

// MathUtils.FlipVector3 / FlipEuler and PolyFormat.MigrateAxis
function migrateAxis(prop        , v       )        {
	const n = v            ;
	if (Array.isArray(v) && v.length === 3) {
		if (prop === 'Position' || prop === 'LocalPosition' || prop === 'Velocity') return [0 - n[0], n[1], n[2]];
		if (prop === 'Rotation' || prop === 'LocalRotation' || prop === 'AngularVelocity') return [n[0], 0 - n[1], 0 - n[2]];
	} else if (Array.isArray(v) && v.length === 2) {
		if (prop === 'PositionRelative' || prop === 'PivotPoint') return [n[0], 1 - n[1]];
		if (prop === 'PositionOffset') return [n[0], 0 - n[1]];
	}
	return v;
}

function loadXml(ctx     , src        )                                 {
	                                                        
	const stack         = [];
	const skipped = [];
	let top              = null;
	let inProps = false, propName                = null, text                = null;
	let x = 0, y = 0, z = 0, w = 0;

	// XmlFormat ParseFloat/ParseInt: no exponents, anything odd becomes 0.
	const float = (s               )         => {
		if (s !== null && /^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(s)) return Math.fround(Number(s));
		warn(ctx, 'A number the engine cannot read was taken as 0');
		return 0;
	};
	const int = (s               )         => {
		const n = s !== null && /^[+-]?\d+$/.test(s) ? Number(s) : 0;
		return n >= -2147483648 && n <= 2147483647 ? n : 0;
	};
	const push = (cls        , name        )       => {
		const node = newNode(ctx, cls, name, '', stack.length);
		stack.push({ node, cls, named: name !== '' });
	};

	function setProp(item      , tag        )       {
		let value                   ;
		if (tag === 'string') value = text ?? '';
		else if (tag === 'boolean') value = text === 'true';
		else if (tag === 'int') value = int(text);
		else if (tag === 'float') value = float(text);
		else if (tag === 'vector2') { value = [x, y]; x = y = 0; }
		else if (tag === 'vector3') { value = [x, y, z]; x = y = z = 0; }
		else if (tag === 'quaternion') { value = [x, y, z, w]; x = y = z = 0; w = 1; }
		else if (tag === 'color') { value = [x, y, z, w]; x = y = z = w = 0; }
		else { warn(ctx, `Unsupported value type: <${tag.slice(0, 40)}>`); return; }

		let name = propName .charAt(0).toUpperCase() + propName .slice(1);
		if (name === 'Name') { item.node.name = String(value).slice(0, 500); item.named = true; return; }
		if (name === 'HideStuds') return;
		value = migrateAxis(name, tag === 'string' ? clean(ctx, value, 0) : value);
		if (name === 'Rotation' && tag === 'float') value = 0 - (value          );

		const cls = item.cls;
		if (cls === 'Part') {
			if (tag === 'int' && (name === 'Shape' || name === 'Material')) value = (name === 'Shape' ? XML_SHAPES : XML_MATERIALS)[value          ] ?? enumName(ctx, [], value, name);
			if (name === 'IsKinematic') name = 'Anchored';
			else if (name === 'Scale') name = 'Size';
			else if (name === 'Shape' && tag === 'string') value = 'Brick';
		}
		if (cls === 'Truss' && name === 'Shape' && tag === 'int') value = 'Truss';
		if (cls === 'Text3D' && tag === 'int') {
			// Legacy alignment flags.
			if (name === 'HorizontalAlignment') value = ({ 1: 'Left', 2: 'Center', 4: 'Right' }                          )[value          ] ?? value;
			else if (name === 'VerticalAlignment') value = ({ 256: 'Top', 512: 'Middle', 1024: 'Bottom' }                          )[value          ] ?? value;
		}
		if (cls === 'UILabel' || cls === 'UIButton') {
			if (name === 'JustifyText') name = 'HorizontalAlignment';
			else if (name === 'VerticalAlign') name = 'VerticalAlignment';
		}
		if (Object.keys(item.node.props).length >= LIMITS.props) throw tooBig('an instance has too many properties');
		item.node.props[name.slice(0, 100)] = value;
	}

	scanXml(src.replace(/^\ufeff/, ''), {
		open(name, attrs) {
			if (name === 'game' && !stack.length) push('World', 'World');
			else if (name === 'model' && !stack.length) push('Model', 'Model');
			else if (name === 'Item') push('', '');
			else if (name === 'Properties') inProps = true;
			const item = stack[stack.length - 1];
			if (!item) return;
			if (attrs.class !== undefined && name === 'Item') {
				const c = attrs.class.trim();
				item.cls = item.node.className = (XML_CLASS.get(c) ?? c).slice(0, 100);
			}
			if (attrs.name !== undefined && inProps) propName = attrs.name.trim();
		},
		text(t) { text = t.trim(); },
		empty() { /* the engine ignores self-closing value tags */ },
		close(name) {
			if (name === 'Item') {
				const item = stack.pop();
				const parent = stack[stack.length - 1];
				if (!item || !parent) throw new Error('unbalanced XML');
				if (!item.cls) { skipped.push(item.node); return; }
				if (FIXED_NAMES.has(item.cls)) { item.node.name = item.cls; item.named = true; }
				if (!item.named) { warn(ctx, `An unnamed ${item.cls} is skipped by the engine`); skipped.push(item.node); return; }
				checkNode(ctx, item.node);
				parent.node.children.push(item.node);
			} else if (name === 'Properties') inProps = false;
			else if (name === 'game' || name === 'model') { if (stack.length === 1) top = stack[0].node; }
			else if (inProps && propName && stack.length && stack[stack.length - 1].cls) {
				if (name === 'X' || name === 'R') x = float(text);
				else if (name === 'Y' || name === 'G') y = float(text);
				else if (name === 'Z' || name === 'B') z = float(text);
				else if (name === 'A') w = float(text);
				else { setProp(stack[stack.length - 1], name); propName = null; }
				text = null;
			}
		},
	});
	let root = top               ;
	if (!root) throw new Error('not a legacy Polytoria XML file');
	if (root.className === 'Model' && root.children.length === 1 && root.children[0].className === 'Model') root = root.children[0];
	return { root, assets: skipped };
}

export function parseWorld(bytes            )        {
	if (bytes.length > LIMITS.input) throw tooBig('file is too big');
	if (!bytes.length) throw new Error('file is empty');
	const ctx      = { nodes: 0, values: 0, warnings: new Map() };
	let out                                                ;
	const start = bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf ? 3 : 0;
	if (bytes[0] === 0x50 && bytes[1] === 0x4b) out = loadPacked(ctx, bytes);
	else if (bytes[0] === 0x28 && bytes[1] === 0xb5) out = { ...loadJson(ctx, readRoot(bytes), null), format: 'compressed (zstd)' };
	else if (bytes[start] === 0x3c) out = { ...loadXml(ctx, utf8(bytes)), format: 'legacy XML' };
	else if (bytes[start] === 0x7b) {
		if (start) warn(ctx, 'The engine would not open a JSON file that starts with a byte order mark');
		out = { ...loadJson(ctx, parseJson(utf8(bytes)), null), format: 'JSON' };
	} else throw new Error('not a Polytoria world or model file');
	return { ...out, warnings: [...ctx.warnings].map(([m, n]) => (n > 1 ? `${m} (x${n})` : m)) };
}
