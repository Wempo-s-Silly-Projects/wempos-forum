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

// Which Iconify icon fills each icon name (public/js/core/icons.js, `icon()`).
// New icon? Look in docs/svgkit-icons.md first, then add it here and run
// `pnpm icons`, which copies it into the forum. Lucide is the house source
// (24px grid, 2px rounded stroke, ISC); Tabler (MIT, same grid and stroke) only
// for a glyph Lucide lacks, as { name: "tabler:its-name" }
// (`pnpm add -D -w --save-exact @iconify-json/tabler` first). No Font Awesome.

export const ICONIFY_SETS = Object.freeze(["lucide", "tabler"]);

/** Names that are the same here and at Lucide. */
const lucide = (names) => Object.fromEntries(names.trim().split(/\s+/).map((name) => [name, `lucide:${name}`]));

export const SVGKIT_SOURCES = Object.freeze({
  navigation: lucide(`
    arrow-left arrow-right arrow-up arrow-down chevron-left chevron-right chevron-up chevron-down
    chevrons-left chevrons-right menu x compass layout-grid log-in refresh-cw
  `),
  actions: lucide(`
    plus minus check circle-plus save download upload share-2 send funnel arrow-up-down settings undo-2
    redo-2 clipboard clipboard-check scissors archive archive-restore maximize-2 minimize-2
  `),
  communication: lucide(`
    mail mail-open inbox at-sign message-circle messages-square megaphone rss bell-ring bell-plus
    reply-all forward smile
  `),
  forum: lucide(`
    hash folder folder-open file-text newspaper star heart award crown sparkles flame trending-up
    calendar clock history bookmark-plus
  `),
  moderation: lucide(`
    shield-check shield-alert shield-off gavel ban flag-off triangle-alert octagon-alert circle-alert
    user-x user-check scale hammer badge-check
  `),
  accounts: lucide(`user-plus user-minus user-round users user-cog key-round fingerprint cake shield-user smartphone`),
  media: lucide(`camera video film music mic play pause volume-x image-plus cloud-upload`),
  formatting: lucide(`
    underline heading-2 heading-3 list-ordered list-checks align-left align-center align-right table
    code-xml highlighter type
  `),
  status: lucide(`circle-check circle-x circle-help info loader-circle wifi-off cloud-off zap activity hourglass`),
  admin: lucide(`
    database server hard-drive terminal bug wrench toggle-left toggle-right chart-line chart-pie gauge
    list-filter puzzle plug globe languages palette flask-conical
  `),
  reactions: lucide(`laugh frown meh party-popper hand-heart heart-crack angry handshake`),
});

const NAME = "[a-z0-9]+(?:-[a-z0-9]+)*";
export const SVGKIT_NAME = new RegExp(`^${NAME}$`);
const ICONIFY_ID = new RegExp(`^(${NAME}):(${NAME})$`);

/** "lucide:trash-2" as { set: "lucide", name: "trash-2" }. */
export function iconifyParts(id) {
  const [, set, name] = ICONIFY_ID.exec(id) ?? [];
  if (!name) throw new Error(`Not an Iconify id: ${id}`);
  return { set, name };
}
