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

// SVGKit's Lucide-filled icons (owner, 2026-12-18 "new buttons- straight to
// iconify"; 12-20 with ChatGPT: "we need to make more all at once"). SVGKit
// (src/client/icons.ts) stays the forum's icon system and API: components ask
// for an SVGKit name, never an Iconify id. This table says which Iconify icon
// fills each name. `pnpm icons` copies them from the pinned @iconify-json/<set>
// package into SVGKit's own folder (public/icons/svgkit/<name>.svg), writes the
// .svgkit-<name> mask rules, the REUSE entries and the catalogue + licence
// manifest (docs/svgkit-icons.md).
//
// New icon? Look in docs/svgkit-icons.md first, then add a row here and run
// `pnpm icons`. Lucide is the house source (24px grid, 2px rounded stroke,
// ISC); Tabler (MIT, same grid and stroke) only for a glyph Lucide lacks
// (`pnpm add -D -w --save-exact @iconify-json/tabler` first). No Font Awesome.
// Names are SVGKit's: lowercase-dashed, never one ICON_PATHS or
// VENDOR_ICON_NAMES already uses (tests/iconify-icons.test.ts checks).
//
// This file imports nothing: scripts/iconify-icons.ts reads it under Node.
export const ICONIFY_SETS = Object.freeze(["lucide", "tabler"]         );

// 148 icons, first batch 2026-12-20.
export const SVGKIT_SOURCES                                                             = Object.freeze({
  navigation: {
    "arrow-left": "lucide:arrow-left", "arrow-right": "lucide:arrow-right",
    "arrow-up": "lucide:arrow-up", "arrow-down": "lucide:arrow-down",
    "chevron-left": "lucide:chevron-left", "chevron-right": "lucide:chevron-right",
    "chevron-up": "lucide:chevron-up", "chevron-down": "lucide:chevron-down",
    "chevrons-left": "lucide:chevrons-left", "chevrons-right": "lucide:chevrons-right",
    "menu": "lucide:menu", "x": "lucide:x", "compass": "lucide:compass",
    "layout-grid": "lucide:layout-grid", "log-in": "lucide:log-in",
    "refresh-cw": "lucide:refresh-cw",
  },
  actions: {
    "plus": "lucide:plus", "minus": "lucide:minus", "check": "lucide:check",
    "circle-plus": "lucide:circle-plus", "save": "lucide:save", "download": "lucide:download",
    "upload": "lucide:upload", "share-2": "lucide:share-2", "send": "lucide:send",
    "funnel": "lucide:funnel", "arrow-up-down": "lucide:arrow-up-down",
    "settings": "lucide:settings", "undo-2": "lucide:undo-2", "redo-2": "lucide:redo-2",
    "clipboard": "lucide:clipboard", "clipboard-check": "lucide:clipboard-check",
    "scissors": "lucide:scissors", "archive": "lucide:archive",
    "archive-restore": "lucide:archive-restore", "maximize-2": "lucide:maximize-2",
    "minimize-2": "lucide:minimize-2",
  },
  communication: {
    "mail": "lucide:mail", "mail-open": "lucide:mail-open", "inbox": "lucide:inbox",
    "at-sign": "lucide:at-sign", "message-circle": "lucide:message-circle",
    "messages-square": "lucide:messages-square", "megaphone": "lucide:megaphone",
    "rss": "lucide:rss", "bell-ring": "lucide:bell-ring", "bell-plus": "lucide:bell-plus",
    "reply-all": "lucide:reply-all", "forward": "lucide:forward", "smile": "lucide:smile",
  },
  forum: {
    "hash": "lucide:hash", "folder": "lucide:folder", "folder-open": "lucide:folder-open",
    "file-text": "lucide:file-text", "newspaper": "lucide:newspaper", "star": "lucide:star",
    "heart": "lucide:heart", "award": "lucide:award", "crown": "lucide:crown",
    "sparkles": "lucide:sparkles", "flame": "lucide:flame", "trending-up": "lucide:trending-up",
    "calendar": "lucide:calendar", "clock": "lucide:clock", "history": "lucide:history",
    "bookmark-plus": "lucide:bookmark-plus",
  },
  moderation: {
    "shield-check": "lucide:shield-check", "shield-alert": "lucide:shield-alert",
    "shield-off": "lucide:shield-off", "gavel": "lucide:gavel", "ban": "lucide:ban",
    "flag-off": "lucide:flag-off", "triangle-alert": "lucide:triangle-alert",
    "octagon-alert": "lucide:octagon-alert", "circle-alert": "lucide:circle-alert",
    "user-x": "lucide:user-x", "user-check": "lucide:user-check", "scale": "lucide:scale",
    "hammer": "lucide:hammer", "badge-check": "lucide:badge-check",
  },
  accounts: {
    "user-plus": "lucide:user-plus", "user-minus": "lucide:user-minus",
    "user-round": "lucide:user-round", "users": "lucide:users", "user-cog": "lucide:user-cog",
    "key-round": "lucide:key-round", "fingerprint": "lucide:fingerprint", "cake": "lucide:cake",
    "shield-user": "lucide:shield-user", "smartphone": "lucide:smartphone",
  },
  media: {
    "camera": "lucide:camera", "video": "lucide:video", "film": "lucide:film",
    "music": "lucide:music", "mic": "lucide:mic", "play": "lucide:play", "pause": "lucide:pause",
    "volume-x": "lucide:volume-x", "image-plus": "lucide:image-plus",
    "cloud-upload": "lucide:cloud-upload",
  },
  formatting: {
    "underline": "lucide:underline", "heading-2": "lucide:heading-2",
    "heading-3": "lucide:heading-3", "list-ordered": "lucide:list-ordered",
    "list-checks": "lucide:list-checks", "align-left": "lucide:align-left",
    "align-center": "lucide:align-center", "align-right": "lucide:align-right",
    "table": "lucide:table", "code-xml": "lucide:code-xml", "highlighter": "lucide:highlighter",
    "type": "lucide:type",
  },
  status: {
    "circle-check": "lucide:circle-check", "circle-x": "lucide:circle-x",
    "circle-help": "lucide:circle-help", "info": "lucide:info",
    "loader-circle": "lucide:loader-circle", "wifi-off": "lucide:wifi-off",
    "cloud-off": "lucide:cloud-off", "zap": "lucide:zap", "activity": "lucide:activity",
    "hourglass": "lucide:hourglass",
  },
  admin: {
    "database": "lucide:database", "server": "lucide:server", "hard-drive": "lucide:hard-drive",
    "terminal": "lucide:terminal", "bug": "lucide:bug", "wrench": "lucide:wrench",
    "toggle-left": "lucide:toggle-left", "toggle-right": "lucide:toggle-right",
    "chart-line": "lucide:chart-line", "chart-pie": "lucide:chart-pie", "gauge": "lucide:gauge",
    "list-filter": "lucide:list-filter", "puzzle": "lucide:puzzle", "plug": "lucide:plug",
    "globe": "lucide:globe", "languages": "lucide:languages", "palette": "lucide:palette",
    "flask-conical": "lucide:flask-conical",
  },
  reactions: {
    "laugh": "lucide:laugh", "frown": "lucide:frown", "meh": "lucide:meh",
    "party-popper": "lucide:party-popper", "hand-heart": "lucide:hand-heart",
    "heart-crack": "lucide:heart-crack", "angry": "lucide:angry", "handshake": "lucide:handshake",
  },
});

export const SVGKIT_ICON_NAMES                    = Object.freeze(Object.values(SVGKIT_SOURCES).flatMap((group) => Object.keys(group)));

export const SVGKIT_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// "lucide:trash-2" -> { set: "lucide", name: "trash-2" }.
export const ICONIFY_ID = /^([a-z0-9]+(?:-[a-z0-9]+)*):([a-z0-9]+(?:-[a-z0-9]+)*)$/;

export function iconifyParts(id        )                                {
  const match = ICONIFY_ID.exec(id);
  if (!match?.[1] || !match[2]) throw new Error("Not an Iconify id: " + id); // i18n-ignore
  return { set: match[1], name: match[2] };
}
