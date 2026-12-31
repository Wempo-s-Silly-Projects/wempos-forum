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

// One bbPress post -> forum markup. WordPress stores what people typed: some
// HTML, with line ends that turn into breaks (wpautop). BBCode only means
// something when a BBCode plugin was on; a code that hides its text is cut
// out either way.
//
// Source: https://github.com/bbpress/bbPress src/includes/common/formatting.php,
// WordPress' wp-includes/formatting.php, and the class_bbpress2-bbcode.php of
// https://wordpress.org/plugins/bbpress-bbcode/, read 2026-12-31.
import { visibleHtml } from "./html-text.js";
import { addressesIn, htmlTree, withAddresses, withoutHideCodes } from "./html-tree.js";
import { imageType } from "./common.js";
import { renderTree } from "./markup.js";

/** The block editor's marks: they describe the text, they hide none. */
const EDITOR_MARKS = /<!-- ?(?:\/?wp:[^<>]*|more[^<>]*|nextpage ?)-->/g;
const UPLOADS = /\/(?:wp-content\/uploads|files)\//;
const CODE = /\[(\/?)([a-z]+|\*)(?:=("[^"[\]]*"|[^[\]]*)|\s[^[\]]*)?\]/gi;
const PLAIN = { b: "b", i: "i", s: "s", u: "u", code: "pre", spoiler: "", quote: "blockquote", center: "center", li: "li", ol: "ol", ul: "ul", list: "ul", table: "table", tr: "tr", td: "td", th: "th" };
const NO_LOOK = new Set(["color", "size", "font", "guest", "sub", "sup"]);

const quoted = (value) => value.replace(/^["']|["']$/g, "").replaceAll("&quot;", "").replace(/["<>]/g, "");

/** BBCode as the HTML the plugin made of it. */
function bbcodeToHtml(text) {
  return text
    .replace(/\[img[^[\]]*\]([^[\]<>"]{1,2000})\[\/img\]/gi, (_m, src) => `<img src="${src.trim()}">`)
    .replace(/\[(?:url|link)\]([^[\]<>"]{1,2000})\[\/(?:url|link)\]/gi, (_m, href) => `<a href="${href.trim()}">${href.trim()}</a>`)
    .replace(CODE, (typed, end, tag, value = "") => {
      const name = tag.toLowerCase();
      if (name === "*") return "<li>";
      if (NO_LOOK.has(name)) return "";
      if (name === "url" || name === "link") return end ? "</a>" : `<a href="${quoted(value)}">`;
      if (name === "spoiler") return end ? "</div>" : '<div class="spoiler">';
      if (name === "quote" && !end) return `<blockquote rel="${quoted(value)}">`;
      return PLAIN[name] ? `<${end}${PLAIN[name]}>` : typed;
    });
}

/** `base`: the old site, `codes`: which codes hide, `bbcode`: is a BBCode
 *  plugin on. `files` are the site's own pictures in the text. */
export function convertBbpressText(raw, { base, codes, bbcode = false }) {
  const page = visibleHtml(raw.replace(EDITOR_MARKS, ""));
  const shown = withoutHideCodes(page.text, codes);
  const hidden = [...page.hidden, ...shown.hidden];
  const files = new Map();
  const host = hostOf(base);
  const take = (src) => {
    const own = hostOf(src);
    if (own === null || own !== host || !UPLOADS.test(src)) return false;
    const path = src.split(/[?#]/)[0];
    const filename = path.slice(path.lastIndexOf("/") + 1);
    if (imageType("", filename) === null) return false;
    files.set(path, { id: path.slice(path.search(UPLOADS)), filename, size: 0, mime: "", url: src });
    return true;
  };
  const tree = withAddresses(htmlTree(bbcode ? bbcodeToHtml(shown.text) : shown.text, { newlines: true }), base, take);
  return { ...renderTree(tree), files: [...files.values()], hiddenParts: hidden.length, hiddenFiles: new Set(hidden.flatMap((part) => addressesIn(part, base))) };
}

/** The same forum with "www." and without is one forum. */
function hostOf(address) {
  try {
    return new URL(address).host.replace(/^www\./, "");
  } catch {
    return null;
  }
}
