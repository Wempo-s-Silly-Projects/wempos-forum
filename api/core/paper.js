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

// Just enough of a `document` for the app's own el() to run in the Worker, so
// what the server paints (api/first-screen.js) has the markup the app draws a
// moment later. It only ever becomes text.
//
// Safe by construction: only the tags and attributes listed here come out,
// every text and value is escaped, links must pass isSafeLinkUrl, and nothing
// painted can be pressed or sent before the app is up.
import { createTranslator, withTranslator } from "../../public/js/core/i18n.js";
import { isSafeLinkUrl } from "../../public/js/shared/markdown-core.js";
import { escapeAttribute } from "./escape.js";

const TAGS = new Set(["a", "article", "aside", "blockquote", "button", "code", "del", "details", "div", "em", "form", "h1", "h2", "h3", "h4", "h5", "header", "img",
  "input", "label", "li", "mark", "nav", "ol", "p", "pre", "progress", "section", "small", "span", "strong", "summary", "sup", "table", "tbody", "td", "th", "thead", "time", "tr", "ul"]);
const EMPTY_TAGS = new Set(["img", "input"]);
const ATTRIBUTES = new Set(["alt", "autocomplete", "class", "data-kind", "data-icon", "datetime", "dir", "for", "href", "id", "lang", "max", "maxlength", "minlength", "name",
  "placeholder", "rel", "role", "scope", "src", "tabindex", "target", "type", "value"]);
const isListed = (name) => ATTRIBUTES.has(name) || /^aria-[a-z]+$/.test(name);
const ADDRESSES = new Set(["href", "src"]);
// What el() sets as a property and HTML writes as a bare word.
const SWITCHES = ["checked", "disabled", "hidden", "open", "required"];
const PRESSED = new Set(["checkbox", "radio", "file", "submit", "button"]);

// ---- What a working page has on top (api/plain/): real forms, for browsers without scripts

const LIVE_TAGS = new Set([...TAGS, "br", "dd", "dl", "dt", "fieldset", "footer", "hr", "legend", "main", "option", "select", "textarea"]);
const LIVE_EMPTY_TAGS = new Set([...EMPTY_TAGS, "br", "hr"]);
const LIVE_ATTRIBUTES = new Set([...ATTRIBUTES, "action", "cols", "inputmode", "method", "rows", "size"]);
const LIVE_SWITCHES = [...SWITCHES, "selected"];
// Forms go to our own pages and nowhere else.
const isPlainAddress = (value) => /^\/plain(?:[/?#]|$)/.test(value);
let live = null;

class PaperNode {
  parent = null;

  replaceWith(...nodes) {
    const { children } = this.parent;
    children.splice(children.indexOf(this), 1, ...nodes.map((node) => adopt(node, this.parent)));
  }
}

class PaperText extends PaperNode {
  constructor(text) {
    super();
    this.textContent = String(text);
  }

  toString() { return escapeAttribute(this.textContent); }
}

function adopt(value, parent) {
  const node = value instanceof PaperNode ? value : new PaperText(value);
  node.parent = parent;
  return node;
}

class PaperElement extends PaperNode {
  attributes = new Map();
  children = [];
  dataset = {};

  constructor(tag) {
    super();
    this.tag = tag.toLowerCase();
  }

  get className() { return this.getAttribute("class") ?? ""; }
  set className(names) { this.setAttribute("class", names); }
  get value() { return this.getAttribute("value") ?? ""; }
  set value(value) { this.setAttribute("value", value); }
  get textContent() { return this.children.map((child) => child.textContent).join(""); }
  set textContent(text) { this.children = [adopt(text, this)]; }

  getAttribute(name) { return this.attributes.get(name) ?? null; }
  setAttribute(name, value) { this.attributes.set(name.toLowerCase(), String(value)); }
  append(...nodes) { this.children.push(...nodes.map((node) => adopt(node, this))); }
  // Nothing is listened to on paper.
  addEventListener() {}

  /** Only "tag[attribute]", which is all the shared drawing code asks for. */
  querySelectorAll(selector) {
    const [, tag, name] = /^([a-z]+)\[([a-z]+)\]$/.exec(selector);
    const inside = this.children.filter((child) => child instanceof PaperElement);
    return inside.flatMap((child) => [...(child.tag === tag && child.attributes.has(name) ? [child] : []), ...child.querySelectorAll(selector)]);
  }

  #isLocked() { return this.tag === "button" || (this.tag === "input" && PRESSED.has(this.getAttribute("type"))); }

  #pickOption() {
    const wanted = this.getAttribute("value");
    const options = this.children.filter((child) => child.tag === "option");
    if (wanted !== null) for (const option of options) option.selected = option.value === wanted;
  }

  #toWorkingHtml() {
    const { tag } = this;
    // It would only do something with a script.
    if (tag === "button" && this.getAttribute("type") === "button") return "";
    if (tag === "form" && !isPlainAddress(this.getAttribute("action") ?? "")) return this.children.join("");
    if (tag === "select") this.#pickOption();
    const isField = tag === "textarea" || tag === "select";
    const inside = tag === "textarea" ? `\n${escapeAttribute(this.value)}` : this.children.join("");
    if (!LIVE_TAGS.has(tag)) return inside;
    const isListedHere = (name) => LIVE_ATTRIBUTES.has(name) || isListed(name);
    const attributes = [...this.attributes].filter(([name]) => isListedHere(name) && !(isField && name === "value") && name !== "method")
      .map(([name, value]) => [name, name === "href" ? live.address(value, this) : value])
      .filter(([name, value]) => !ADDRESSES.has(name) || isSafeLinkUrl(value)).map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`);
    const { icon } = this.dataset;
    if (icon) attributes.push(` data-icon="${escapeAttribute(icon)}"`);
    const switches = LIVE_SWITCHES.filter((name) => this[name]).map((name) => ` ${name}`);
    // Only a form that says so itself (searching) puts what's typed in the address.
    const sending = tag === "form" ? ` method="${this.getAttribute("method") === "get" ? "get" : "post"}"` : "";
    const start = `<${tag}${attributes.join("")}${switches.join("")}${sending}>`;
    return LIVE_EMPTY_TAGS.has(tag) ? start : `${start}${inside}</${tag}>`;
  }

  toString() {
    if (live) return this.#toWorkingHtml();
    const inside = this.children.join("");
    if (!TAGS.has(this.tag)) return inside;
    const { kind, icon } = this.dataset;
    const attributes = [...this.attributes, ...(kind ? [["data-kind", kind]] : []), ...(icon ? [["data-icon", icon]] : [])]
      .filter(([name, value]) => isListed(name) && (!ADDRESSES.has(name) || isSafeLinkUrl(value))).map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`);
    const switches = SWITCHES.filter((name) => this[name] || (name === "disabled" && this.#isLocked())).map((name) => ` ${name}`);
    // Whatever happens, a password never ends up in an address.
    const sending = this.tag === "form" ? ' method="post"' : "";
    const start = `<${this.tag}${attributes.join("")}${switches.join("")}${sending}>`;
    return EMPTY_TAGS.has(this.tag) ? start : `${start}${inside}</${this.tag}>`;
  }
}

const paperDocument = (metas) => ({
  createElement: (tag) => new PaperElement(tag),
  // Drawings aren't in TAGS: the place stays, the lines come with the app.
  createElementNS: (_, tag) => new PaperElement(tag),
  querySelector(selector) {
    const name = /^meta\[name="([a-z-]+)"\]$/.exec(selector)?.[1];
    return name && metas[name] ? { content: metas[name] } : null;
  },
});

const PLAIN = createTranslator("en", {}, {});

/** onPaper for a page whose forms work as they are. address(href, node): where a link really goes. */
export function onWorkingPaper({ address, ...facts }, draw) {
  live = { address };
  try {
    return onPaper(facts, draw);
  } finally {
    live = null;
  }
}

/**
 * What `draw` answers, with this page's metas and texts around it. Nodes turn
 * into HTML with String(). One isolate serves many readers at once, so draw
 * may not wait for anything: everything is put back before anyone else runs.
 */
export function onPaper({ metas, translator = PLAIN }, draw) {
  const before = { document: globalThis.document, Node: globalThis.Node };
  Object.assign(globalThis, { document: paperDocument(metas), Node: PaperNode });
  try {
    return withTranslator(translator, draw);
  } finally {
    Object.assign(globalThis, before);
  }
}
