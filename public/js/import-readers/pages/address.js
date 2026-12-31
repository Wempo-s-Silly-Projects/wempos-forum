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

// Which address a saved page had. The programs that save pages rename files,
// change links and leave notes; this undoes and reads them.

const SCRIPT = "\\.(?:php\\d?|phtml|cgi|pl|aspx?|jsp|cfm|dll|exe)";
const ENDS_IN_SCRIPT = new RegExp(`${SCRIPT}$`, "i");
const SCRIPT_THEN_HTML = new RegExp(`(${SCRIPT})\\.html$`, "i");
const INDEX_FILE = /^index\.html?$/i;
const XENFORO_PAGE = /^page-\d+\.html$/i;
const HOST = /^(?:localhost|\d{1,3}(?:\.\d{1,3}){3}|(?:[a-z0-9_-]+\.)+([a-z]{2,}|xn--[a-z0-9-]+))(?:[:+_]\d{2,5})?$/i;
/** Folder names with a dot that are files or packed files, not hosts. */
const NOT_A_HOST = /^(?:html?|php|zip|tar|gz|tgz|warc|wacz|mht|mhtml|css|js|bak|old|orig)$/i;
const HEAD_CHARS = 65_536;
const NOTE_CHARS = 4096;
const SAVED_FROM = /<!--\s*saved from url=\(\d+\)(\S+)\s*-->/i;
const SINGLE_FILE = /<!--\s*Page saved with SingleFile\s+url:\s*(\S+)(?:\s+saved date:\s*([^\n]+))?/i;
const HTTRACK = /<!-- Mirrored from (\S+) by HTTrack Website Copier\/[^>]*?, (\w{3}, \d{1,2} \w{3} \d{4} [\d:]{8} GMT) -->/;
const WAYBACK = /^(?:https?:)?\/\/web\.archive\.org\/web\/(\d{4,14})(?:[a-z]{2}_)?\/(.+)$/i;
/** The same inside a link, also once a mirror made it relative. */
const WAYBACK_LINK = /^(?:(?:https?:)?\/\/web\.archive\.org)?(?:[^?#]*\/)?\d{4,14}(?:[a-z]{2}_)?\/((?:https?|ftp):\/.+|mailto:.+)$/i;
const TOOLBAR = ["<!-- BEGIN WAYBACK TOOLBAR INSERT -->", "<!-- END WAYBACK TOOLBAR INSERT -->"];
const WAYBACK_HEAD_END = "<!-- End Wayback Rewrite JS Include -->";
const LINK_ATTRIBUTE = /(\s(?:href|src|action|background|poster|data-src|data-url|data-href|data-original|data-lazy-src)\s*=\s*)("[^"]*"|'[^']*')/gi;

const amp = (s) => s.replace(/&(?:amp|#0*38|#x0*26);/gi, "&");

export function webAddress(text, base) {
  try {
    const url = new URL(text, base);
    return /^https?:$/.test(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

const unixTime = (text) => {
  const ms = Date.parse(text);
  return Number.isNaN(ms) ? null : Math.floor(ms / 1000);
};

/** "20180305104100" or the start of one -> unix seconds. */
function stampTime(stamp) {
  const full = stamp + "00000101000000".slice(stamp.length);
  return unixTime(full.replace(/^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/, "$1-$2-$3T$4:$5:$6Z"));
}

/** A Wayback Machine address -> the old one and when it was saved. */
export function unwrapWayback(url) {
  const m = WAYBACK.exec(url);
  if (!m) return null;
  const old = m[2].replace(/^(https?:)\/+/i, "$1//");
  return { url: webAddress(/^https?:/i.test(old) ? old : `http://${old}`), at: stampTime(m[1]) };
}

/** A path piece as it goes into an address. */
const pathPiece = (s) => s.replace(/%(?![\da-f]{2})/gi, "%25").replace(/#/g, "%23").replace(/\?/g, "%3F");

/** wget's file name -> the last part of the address, or null when there is
 *  nothing to undo. It keeps `?` (`@` on Windows) and adds .html. */
function undoName(name) {
  let mark = name.indexOf("?");
  if (mark < 0) {
    mark = name.indexOf("@");
    if (mark >= 0 && !ENDS_IN_SCRIPT.test(name.slice(0, mark)) && !name.includes("=", mark)) mark = -1;
  }
  if (mark >= 0) {
    const file = name.slice(0, mark);
    const query = name.slice(mark + 1).replace(/\.html$/i, "").replace(/%2F/gi, "/").replace(/#/g, "%23");
    return `${INDEX_FILE.test(file) ? "" : pathPiece(file)}?${query}`;
  }
  if (INDEX_FILE.test(name)) return "";
  if (XENFORO_PAGE.test(name)) return name.slice(0, -5);
  return SCRIPT_THEN_HTML.test(name) ? pathPiece(name.replace(SCRIPT_THEN_HTML, "$1")) : null;
}

/** "www.site.example/forum/viewtopic.php@t=1.html" -> its address, "" when no
 *  folder in the path is named after a host. */
export function addressFromPath(path) {
  const parts = path.replace(/\\/g, "/").split("/").filter((p) => p !== "" && p !== ".");
  const host = parts.findIndex((p, i) => i < parts.length - 1 && HOST.test(p) && !NOT_A_HOST.test(HOST.exec(p)[1] ?? ""));
  if (host < 0) return "";
  const scheme = /^https?$/i.test(parts[host - 1] ?? "") ? parts[host - 1] : "http";
  const name = parts[parts.length - 1];
  const folders = parts.slice(host + 1, -1).map((p) => `${pathPiece(p)}/`).join("");
  return webAddress(`${scheme}://${parts[host].replace(/[+_](\d+)$/, ":$1")}/${folders}${undoName(name) ?? pathPiece(name)}`);
}

function fileNameOf(piece) {
  try {
    return decodeURIComponent(piece);
  } catch {
    return piece.replace(/%3F/gi, "?").replace(/%25/g, "%");
  }
}

/** A link inside a mirrored page -> what it was. HTTrack keeps the query and
 *  puts four letters of its MD5 in the file name: viewtopic4d21.html?t=1. */
function undoLink(link, script) {
  if (link === "" || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(link)) return link;
  const hash = link.indexOf("#");
  const bare = hash < 0 ? link : link.slice(0, hash);
  const anchor = hash < 0 ? "" : link.slice(hash);
  const query = bare.indexOf("?");
  if (query >= 0) return script ? bare.slice(0, query).replace(/[\da-f]{4}\.html$/i, script) + bare.slice(query) + anchor : link;
  const slash = bare.lastIndexOf("/") + 1;
  const name = undoName(fileNameOf(bare.slice(slash)));
  return name === null ? link : `${bare.slice(0, slash) || (name === "" ? "./" : "")}${name}${anchor}`;
}

function mapLinks(html, change) {
  return html.replace(/<[a-z][^<]*/gi, (tag) => tag.replace(LINK_ATTRIBUTE, (whole, before, quoted) => {
    const old = amp(quoted.slice(1, -1));
    const now = change(old);
    return now === old ? whole : `${before}"${now.replace(/&/g, "&amp;").replace(/"/g, "&quot;")}"`;
  }));
}

function cutBetween(html, start, end) {
  const from = html.indexOf(start);
  const to = from < 0 ? -1 : html.indexOf(end, from);
  return to < 0 ? html : html.slice(0, from) + html.slice(to + end.length);
}

/** Takes out what the Wayback Machine puts into a page. */
function cleanWayback(html) {
  let out = cutBetween(html, ...TOOLBAR);
  const headEnd = out.indexOf(WAYBACK_HEAD_END);
  const head = headEnd < 0 ? -1 : out.search(/<head\b[^<>]*>/i);
  if (head >= 0 && head < headEnd) out = out.slice(0, out.indexOf(">", head) + 1) + out.slice(headEnd + WAYBACK_HEAD_END.length);
  return mapLinks(out, (link) => {
    const m = WAYBACK_LINK.exec(link);
    return m ? m[1].replace(/^(https?:|ftp:)\/+/i, "$1//") : link;
  });
}

function headTag(html, name, test) {
  const head = html.slice(0, HEAD_CHARS);
  for (const [tag] of head.matchAll(new RegExp(`<${name}\\b[^<>]*>`, "gi"))) {
    if (!test.test(tag)) continue;
    const href = /\shref\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(tag);
    const url = webAddress(amp(href?.[1] ?? href?.[2] ?? "").trim());
    if (url) return url;
  }
  return "";
}

/** The note a program left in the page: address, time, and for HTTrack the
 *  ending its file names lost. */
function savedNote(html) {
  const top = html.slice(0, NOTE_CHARS);
  const single = SINGLE_FILE.exec(top);
  if (single) return { url: webAddress(single[1]), at: single[2] ? unixTime(single[2].replace(/\(.*/, "")) : null };
  const from = html.indexOf("<!-- Mirrored from ");
  const track = from < 0 ? null : HTTRACK.exec(html.slice(from, from + NOTE_CHARS));
  if (track) {
    const url = webAddress(amp(/^https?:/i.test(track[1]) ? track[1] : `http://${track[1]}`));
    const script = new RegExp(`${SCRIPT}(?=$|[/?])`, "i").exec(url ? new URL(url).pathname : "")?.[0] ?? ".php";
    return { url, at: unixTime(track[2]), script };
  }
  const chrome = SAVED_FROM.exec(top);
  return { url: chrome ? webAddress(amp(chrome[1])) : "", at: null };
}

/** Address, time and cleaned text of a page. `url` and `at`: what the archive
 *  said about it. `path`: its place in a mirrored folder, null when the page
 *  isn't from one. */
export function placePage({ html, url, at, path }) {
  const note = path === null ? { url: "", at: null } : savedNote(html);
  let where = url || note.url;
  if (!where && path !== null) {
    const base = headTag(html, "base", /\shref/i);
    where = headTag(html, "link", /\srel\s*=\s*["']?[^"'>]*\bcanonical\b/i) || addressFromPath(path);
    if (!where && base) where = webAddress(undoName(path.slice(path.lastIndexOf("/") + 1)) ?? "", base);
  }
  let text = path === null ? html : mapLinks(html, (link) => undoLink(link, note.script));
  let when = note.at ?? at;
  const wayback = unwrapWayback(where);
  if (wayback) {
    where = wayback.url;
    when = wayback.at ?? when;
  }
  if (wayback || text.includes(TOOLBAR[0])) text = cleanWayback(text);
  return { url: where, html: text, at: when };
}
