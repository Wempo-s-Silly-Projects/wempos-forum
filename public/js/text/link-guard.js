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

// Watches for links to an address with letters from outside a to z. Only
// those can imitate another site, and the browser writes them as "xn--…".

const OTHER_LETTERS = /(?:^|\.)xn--/;

function outsideLink(event) {
  const link = event.target instanceof Element ? event.target.closest("a[href]") : null;
  const href = link?.getAttribute("href") ?? "";
  if (!/^https?:\/\//i.test(href) || !URL.canParse(href)) return null;
  const url = new URL(href);
  return url.host !== location.host && OTHER_LETTERS.test(url.hostname) ? { link, url } : null;
}

async function check({ link, url }) {
  const goOn = () => open(url.href, "_blank", "noopener,noreferrer");
  const { isSuspicious, warn } = await import("./link-warning.js");
  if (await isSuspicious(url.hostname)) warn(url.hostname, link, goOn);
  else goOn();
}

function onPress(event) {
  // 1 is the middle button, which opens a tab; 2 opens the browser's menu.
  if (event.type === "auxclick" && event.button !== 1) return;
  const found = outsideLink(event);
  if (!found) return;
  event.preventDefault();
  event.stopPropagation();
  check(found).catch((error) => console.error("The link wasn't opened:", error));
}

/** Before anyone else hears of the click. */
export function guardLinks() {
  for (const name of ["click", "auxclick"]) document.addEventListener(name, onPress, true);
}
