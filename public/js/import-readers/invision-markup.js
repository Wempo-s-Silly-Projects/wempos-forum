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

// Invision post text -> forum markup. Three kinds of post are read here:
//   2.x    HTML, with quotes and code marked by comments:
//          <!--quoteo(post=12:date=1:name=Bob)--> ... <!--QuoteEEnd-->
//   3.x    HTML with BBCode in it: [quote name='Bob' post='12']
//   4, 5   HTML only: <blockquote data-ipsquote-username="Bob">, spoilers,
//          <iframe data-embedcontent>; a "[b]" there is just text
// The HTML becomes BBCode first, as a 3.x quote can start in one paragraph
// and end in another. Then the shared parser and renderer take over.
//
// Invision is no public source. The formats come from open converters (all
// read 2026-12-31): OpenImporter's IPB3_4_Importer.php
// (https://github.com/OpenImporter/openimporter), WoltLab's IPB3xExporter and
// IPB4xExporter (https://github.com/WoltLab/com.woltlab.wcf.exporter) and
// Discourse's ipboard.rb (https://github.com/discourse/discourse).
import { parseBbcode } from "./bbcode.js";
import { CustomCodes, withoutHidden } from "./hidden-text.js";
import { readTag, visibleHtml } from "./html-text.js";
import { decodeEntities, renderTree, textOf } from "./markup.js";

/** Stand for a typed "[" and "]" while our own tags are being read. */
const OPEN = "\u0004";
const CLOSE = "\u0005";
/** Where Invision 4 and 5 leave a place for the site's own addresses. */
const BASE_MARK = /<___base_url___>|%3C___base_url___%3E/gi;
const ATTACHMENT_MARK = /<fileStore\.core_Attachment>|%3CfileStore\.core_Attachment%3E/i;
const EMOTICON_SRC = /style_emoticons|<fileStore\.core_Emoticons>|%3CfileStore\.core_Emoticons%3E|<#EMO_DIR#>|\/emoticons\//i;

/** Boxes around a quote, a spoiler or code that only name it. */
const LABELS = /(?:^|\s)(?:ipsQuote_citation|ipsSpoiler_header|quotetop|codetop|sqltop|htmltop|xmltop|citation|bbc_spoiler_show|ipsRichTextBox__title)(?:\s|$)/;
const LABEL_TAGS = new Set(["summary", "cite", "script", "style"]);
/** Kept from whoever may not see it. */
const HIDDEN_BOX = /(?:^|\s)ipsHide(?:\s|$)/;
const QUOTE_CLASS = /(?:^|\s)(?:ipsQuote|ipsBlockquote|quotemain)(?:\s|$)/;
const SPOILER_CLASS = /(?:^|\s)(?:ipsSpoiler|ipsStyle_spoiler|bbc_spoiler)(?:\s|$)/;
const CODE_CLASS = /(?:^|\s)(?:codemain|sqlmain|htmlmain|xmlmain)(?:\s|$)/;
const INLINE = { b: "B", strong: "B", i: "I", em: "I", s: "S", strike: "S", del: "S", code: "ICODE" };
const BLOCKS = new Set(["p", "div", "address", "article", "aside", "center", "dd", "dl", "dt", "figure", "figcaption", "footer", "header", "section", "details", "fieldset"]);
/** An end tag of anything smaller doesn't reach past these. */
const WALLS = new Set(["blockquote", "td", "th", "li", "table", "details"]);
const VOID = new Set(["br", "hr", "img", "embed", "source", "param", "input", "wbr", "col", "area", "link", "meta"]);

/** Invision's own BBCode besides what the shared parser knows. */
const OWN_TAGS = ["TOPIC", "POST", "SNAPBACK", "BACKGROUND", "ENTRY", "BLOG", "ACRONYM", "EXTRACT", "TWITTER", "SHAREDMEDIA", "PAGE", "SQL", "XML", "NOPARSE", "OPTIONAL"];
const CODE_TAGS = { SQL: "CODE", XML: "CODE" };
const RAW_TAGS = new Set(["CODE", "ICODE", "PHP", "HTML", "PLAIN", "SQL", "XML", "NOPARSE"]);
const BUILT_IN = new Set([...OWN_TAGS, "B", "I", "U", "S", "STRIKE", "COLOR", "SIZE", "FONT", "URL", "EMAIL", "IMG", "QUOTE", "CODE", "PHP", "HTML", "LIST", "*",
  "LEFT", "CENTER", "RIGHT", "INDENT", "SPOILER", "MEDIA", "ATTACHMENT", "MEMBER", "SUB", "SUP", "HR", "YOUTUBE", "FLASH"]);

/** The forum's own codes, from a custom_bbcode row. */
export function addInvisionCode(codes, row) {
  const tag = String(row.bbcode_tag ?? "");
  if (tag === "" || BUILT_IN.has(tag.toUpperCase())) return;
  codes.addXenforo({
    bb_code_id: tag, active: row.bbcode_active, bb_code_mode: row.bbcode_php_plugin ? "callback" : "replace",
    replace_html: String(row.bbcode_replace ?? "").replaceAll("{content}", "{text}"),
  });
}

export function invisionCodes() {
  const codes = new CustomCodes();
  for (const tag of OWN_TAGS) codes.set(tag, "text");
  return codes;
}

/** Deeper than any real post, and it keeps looking up an open tag cheap. */
const MAX_DEPTH = 200;
const MAX_EMOTICON = 1000;

const attribute = (s) => s.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
const digits = (s) => /^\d{1,15}$/.exec((s ?? "").trim())?.[0];

/** 2.x marks as tags, so they outlive the comments going. Every comment is
 *  read once, and the text around them isn't touched. */
function marksToTags(html) {
  let out = "";
  let at = 0;
  for (;;) {
    const open = html.indexOf("<!--", at);
    const end = open < 0 ? -1 : html.indexOf("-->", open + 4);
    if (end < 0) return out + html.slice(at);
    const mark = html.slice(open + 4, end).trim();
    out += html.slice(at, open);
    at = end + 3;
    if (/^quoteo\b|^QuoteBegin/.test(mark)) {
      const post = /\bpost=(\d+)/.exec(mark)?.[1] ?? "";
      const named = /:name=([\s\S]*?)\)?$/.exec(mark) ?? /^QuoteBegin-([^+]*)/.exec(mark);
      out += `<blockquote class="ipsQuote" data-author="${(named?.[1] ?? "").replace(/["<>]/g, "")}" data-cid="${post}">`;
    } else if (mark === "QuoteEEnd") {
      out += "</blockquote>";
    } else if (/^emo&/.test(mark)) {
      const done = html.slice(at, at + MAX_EMOTICON).indexOf("<!--endemo-->");
      if (done >= 0) {
        out += mark.slice("emo&".length).replace(/[<>]/g, "");
        at += done;
      }
    }
  }
}
const YOUTUBE = /(?:youtube(?:-nocookie)?\.com\/(?:embed|v)\/|youtu\.be\/)([A-Za-z0-9_-]{6,20})/i;

/** The page an embedded frame shows. */
function embedded(src) {
  const inner = /[?&]url=([^&]+)/.exec(src)?.[1];
  let url = src;
  if (inner !== undefined && /embed/.test(src)) {
    try {
      url = decodeURIComponent(inner);
    } catch { /* leave it as it is */ }
  }
  const video = YOUTUBE.exec(url)?.[1];
  if (video !== undefined) return `https://www.youtube.com/watch?v=${video}`;
  return url.replace(/^\/\//, "https://").replace(/([?&])do=embed(?:&|$)/, "$1").replace(/[?&]$/, "");
}

/** HTML -> BBCode, one tag at a time. `typed`: does "[" in the text start a
 *  tag (3.x) or is it a bracket (4 and up)? */
class HtmlToCodes {
  out = [];
  last = "\n";
  stack = [];
  /** Inside a box that is left out: its tag name and how deep. */
  skip = null;
  codeDepth = 0;
  hidden = 0;
  files = new Set();
  typed;
  keepLines;
  constructor(typed, keepLines) {
    this.typed = typed;
    this.keepLines = keepLines;
  }

  put(s) {
    if (s === "") return;
    this.out.push(s);
    this.last = s.at(-1);
  }

  newLine() {
    if (this.last !== "\n") this.put("\n");
  }

  text(raw) {
    if (raw === "" || this.skip) return;
    const bare = this.typed && this.codeDepth === 0 ? raw : raw.replaceAll("[", OPEN).replaceAll("]", CLOSE);
    if (this.codeDepth > 0 || this.keepLines) return this.put(bare);
    const flat = bare.replace(/[ \t\r\n]+/g, " ");
    this.put(this.last === "\n" ? flat.replace(/^ /, "") : flat);
  }

  open(name, tag, close) {
    // Deeper than any real post: the text still comes, the tag doesn't.
    if (this.stack.length > MAX_DEPTH) return;
    const isFresh = this.last === "\n" || WALLS.has(name);
    this.put(tag);
    // What follows a tag starts its own line only if the tag did.
    if (isFresh) this.last = "\n";
    this.stack.push({ name, close });
  }

  /** Ends the nearest open `name`, and what was left open inside it. */
  close(name) {
    let at = this.stack.length - 1;
    while (at >= 0 && this.stack[at].name !== name) {
      if (this.codeDepth === 0 && WALLS.has(this.stack[at].name) && !WALLS.has(name)) return;
      at -= 1;
    }
    if (at < 0) return;
    for (const el of this.stack.splice(at).reverse()) {
      if (el.isCode) this.codeDepth -= 1;
      this.put(el.close);
    }
  }

  tag(tag) {
    const { name, attrs, closing } = tag;
    if (this.skip) {
      if (name === this.skip.name && !VOID.has(name)) this.skip.depth += closing ? -1 : 1;
      if (this.skip.depth === 0) this.skip = null;
      const file = digits(attrs.get("data-fileid"));
      if (file && this.skip?.isHidden) this.files.add(file);
      return;
    }
    if (closing) return name === "br" ? this.put("\n") : this.close(name);
    const css = attrs.get("class") ?? "";
    const isHidden = HIDDEN_BOX.test(css);
    if ((isHidden || LABEL_TAGS.has(name) || LABELS.test(css)) && !VOID.has(name)) {
      if (isHidden) this.hidden += 1;
      this.skip = { name, depth: 1, isHidden };
      return;
    }
    if (this.codeDepth > 0) {
      if (name === "br") this.put("\n");
      // Counted, so the right end tag ends the code.
      else if (!VOID.has(name)) this.open(name, "", "");
      return;
    }
    this.element(name, attrs, css);
  }

  element(name, attrs, css) {
    if (name === "br") this.put("\n");
    else if (name === "hr") this.newLine();
    else if (name === "img") this.image(attrs, css);
    else if (name === "a") this.link(attrs, css);
    else if (name === "iframe" || name === "embed" || name === "video" || name === "audio" || name === "source") this.player(name, attrs);
    else if (name === "pre" || CODE_CLASS.test(css)) this.code(name);
    else if (SPOILER_CLASS.test(css) || attrs.has("data-ipsspoiler")) this.open(name, "[spoiler]", "[/spoiler]");
    else if (name === "blockquote" || (QUOTE_CLASS.test(css) && !this.stack.some((el) => el.name === "blockquote"))) this.quote(name, attrs);
    else if (name === "ul" || name === "ol") this.open(name, name === "ol" ? "[list=1]" : "[list]", "[/list]");
    else if (name === "li") {
      if (this.stack.at(-1)?.name === "li") this.close("li");
      this.open(name, "[li]", "[/li]");
    } else if (name === "table") this.open(name, "[table]", "[/table]");
    else if (name === "tr" || name === "td" || name === "th") this.open(name, `[${name}]`, `[/${name}]`);
    else if (/^h[1-6]$/.test(name)) this.open(name, `[heading=${name[1]}]`, "[/heading]");
    else if (INLINE[name] !== undefined) this.open(name, `[${INLINE[name]}]`, `[/${INLINE[name]}]`);
    else if (BLOCKS.has(name)) {
      this.newLine();
      this.open(name, "", name === "p" ? "\n\n" : "\n");
    } else if (!VOID.has(name)) this.open(name, "", "");
  }

  code(name) {
    if (this.stack.length > MAX_DEPTH) return;
    this.stack.push({ name, close: "[/code]", isCode: true });
    this.put("[code]");
    this.codeDepth += 1;
  }

  quote(name, attrs) {
    const author = attrs.get("data-ipsquote-username") ?? attrs.get("data-author") ?? "";
    const post = digits(attrs.get("data-ipsquote-contentcommentid")) ?? digits(attrs.get("data-cid"));
    // A quote can come from another app, whose numbers mean something else.
    const isForum = /^forums?$/.test(attrs.get("data-ipsquote-contentapp") ?? "forums") && (attrs.get("data-ipsquote-contenttype") ?? "forums") === "forums";
    const topic = digits(attrs.get("data-ipsquote-contentid"));
    this.open(name, `[quote author="${attribute(author.replace(/[[\]"]/g, ""))}"${post && isForum ? ` post="${post}"` : ""}${topic ? ` topic="${topic}"` : ""}]`, "[/quote]");
  }

  image(attrs, css) {
    const src = attrs.get("src") || attrs.get("data-src") || "";
    const alt = attrs.get("alt") || attrs.get("title") || "";
    if (/emoticon|ipsEmoji/i.test(css) || attrs.has("data-emoticon") || EMOTICON_SRC.test(src)) {
      // Old ones are named after their file: "smile.gif".
      return this.put(attribute(/\.(?:gif|png|jpe?g)$/i.test(alt) ? `:${alt.replace(/\.\w+$/, "")}:` : alt).replaceAll("[", OPEN).replaceAll("]", CLOSE));
    }
    // An attachment comes along as a picture of the post.
    if (digits(attrs.get("data-fileid")) || ATTACHMENT_MARK.test(src)) return;
    const url = attrs.get("data-src") || src;
    if (url !== "") this.put(`[img]${address(url)}[/img]`);
  }

  link(attrs, css) {
    const href = attrs.get("href") ?? "";
    const isOwnFile = /ipsAttachLink/.test(css) || ATTACHMENT_MARK.test(href);
    if (isOwnFile || attrs.has("data-mentionid") || !/^(?:https?:|ftp:|mailto:|\/\/)/i.test(href)) return this.open("a", "", "");
    this.open("a", `[url="${address(href)}"]`, "[/url]");
  }

  player(name, attrs) {
    const src = attrs.get("data-embed-src") || attrs.get("src") || attrs.get("data-video-src") || "";
    if (src !== "" && !src.startsWith("about:")) this.put(`[media]${address(embedded(src))}[/media]`);
    if (!VOID.has(name)) this.open(name, "", "");
  }

  end() {
    while (this.stack.length > 0) this.close(this.stack.at(-1).name);
    return this.out.join("");
  }
}

const address = (url) => attribute(url.trim().replace(/^\/\//, "https://").replaceAll("[", "%5B").replaceAll("]", "%5D"));

function toCodes(html, typed) {
  const walker = new HtmlToCodes(typed, !/<(?:br|p|div)\b/i.test(html));
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    walker.text(html.slice(i, lt < 0 ? html.length : lt));
    if (lt < 0) break;
    const tag = readTag(html, lt);
    if (tag === "open") break;
    if (tag === "text") {
      walker.text("&lt;");
      i = lt + 1;
      continue;
    }
    walker.tag(tag);
    i = tag.end;
  }
  return { text: walker.end(), hidden: walker.hidden, files: walker.files };
}

const HEAD_KEYS = /\s(name|author|date|timestamp|post|cid)=/g;
const MAX_QUOTE_HEAD = 600;
const LOWER = (text) => text.replace(/[A-Z]+/g, (m) => m.toLowerCase());

/** [quote name='O'Neil' date='1 Jan' post='12'] and [quote=Bob,Jan 1 2005,
 *  10:00 AM] -> [quote author="O'Neil" post="12"]. */
function quoteHead(inside) {
  const plain = decodeEntities(inside);
  if (plain.startsWith("=")) {
    const name = plain.slice(1).replace(/,\s*(?:[A-Z][a-z]{2,8}\.? \d|\d{1,2} [A-Z][a-z]{2}|(?:To|Yester)day)[\s\S]*$/, "");
    return ` author="${attribute(name.replace(/["[\]]|^'|'$/g, "").trim())}"`;
  }
  const keys = [...plain.matchAll(HEAD_KEYS)];
  const values = new Map(keys.map((m, i) => [m[1], plain.slice(m.index + m[0].length, keys[i + 1]?.index ?? plain.length).trim().replace(/^["']|["']$/g, "")]));
  const post = digits(values.get("post") ?? values.get("cid"));
  return ` author="${attribute((values.get("name") ?? values.get("author") ?? "").replace(/["[\]]/g, ""))}"${post ? ` post="${post}"` : ""}`;
}

/** BBCode as people typed it in 3.x, tidied for the shared parser. */
function tidyCodes(text) {
  const lower = LOWER(text);
  let out = "";
  let at = 0;
  for (;;) {
    const open = lower.indexOf("[quote", at);
    if (open < 0) break;
    const from = open + "[quote".length;
    const end = text.slice(from, from + MAX_QUOTE_HEAD).indexOf("]");
    out += text.slice(at, from);
    at = from;
    if (end <= 0 || !/[\s=]/.test(text[from])) continue;
    // Ours already.
    const inside = text.slice(from, from + end);
    out += inside.startsWith(' author="') ? inside : quoteHead(inside);
    at = from + end;
  }
  return (out + text.slice(at))
    .replace(/\[attachment(?:id)?=(\d{1,15})(?::[^[\]]{0,300})?\]/gi, "[attachment=$1][/attachment]")
    .replace(/\[member=([^[\]]{1,200})\]/gi, (_m, name) => name.replace(/^(?:["']|&#0?39;|&quot;)|(?:["']|&#0?39;|&quot;)$/g, ""))
    .replace(/\[(?:hr|page)\]/gi, "\n");
}

const clean = (s) => decodeEntities(s).replaceAll("\u00a0", " ").replaceAll(OPEN, "[").replaceAll(CLOSE, "]");
const unquoted = (s) => clean(s).replace(/^(["'])([\s\S]*)\1$/, "$2");

function inOurTags(nodes, base) {
  return nodes.flatMap((node) => {
    if (typeof node === "string") return [clean(node)];
    const { tag } = node;
    if (tag === "SNAPBACK") return [];
    const value = unquoted(node.value);
    const children = inOurTags(node.children, base);
    if ((tag === "TOPIC" || tag === "POST") && base !== undefined && digits(value)) {
      const url = tag === "TOPIC" ? `${base}/index.php?showtopic=${value}` : `${base}/index.php?act=findpost&pid=${value}`;
      return [{ tag: "URL", value: url, attrs: {}, children }];
    }
    const attrs = Object.fromEntries(Object.entries(node.attrs).map(([key, text]) => [key, unquoted(text)]));
    if (tag === "MEDIA" && /^\s*https?:\/\//i.test(textOf(children))) attrs.url = textOf(children).trim();
    return [{ ...node, tag: CODE_TAGS[tag] ?? tag, value, attrs, children }];
  });
}

/** The post the first quote answers: { post, topic? }. */
function quotedPost(nodes) {
  for (const node of nodes) {
    if (typeof node === "string" || node.tag !== "QUOTE") continue;
    const post = digits(node.attrs.post);
    if (post !== undefined) return { post, ...(digits(node.attrs.topic) ? { topic: node.attrs.topic } : {}) };
  }
  return undefined;
}

const HIDDEN_FILE = /data-fileid=["']?(\d{1,15})|\[attachment(?:id)?=(\d{1,15})/gi;

/** Converts one post. `typed`: BBCode counts (before 4.0). */
export function convertInvisionText(html, { codes = invisionCodes(), typed = false, base } = {}) {
  const known = [OPEN, CLOSE].reduce((s, mark) => s.replaceAll(mark, ""), html).replace(BASE_MARK, base ?? "");
  const page = visibleHtml(typed ? marksToTags(known) : known);
  const flat = toCodes(page.text, typed);
  const { tree, count, files } = withoutHidden(parseBbcode(typed ? tidyCodes(flat.text) : flat.text, { codes, raw: RAW_TAGS }), codes);
  for (const file of flat.files) files.add(file);
  // A comment hides nothing anybody was meant to read.
  const cut = page.hidden.filter((part) => !part.startsWith("<!--"));
  for (const part of cut) for (const m of part.matchAll(HIDDEN_FILE)) files.add(m[1] ?? m[2]);
  const nodes = inOurTags(tree, base);
  const quoted = quotedPost(nodes);
  return { ...renderTree(nodes), hiddenParts: count + cut.length + flat.hidden, hiddenFiles: files, ...(quoted ? { quoted } : {}) };
}
