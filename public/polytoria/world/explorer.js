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

// Instance tree plus a property table. File data only ever reaches the page through textContent.
import { drawKind } from './layout.js';

const el = (tag, text) => {
	const e = document.createElement(tag);
	if (text !== undefined) e.textContent = text;
	return e;
};

// Rows a folder shows at a time; the last one brings the next ones.
const ROWS = 200;
const MAX_TEXT = 2000;
const shorten = (text) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text);

// standInNote: the page's translated copy for the grey stand-in line.
export function createExplorer(treeBox, propsBox, world, { onSelect, standInNote } = {}) {
	// What isn't part of the world itself comes after it.
	const top = world.assets?.length ? { name: 'world.poly', className: 'File', props: {}, children: [world.root, ...world.assets] } : world.root;
	const parents = new Map();
	const stack = [top];
	while (stack.length) {
		const node = stack.pop();
		for (const child of node.children) { parents.set(child, node); stack.push(child); }
	}
	const rows = new Map();
	let current = null;

	const showProps = (node) => {
		propsBox.replaceChildren();
		if (!node) return;
		propsBox.append(el('h3', `${node.name} (${node.className})`));
		const kind = drawKind(node);
		if (kind === 'box' || kind === 'flat') propsBox.append(el('p', standInNote || 'Shown as a grey stand-in: its mesh, image or text is not loaded.'));
		const table = el('table');
		for (const [key, value] of Object.entries(node.props)) {
			const row = el('tr');
			row.append(el('th', key), el('td', shorten(typeof value === 'string' ? value : JSON.stringify(value))));
			table.append(row);
		}
		propsBox.append(table);
	};

	// Children are built when a row is first opened, so big worlds stay fast.
	const build = (node) => {
		const item = el('li');
		const toggle = el('button', node.children.length ? '+' : ' ');
		toggle.type = 'button';
		toggle.className = 'toggle';
		const label = el('button', `${node.name} : ${node.className}`);
		label.type = 'button';
		label.className = 'label';
		const list = el('ul');
		list.hidden = true;
		const more = el('li');
		const moreButton = el('button');
		moreButton.type = 'button';
		moreButton.className = 'more';
		more.append(moreButton);
		let at = 0;
		const addRows = () => {
			for (const end = Math.min(at + ROWS, node.children.length); at < end; at++) {
				if (!rows.has(node.children[at])) list.append(build(node.children[at]));
			}
			const left = node.children.length - at;
			moreButton.textContent = `… +${left}`;
			if (left) list.append(more);
			else more.remove();
		};
		moreButton.addEventListener('click', addRows);
		// A row picked in the 3D view may not have had its turn yet.
		const show = (child) => { if (!rows.has(child)) more.before(build(child)); };
		const open = (to) => {
			if (!node.children.length) return;
			if (to && !list.firstChild) addRows();
			list.hidden = !to;
			toggle.textContent = to ? '-' : '+';
		};
		toggle.addEventListener('click', () => open(list.hidden));
		label.addEventListener('click', () => { select(node); onSelect?.(node); });
		item.append(toggle, label, list);
		rows.set(node, { label, open, show });
		return item;
	};

	const select = (node) => {
		current?.classList.remove('selected');
		current = null;
		if (node) {
			const path = [];
			for (let p = parents.get(node); p; p = parents.get(p)) path.unshift(p);
			for (const [i, p] of path.entries()) {
				rows.get(p).open(true);
				rows.get(p).show(path[i + 1] ?? node);
			}
			current = rows.get(node).label;
			current.classList.add('selected');
			current.scrollIntoView({ block: 'nearest' });
		}
		showProps(node);
	};

	const list = el('ul');
	list.append(build(top));
	treeBox.replaceChildren(list);
	rows.get(top).open(true);
	rows.get(world.root).open(true);
	showProps(null);
	return { select };
}
