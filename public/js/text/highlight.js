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

// Colours in code blocks, by Prism. prism.js is our own build with every
// language we want in it; the terminal plugin comes from the CDN.
import { vendorScript } from "../core/vendor.js";

const languageOf = (code) => /(?:^|\s)language-([\w-]+)/.exec(code.className)?.[1] ?? "";

/** Prism would go looking for a language it doesn't have, at an address we don't have. "diff-js" needs both. */
export function prismKnows(languages, name) {
  return name.split(/^(diff)-/).filter(Boolean).every((one) => Object.hasOwn(languages, one) && typeof languages[one] === "object");
}

export async function colour(blocks) {
  // Otherwise it colours the whole page by itself as soon as it's there.
  globalThis.Prism ??= { manual: true };
  const Prism = await vendorScript("Prism", "prism.js");
  if (blocks.some((code) => code.closest("pre.command-line"))) {
    // Without the plugin it's still coloured, only without the "$"s.
    await vendorScript("Prism", "prism-command-line.min.js").catch((error) => console.warn("Skipped:", error));
  }
  for (const code of blocks) if (prismKnows(Prism.languages, languageOf(code))) Prism.highlightElement(code);
}
