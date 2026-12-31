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

// One Vanilla post -> forum markup. Every post says in which format it was
// written, and Vanilla has had many:
//   Html, Wysiwyg  HTML
//   BBCode         [b] and friends, quotes as [quote="Sam;c-34"]
//   Markdown       MarkdownExtra, with ">!" lines for spoilers
//   Text, TextEx   as typed
//   Rich           Quill: a JSON list of {insert, attributes}
//   Rich2          a JSON tree of {type, children} and {text, bold}
//
// Source: library/Vanilla/Formatting (Quill/, Rich2/), library/core/
// class.bbcode.php, class.markdownvanilla.php and class.vanillahtmlformatter.php
// of the last open Vanilla, https://github.com/prosembler/vanilla (a copy; the
// maker's own repository is closed now), read 2026-12-31.
import { parseBbcode } from "./bbcode.js";
import { convertDiscourseRaw } from "./discourse-markup.js";
import { withoutHidden } from "./hidden-text.js";
import { visibleHtml } from "./html-text.js";
import { addressesIn, fullAddress, htmlText, htmlTree, withAddresses, withoutHideCodes } from "./html-tree.js";
import { renderTree } from "./markup.js";

const MAX_DEPTH = 60;
const MARK = "\u0004";
const UPLOADS = "/uploads/";
/** Vanilla's own hosting kept uploads here. */
const CLOUD_HOST = /(?:^|\.)(?:v-cdn\.net|vanillacdn\.com|vanillaforums\.com|vanillacommunities\.com)$/i;
/** Formats where a line end is only a space. */
const PAGE_FORMATS = new Set(["wysiwyg", "raw", "rawhtml", "display"]);
const FILE_NAME = /[^/?#]*(?=[?#]|$)/;

const node = (tag, children = [], attrs = {}, value = "") => ({ tag, value, attrs, children });
const textValue = (value) => (typeof value === "string" ? value : typeof value === "number" ? String(value) : "");
const isObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

/** "/uploads/2019/a.png" of an address on the old site, or null. */
export function uploadPath(address, base) {
  const at = address.indexOf(UPLOADS);
  if (at < 0) return null;
  const path = address.slice(at).split(/[?#]/)[0];
  if (!/^(?:https?:)?\/\//i.test(address)) return path;
  try {
    const { host } = new URL(address.startsWith("//") ? `https:${address}` : address);
    return CLOUD_HOST.test(host) || (base !== undefined && host === new URL(base).host) ? path : null;
  } catch {
    return null;
  }
}

/** The comment a quote link points at: /discussion/comment/34#Comment_34. */
const linkedComment = (link) => /\/discussion\/comment\/(\d+)/.exec(link ?? "")?.[1];

class Post {
  files = new Map();
  replyTo;
  hidden = [];
  hiddenFiles = new Set();
  base;
  codes;
  constructor({ base, codes }) {
    this.base = base;
    this.codes = codes;
  }

  /** A file of the forum's own: attached once, however often it shows. */
  take(address, about = {}) {
    const path = uploadPath(address, this.base);
    if (path === null) return false;
    const filename = about.name || FILE_NAME.exec(path.split("/").pop())[0];
    if (!this.files.has(path)) {
      const url = /^https?:/i.test(address) ? address : address.startsWith("//") ? `https:${address}` : this.base === undefined ? undefined : this.base + path;
      this.files.set(path, { id: path, filename, size: about.size ?? 0, mime: about.type ?? "", url });
    }
    return true;
  }

  cut(parts) {
    for (const part of parts) {
      this.hidden.push(part);
      for (const name of addressesIn(part, this.base)) this.hiddenFiles.add(name);
    }
  }

  html(raw, newlines) {
    const typed = raw.replace(/\[(\/?)spoiler\]/gi, (_m, end) => (end ? "</div>" : '<div class="Spoiler">'));
    const page = visibleHtml(typed);
    const shown = withoutHideCodes(page.text, this.codes);
    this.cut([...page.hidden, ...shown.hidden]);
    const tree = htmlTree(shown.text, { newlines });
    this.replyTo = linkedComment(tree.find((el) => el.tag === "QUOTE")?.attrs.link);
    // Without the old address a picture of the forum's own still counts as one.
    return withAddresses(this.ownFirst(tree), this.base, (src) => this.take(src));
  }

  ownFirst(nodes, quoted = false) {
    return nodes.flatMap((el) => {
      if (typeof el === "string") return [el];
      if (!quoted && el.tag === "IMG" && this.base === undefined && this.take(el.attrs.src)) return [];
      return [{ ...el, children: this.ownFirst(el.children, quoted || el.tag === "QUOTE") }];
    });
  }

  bbcode(raw) {
    const { tree, count, files } = withoutHidden(parseBbcode(raw.replace(/\r\n?/g, "\n"), { codes: this.codes }), this.codes);
    for (let i = 0; i < count; i += 1) this.hidden.push("");
    for (const name of files) for (const known of [name, fullAddress(name, this.base)]) if (known) this.hiddenFiles.add(known);
    const walk = (nodes) => nodes.map((el) => {
      if (typeof el === "string") return htmlText(el);
      if (el.tag === "IMG") return node("IMG", [], { src: htmlText(el.children.join("") || el.value).trim(), alt: "" });
      if (el.tag !== "QUOTE") return { ...el, children: ["CODE", "ICODE", "PHP", "HTML", "PLAIN"].includes(el.tag) ? el.children : walk(el.children) };
      const parts = el.value.split(";");
      const link = parts.length > 1 ? parts.pop().trim() : textValue(el.attrs.url);
      const target = /^(?:c-)?(\d+)$/i.exec(link)?.[1] ?? linkedComment(link);
      this.replyTo ??= target;
      return { ...el, value: htmlText(parts.join(";")), attrs: el.attrs.name ? { author: htmlText(el.attrs.name) } : {}, children: walk(el.children) };
    });
    return withAddresses(this.ownFirst(walk(tree)), this.base, (src) => this.take(src));
  }

  /** What Discourse and MarkdownExtra share is all that people use. */
  markdown(raw) {
    const shown = withoutHideCodes(raw.replace(/\r\n?/g, "\n").replaceAll(MARK, ""), this.codes);
    this.cut(shown.hidden);
    const lines = [];
    let inSpoiler = false;
    for (const line of shown.text.split("\n")) {
      const spoiler = /^ *>! ?(.*)$/.exec(line);
      if (spoiler && !inSpoiler) lines.push("[spoiler]");
      // A quoted ">" or an empty line ends it, as in Vanilla's own.
      if (!spoiler && inSpoiler) lines.push("[/spoiler]");
      inSpoiler = spoiler !== null;
      lines.push(spoiler ? spoiler[1] : line);
    }
    if (inSpoiler) lines.push("[/spoiler]");
    // Another site's /uploads/ must not pass for this forum's.
    const marked = lines.join("\n").replace(/(?:https?:)?\/\/[^\s<>()"'\]]+/gi, (url) => (uploadPath(url, this.base) === null ? url.replaceAll(UPLOADS, `/${MARK}uploads/`) : url));
    const out = convertDiscourseRaw(marked);
    for (const { url, label } of out.uploads) if (url) this.take(url, { name: /\.\w{2,5}$/.test(label) ? label : "" });
    for (let i = 0; i < out.hiddenParts; i += 1) this.hidden.push("");
    const back = (s) => s.replaceAll(MARK, "");
    this.replyTo = linkedComment(/^> .*$/m.exec(raw)?.[0]);
    return { text: back(out.text), remoteImages: out.remoteImages.map(back), embeds: [] };
  }

  /** A card in a rich post: a picture, a file, a quote or a page. */
  embed(data, depth) {
    if (!isObject(data)) return [];
    const kind = textValue(data.embedType) || textValue(data.type);
    const inside = isObject(data.attributes) ? data.attributes : {};
    const url = textValue(data.url);
    if (kind === "quote") return [this.quote({ ...inside, ...data }, depth)];
    const own = kind === "image" || kind === "file";
    const about = { name: textValue(data.name) || textValue(inside.name), size: Number(data.size ?? inside.size) || 0, type: textValue(data.type).includes("/") ? textValue(data.type) : "" };
    if (own && depth > 0) return [kind === "image" ? "(image)" : about.name];
    if (own && this.take(url, about)) return [];
    if (kind === "image") return [node("IMG", [], { src: fullAddress(url, this.base) })];
    if (url === "") return [textValue(data.name)];
    // A plain link needs no line in the report: it still works.
    return kind === "link" || kind === "file" || depth > 0 ? ["\n", node("URL", [], { url }), "\n"] : [node("MEDIA", [], { url }, "embed")];
  }

  quote(data, depth) {
    const comment = textValue(data.commentID) || (data.recordType === "comment" ? textValue(data.recordID) : "");
    if (depth === 0 && comment !== "") this.replyTo ??= comment;
    const user = isObject(data.insertUser) ? data.insertUser : {};
    const raw = typeof data.bodyRaw === "string" ? data.bodyRaw : JSON.stringify(data.bodyRaw ?? "");
    const children = depth >= 3 ? [] : this.quoted(raw, textValue(data.format), depth + 1);
    return node("QUOTE", children, { author: textValue(user.name) });
  }

  quoted(raw, format, depth) {
    const name = format.toLowerCase();
    if (name === "rich") return this.quill(raw, depth);
    if (name === "rich2") return this.slate(raw, depth);
    // Files and answers of the quoted post are not this post's.
    const inner = new Post({ base: this.base, codes: this.codes }).convert(raw, format);
    return [inner.text];
  }

  quill(raw, depth = 0) {
    const ops = jsonList(raw);
    if (ops === null) return this.unreadable(raw);
    const lines = [];
    let line = [];
    const end = (kind = "text", more = {}) => {
      lines.push({ kind, nodes: line, ...more });
      line = [];
    };
    for (const op of ops) {
      if (!isObject(op)) continue;
      const looks = isObject(op.attributes) ? op.attributes : {};
      if (typeof op.insert === "string") {
        op.insert.split("\n").forEach((part, i) => {
          if (i > 0) end(...lineKind(looks));
          if (part !== "") line.push(styled(part, looks));
        });
      } else if (isObject(op.insert)) {
        const { mention, emoji } = op.insert;
        if (mention) line.push(`@${textValue(mention.name)}`);
        else if (emoji) line.push(textValue(emoji.emojiChar));
        else {
          const card = op.insert["embed-external"];
          if (!isObject(card)) continue;
          if (line.length > 0) end();
          line = this.embed(isObject(card.data) ? card.data : card, depth);
          end("card");
        }
      }
    }
    if (line.length > 0) end();
    return groupLines(lines);
  }

  slate(raw, depth = 0) {
    const nodes = jsonList(raw);
    if (nodes === null) return this.unreadable(raw);
    return nodes.flatMap((child) => this.slateNode(child, depth, 0));
  }

  slateNode(el, quoteDepth, level) {
    if (!isObject(el) || level > MAX_DEPTH) return [];
    if (typeof el.text === "string") return el.text === "" ? [] : [styled(el.text, { ...el, strike: el.strikethrough })];
    const inner = (Array.isArray(el.children) ? el.children : []).flatMap((child) => this.slateNode(child, quoteDepth, level + 1));
    const type = textValue(el.type);
    const heading = /^h([1-6])$/.exec(type);
    if (heading) return [node("HEADING", inner, {}, heading[1])];
    switch (type) {
      case "p": case "blockquote-line": case "spoiler-line": case "code_line": case "caption": return [...inner, "\n"];
      case "a": return [node("URL", inner, { url: fullAddress(textValue(el.url), this.base) })];
      case "blockquote": return [node("QUOTE", inner)];
      case "spoiler": return ["\n", node("SPOILER", inner), "\n"];
      case "ul": case "ol": return [node("LIST", inner.filter((child) => child.tag === "LI"), {}, type === "ol" ? "1" : "")];
      case "li": return [node("LI", inner)];
      case "code_block": return [node("CODE", inner)];
      case "table": return [...inner.filter((child) => child.tag !== "TR"), node("TABLE", inner.filter((child) => child.tag === "TR"))];
      case "tr": return [node("TR", inner)];
      case "td": case "th": return [node("TD", inner)];
      case "@": return [`@${textValue(el.name)}`];
      case "legacy_emoji_image": return [textValue(el.attributes?.alt)];
      case "rich_embed_card": case "rich_embed_inline":
        if (el.error !== undefined) return [];
        return this.embed(isObject(el.embedData) ? el.embedData : { embedType: "link", url: textValue(el.dataSourceUrl) || textValue(el.url) }, quoteDepth);
      default: return inner;
    }
  }

  /** The old page showed only an error for these. */
  unreadable(raw) {
    if (raw.trim() !== "") this.hidden.push("");
    return [];
  }

  convert(raw, format) {
    const name = format.toLowerCase();
    let out;
    if (name === "markdown") out = this.markdown(raw);
    else if (name === "text" || name === "textex") out = { text: raw.replace(/\r\n?/g, "\n").trim(), remoteImages: [], embeds: [] };
    else if (name === "rich") out = renderTree(this.quill(raw));
    else if (name === "rich2") out = renderTree(this.slate(raw));
    else if (name === "bbcode" || (!["", "html"].includes(name) && !PAGE_FORMATS.has(name) && !/<[a-z]/i.test(raw))) out = renderTree(this.bbcode(raw));
    else out = renderTree(this.html(raw, !PAGE_FORMATS.has(name)));
    return { ...out, hiddenParts: this.hidden.length, hiddenFiles: this.hiddenFiles, files: [...this.files.values()], ...(this.replyTo !== undefined ? { replyTo: this.replyTo } : {}) };
  }
}

function jsonList(raw) {
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : null;
  } catch {
    return null;
  }
}

function styled(text, looks) {
  let out = text;
  if (looks.code || looks.codeInline) out = node("ICODE", [out]);
  if (looks.strike) out = node("S", [out]);
  if (looks.italic) out = node("I", [out]);
  if (looks.bold) out = node("B", [out]);
  const link = textValue(looks.link);
  return link === "" ? out : node("URL", [out], { url: link });
}

/** What Quill says about a line, it says on the line's end. */
function lineKind(looks) {
  if (looks["spoiler-line"]) return ["spoiler"];
  if (looks["blockquote-line"]) return ["quote"];
  if (looks.codeBlock || looks["code-block"]) return ["code"];
  if (looks.list) {
    const type = isObject(looks.list) ? looks.list : { type: looks.list, depth: looks.indent };
    return ["list", { ordered: type.type === "ordered", depth: Math.min(MAX_DEPTH, Math.max(0, Number(type.depth) || 0)) }];
  }
  if (looks.header) return ["heading", { level: String(Number(isObject(looks.header) ? looks.header.level : looks.header) || 2) }];
  return ["text"];
}

const GROUPS = { spoiler: "SPOILER", quote: "QUOTE", code: "CODE" };

function groupLines(lines) {
  const out = [];
  for (let i = 0; i < lines.length; i += 1) {
    const { kind, nodes, level } = lines[i];
    if (kind === "heading") out.push(node("HEADING", nodes, {}, level));
    else if (kind === "card") out.push(...nodes, "\n");
    else if (kind === "text") out.push(...nodes, "\n");
    else {
      let to = i;
      while (lines[to + 1]?.kind === kind) to += 1;
      const group = lines.slice(i, to + 1);
      i = to;
      if (kind === "list") out.push(...listOf(group));
      else out.push("\n", node(GROUPS[kind], group.flatMap((line, n) => (n > 0 ? ["\n", ...line.nodes] : line.nodes))), "\n");
    }
  }
  return out;
}

/** Lines with a depth -> lists in lists. */
function listOf(lines) {
  const root = node("LI");
  const stack = [{ depth: -1, item: root, list: null }];
  for (const line of lines) {
    while (stack.at(-1).depth > line.depth) stack.pop();
    let list = stack.at(-1).depth === line.depth ? stack.pop().list : null;
    const value = line.ordered ? "1" : "";
    if (list === null || list.value !== value) {
      list = node("LIST", [], {}, value);
      stack.at(-1).item.children.push(list);
    }
    const item = node("LI", [...line.nodes]);
    list.children.push(item);
    stack.push({ depth: line.depth, item, list });
  }
  return root.children;
}

/** `base`: the old site's address, `codes`: which codes hide their text. */
export const convertVanillaText = (raw, format, options) => new Post(options).convert(raw, format);
