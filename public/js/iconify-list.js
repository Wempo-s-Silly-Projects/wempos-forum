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

// Iconify icons for buttons (owner, 2026-12-18: "new buttons- straight to
// iconify"). Every NEW button icon is an Iconify id ("set:name") added here,
// then `pnpm icons` copies it from the pinned @iconify-json/<set> package to
// /icons/iconify/<set>/<name>.svg and writes its CSS mask rule and REUSE
// entry. Don't hand-draw paths into ICON_PATHS or copy files into
// /icons/lucide/ any more: tests/iconify-icons.test.ts freezes those lists.
//
// Browse names at https://icon-sets.iconify.design/lucide/. Lucide is the
// house set (one 24px grid, 2px rounded stroke, ISC); Tabler (MIT, same grid
// and stroke) is the only fallback, for a glyph Lucide doesn't have. To use
// it, `pnpm add -D -w --save-exact @iconify-json/tabler` first.
// No Font Awesome in the forum (owner rule).
//
// This file imports nothing: scripts/iconify-icons.ts reads it under Node.
export const ICONIFY_SETS = Object.freeze(["lucide", "tabler"]         );

export const ICONIFY_ICONS                    = Object.freeze([
]);

// "lucide:trash-2" -> "lucide--trash-2": the CSS class suffix and the
// file-name pair. Names are [a-z0-9-] in both supported sets.
export const ICONIFY_ID = /^([a-z0-9]+(?:-[a-z0-9]+)*):([a-z0-9]+(?:-[a-z0-9]+)*)$/;

export function iconifyParts(id        )                                {
  const match = ICONIFY_ID.exec(id);
  if (!match?.[1] || !match[2]) throw new Error("Not an Iconify id: " + id); // i18n-ignore
  return { set: match[1], name: match[2] };
}
