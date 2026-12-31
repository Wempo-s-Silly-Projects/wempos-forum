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

// SMF post text -> forum markup. SMF keeps a post as BBCode with the HTML
// already escaped: "<" is &lt;, a line break is <br />, two spaces are
// " &nbsp;", and a "[" that is no tag is &#91; (Subs-Post.php preparsecode,
// Subs.php parse_bbc, SMF 1.1 to 2.1.4, https://github.com/SimpleMachines/SMF,
// read 2026-12-31). So tags are read first and entities undone after, or
// "&#91;b]" in somebody's example would turn bold.
import { parseBbcode } from "./bbcode.js";
import { CustomCodes, withoutHidden } from "./hidden-text.js";
import { htmlToMarkup, visibleHtml } from "./html-text.js";
import { decodeEntities, renderTree, textOf } from "./markup.js";

const RAW_TAGS = new Set(["CODE", "PHP", "HTML", "NOBBC"]);
/** SMF's tags the shared parser doesn't know; all of them show their text. */
const SMF_TAGS = ["TT", "IURL", "FTP", "NOBBC", "ME", "TIME", "PRE", "MOVE", "GLOW", "SHADOW", "ACRONYM", "ABBR", "BDO", "LTR", "RTL", "ANCHOR",
  "BLACK", "BLUE", "RED", "GREEN", "WHITE", "FLOAT", "MEMBER"];
const RENAMED = { TT: "ICODE", IURL: "URL", FTP: "URL" };
const PLAYERS = new Set(["YOUTUBE", "FLASH"]);
/** Longer than any name with its link and date. */
const MAX_QUOTE_HEAD = 600;
const QUOTE = "[quote";

const CODES = new CustomCodes();
for (const tag of SMF_TAGS) CODES.set(tag, "text");

/** `change` for the text around [code] blocks; the blocks stay as they are. */
function outsideCode(text, change) {
  const plain = text.replace(/[A-Z]+/g, (m) => m.toLowerCase());
  let out = "";
  let at = 0;
  for (;;) {
    const open = plain.indexOf("[code", at);
    const end = open < 0 ? -1 : plain.indexOf("[/code]", open);
    if (end < 0) return out + change(text.slice(at));
    out += change(text.slice(at, open)) + text.slice(open, end);
    at = end;
  }
}

/** [quote author=Two Words link=topic=1.msg2#msg2 date=3] has a name with
 *  spaces and no quotes around it: put them there. */
function quoteHeads(text) {
  const plain = text.replace(/[A-Z]+/g, (m) => m.toLowerCase());
  let out = "";
  let at = 0;
  for (;;) {
    const open = plain.indexOf(`${QUOTE} author=`, at);
    if (open < 0) return out + text.slice(at);
    const from = open + QUOTE.length + " author=".length;
    const head = text.slice(from, from + MAX_QUOTE_HEAD);
    const end = head.indexOf("]");
    out += text.slice(at, from);
    at = from;
    if (end < 0) continue;
    const inside = head.slice(0, end);
    const cut = [" link=", " date="].map((key) => inside.lastIndexOf(key)).filter((i) => i >= 0);
    const name = inside.slice(0, Math.min(inside.length, ...cut));
    out += `"${name.replace(/&quot;|["[]/g, "").trim()}"${inside.slice(name.length)}`;
    at += end;
  }
}

const date = (seconds) => {
  const at = new Date(Number(seconds) * 1000);
  return Number.isNaN(at.getTime()) ? seconds : at.toISOString().slice(0, 16).replace("T", " ");
};

const plainText = (s) => decodeEntities(s).replaceAll("\u00a0", " ");
const unquoted = (s) => decodeEntities(s).replace(/^"([^"]*)"$/, "$1");

/** Entities undone, and SMF's tags as the ones the renderer knows. */
function inOurTags(nodes, parent, hidden) {
  return nodes.map((node) => {
    if (typeof node === "string") return plainText(node);
    const { tag } = node;
    const value = unquoted(node.value);
    if (tag === "HTML") {
      const page = visibleHtml(decodeEntities(textOf(node.children)));
      hidden.push(...page.hidden);
      return decodeEntities(htmlToMarkup(page.text));
    }
    const children = inOurTags(node.children, tag, hidden);
    if (tag === "ME") return { ...node, children: [`* ${value} `, ...children] };
    if (tag === "TIME") return date(textOf(children).trim());
    if (tag === "LI" && parent !== "LIST" && parent !== "LI") return { tag: "LIST", value: "", attrs: {}, children: [{ ...node, children }] };
    if (tag === "TT" && textOf(children).includes("\n")) return { ...node, children };
    const attrs = Object.fromEntries(Object.entries(node.attrs).map(([key, text]) => [key, unquoted(text)]));
    if (PLAYERS.has(tag) && /^\s*https?:\/\//i.test(textOf(children))) attrs.url = textOf(children).trim();
    return { ...node, tag: RENAMED[tag] ?? tag, value, attrs, children };
  });
}

/** The post the first quote answers: { post, topic? }. */
function quotedPost(nodes) {
  for (const node of nodes) {
    if (typeof node === "string" || node.tag !== "QUOTE") continue;
    const link = node.attrs.link ?? "";
    const post = /msg=?(\d{1,15})/.exec(link)?.[1];
    const topic = /topic=(\d{1,15})/.exec(link)?.[1];
    if (post !== undefined) return { post, ...(topic !== undefined ? { topic } : {}) };
  }
  return undefined;
}

/** Converts one SMF message. */
export function convertSmfText(body, { bbcode = true } = {}) {
  const lines = body.replace(/<br\s?\/?>/gi, "\n").replace(/\r\n?/g, "\n");
  if (!bbcode) return { text: plainText(lines).trim(), remoteImages: [], embeds: [], hiddenParts: 0, hiddenFiles: new Set() };
  const text = outsideCode(lines, (s) => quoteHeads(s.replace(/\[(?:br|hr)(?: \/)?\]/gi, "\n")));
  const { tree, count, files } = withoutHidden(parseBbcode(text, { codes: CODES, raw: RAW_TAGS }), CODES);
  const hidden = [];
  const nodes = inOurTags(tree, "", hidden);
  const quoted = quotedPost(nodes);
  return { ...renderTree(nodes), hiddenParts: count + hidden.length, hiddenFiles: files, ...(quoted ? { quoted } : {}) };
}
