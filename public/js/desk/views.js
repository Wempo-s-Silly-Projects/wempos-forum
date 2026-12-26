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

// A staff page made of several lists: a switch between them, and a heading
// with a line about each.
import { el } from "../core/dom.js";
import { t } from "../core/i18n.js";
import { muted } from "./parts.js";

/** views: [[id, text key], ...]. Anything else in the address opens the first. */
export const pickView = (views, asked) => (views.find(([id]) => id === asked) ?? views[0])[0];

export const viewSwitch = (path, views, active) => el("nav", { class: "desk-switch visits-window", "aria-label": t("desk.switch.label") },
  views.map(([id, label], index) => el("a", {
    class: id === active ? "button" : "button button-quiet", href: index === 0 ? path : `${path}?view=${id}`,
    "aria-current": id === active ? "page" : null, text: t(label),
  })));

export const deskPart = (label, lede, ...body) => el("section", { class: "desk-part" }, el("h2", { text: t(label) }), muted(t(lede)), ...body);
