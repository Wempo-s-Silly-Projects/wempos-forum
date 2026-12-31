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

// An old address, taken apart for the generic reader: which numbers it holds
// and what stands around them. "viewtopic.php?t=51&start=20" has the slots
// "viewtopic.php?t=" (51) and "viewtopic.php?start=" (20); "/topic/51-my-cat/"
// has "/topic/" (51), and its words are left out. Addresses with the same
// slots are the same kind of page.

/** Session ids and sort orders say nothing about which page it is. */
const NOISE = /^(?:s|sid|phpsessid|sess(?:ion)?(?:id)?|sq|token|hash|csrf\w*|highlight|hilit|sort\w*|order\w*|dir|asc|desc|view|style|styleid|lang|utm_\w+|nocache|_xf\w*|rnd|mobile)$/i;
/** Their value is a name, not a kind of page. */
const NAMED = /^(?:member|user|username|u|name|author|profile|q|query|search|keywords?|srch\w*|return|redirect\w*|ref|url|tag|subject|title)$/i;
const PLAIN = /^(?:t|f|p|b|m|u|s|c|topic|thread|post|msg|message|forum|board|user|member|profile|page|viewtopic|viewforum|viewthread|showtopic|showthread|showforum|showpost|discussion|conversation|category|cat|channel|section|entry|reply|comment|start|st|sp|index|id|article)$/i;

/** A slug's words out, its numbers and short marks kept: "51-my-cat.html" ->
 *  ["", 51, "-~.html"]. */
function split(piece) {
  const parts = piece.split(/(\d+)/);
  if (parts.length === 1) return parts;
  const words = parts.map((part, i) => (i % 2 ? [] : part.match(/\p{L}+/gu) ?? []));
  if (words.every((list) => list.every((word) => word.length <= 2 || PLAIN.test(word) || /^(?:html?|php\d?|aspx?|cgi|jsp)$/i.test(word)))) return parts;
  let m = /^(\d+)([-_.,:+ ].*)$/s.exec(piece); // 51-my-cat, 51-top-10-cats
  if (m) return ["", m[1], `${m[2][0]}~`];
  m = /^(\p{L}{1,12}?)([-_]?)(\d+)(?:([-_.,+ ]).*)?$/su.exec(piece); // t51-my-cat, topic-51
  if (m && (m[1].length <= 2 || PLAIN.test(m[1]))) return [m[1] + m[2], m[3], m[4] ? `${m[4]}~` : ""];
  m = /^.*([-_.,+ ])(?:(\p{L}{1,2}))?(\d+)(\.[a-z]{3,5})?$/su.exec(piece); // my-cat.51, my-cat-t51.html
  if (m) return [`~${m[1]}${m[2] ?? ""}`, m[3], m[4] ?? ""];
  return ["~"];
}

const clean = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

/** { shape, slots: [{ slot, value }], path, href, hash, local }, or null for
 *  mailto:, javascript: and what is no address at all. */
export function readAddress(href, base) {
  let url;
  let home;
  try { url = new URL(href, base || "http://saved.invalid/"); home = new URL(base || "http://saved.invalid/"); } catch { return null; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const bare = (host) => host.replace(/^www\./, "");
  const slots = [];
  let shape = "";
  const take = (piece) => {
    const parts = split(piece);
    parts.forEach((part, i) => {
      if (i % 2) { slots.push({ slot: shape, value: String(Number(part)) }); shape += "#"; } else shape += part;
    });
  };
  const walk = (pieces) => {
    pieces.forEach((piece, i) => {
      if (i > 0) shape += "/";
      const last = i === pieces.length - 1 || (i === pieces.length - 2 && pieces.at(-1) === "");
      if (!/\d/.test(piece) && last && i > 0 && piece.length > 2 && !piece.includes(".")) {
        slots.push({ slot: `${shape}~`, value: piece });
        shape += "~";
      } else take(piece);
    });
  };
  walk(clean(url.pathname).split("/"));
  if (url.search.length > 1) {
    const consts = [];
    const moving = [];
    // "read.php?21,301,page=2": some old software writes it that way.
    const search = url.search.slice(1).replace(/^([\d,]+),(?=[a-z])/i, "$1&");
    for (const pair of search.split(/[&;]/)) {
      if (pair === "") continue;
      const eq = pair.indexOf("=");
      const key = eq < 0 ? "" : clean(pair.slice(0, eq)).toLowerCase();
      const value = clean((eq < 0 ? pair : pair.slice(eq + 1)).replace(/\+/g, " "));
      if (value === "" || NOISE.test(key)) continue;
      if (/\d/.test(value) || value.includes("/")) moving.push([key, value]);
      else if (NAMED.test(key) || !/^[\w.-]{1,24}$/.test(value)) consts.push(`${key}=~`);
      else consts.push(`${key}=${value}`);
    }
    const path = shape + (consts.length > 0 ? `?${consts.sort().join("&")}` : "");
    const shapes = [];
    for (const [key, value] of moving.sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
      shape = `${path}?${key}${key && "="}`;
      const numbered = /^\d+$/.test(value) && /^(?:member|user|u|author|profile)$/.test(key);
      if (/^[0-9a-f]{16,}$/i.test(value) || (NAMED.test(key) && !numbered)) { shapes.push(`${key}=~`); continue; }
      walk(value.split("/"));
      shapes.push(shape.slice(path.length + 1));
    }
    shape = [path, ...shapes].join("&");
  }
  const query = url.search.replace(/([?&;])(?:s|sid|phpsessid|sq)=[^&;]*/gi, "$1").replace(/[?&;]+$/, "");
  return { shape, slots, path: `${clean(url.pathname)}${query}`, href: url.href, hash: url.hash.slice(1), local: bare(url.host) === bare(home.host) };
}
