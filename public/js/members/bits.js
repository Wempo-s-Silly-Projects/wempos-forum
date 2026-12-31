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

// Small things more than one of the member pages needs.
import { t, currentLocale, currentZone } from "../core/i18n.js";
import { el } from "../core/dom.js";
import { maskSpoilers } from "../shared/markdown-core.js";

const EXCERPT_CHARS = 120;

/** "December 26, 2026", or "" for a date that isn't one. */
export function longDate(when) {
  const time = when ? new Date(when).getTime() : NaN;
  return Number.isNaN(time) ? "" : new Intl.DateTimeFormat(currentLocale(), { year: "numeric", month: "long", day: "numeric", timeZone: currentZone() }).format(time);
}

/** The start of a post on one line, spoilers covered. */
export function excerpt(body) {
  const line = maskSpoilers(body).replace(/\s+/g, " ").trim();
  return line.length > EXCERPT_CHARS ? `${line.slice(0, EXCERPT_CHARS)}…` : line;
}

/** A link to a post with its first words, and the day it's from. */
export const postLink = ({ id, body, createdAt }, name) => [
  el("a", { class: name, href: `/posts/${Number(id)}`, "data-app-link": "", text: excerpt(body) || t("profile.threadUntitled") }),
  el("time", { class: "recent-thread-time", datetime: createdAt, text: longDate(createdAt) }),
];

export const actionButton = (action, text, name, data = {}) => el("button", { type: "button", class: name, data: { action, ...data }, text });
