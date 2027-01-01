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

import { el, heading } from "./dom.js";
import { t } from "./i18n.js";
import { pageModuleOn } from "./site.js";

// Say nothing about what somebody was looking for.
const NOISE = ["c", "posts", "users", "admin", "index", "html", "htm", "php"];
const MAX_WORDS = 5;
const MAX_CHARS = 60;

/** The words in an address, to search for. */
export function wordsInPath(pathname) {
  let path = pathname;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    // Not a proper address; the letters in it will do.
  }
  const words = path.split(/[^\p{L}\p{N}]+/u).filter((word) => word.length > 1 && !NOISE.includes(word.toLowerCase()));
  return words.slice(0, MAX_WORDS).join(" ").slice(0, MAX_CHARS).trim();
}

export function renderNotFoundPage({ main }) {
  const query = wordsInPath(location.pathname);
  main.append(
    el("p", { class: "not-found-code", "aria-hidden": "true", text: "404" }),
    heading({ icon: "compass", text: t("app.notFoundHeading") }),
    el("p", { class: "muted", text: t("app.notFoundBody") }),
    el("p", { class: "not-found-links" },
      el("a", { icon: "home", href: "/", text: t("app.notFoundHome") }),
      query && el("a", { icon: "magnifier", href: `${pageModuleOn("search") ? "/search" : "/"}?q=${encodeURIComponent(query)}`, text: t("app.notFoundSearch", { query }) })),
  );
}
