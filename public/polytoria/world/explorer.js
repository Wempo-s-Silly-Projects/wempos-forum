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

// standInNote: the page's translated copy for the grey stand-in line.
export function createExplorer(treeBox, propsBox, world, { onSelect, standInNote } = {}) {
	const parents = new Map();
	const stack = [world.root];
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
			row.append(el('th', key), el('td', (typeof value === 'string' ? value : JSON.stringify(value)).slice(0, 2000)));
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
		const open = (to) => {
			if (!node.children.length) return;
			if (to && !list.firstChild) list.append(...node.children.map(build));
			list.hidden = !to;
			toggle.textContent = to ? '-' : '+';
		};
		toggle.addEventListener('click', () => open(list.hidden));
		label.addEventListener('click', () => { select(node); onSelect?.(node); });
		item.append(toggle, label, list);
		rows.set(node, { label, open });
		return item;
	};

	const select = (node) => {
		current?.classList.remove('selected');
		current = null;
		if (node) {
			const path = [];
			for (let p = parents.get(node); p; p = parents.get(p)) path.unshift(p);
			for (const p of path) rows.get(p).open(true);
			current = rows.get(node).label;
			current.classList.add('selected');
			current.scrollIntoView({ block: 'nearest' });
		}
		showProps(node);
	};

	const list = el('ul');
	list.append(build(world.root));
	treeBox.replaceChildren(list);
	rows.get(world.root).open(true);
	showProps(null);
	return { select };
}
