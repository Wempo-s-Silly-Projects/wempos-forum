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

// A tiny string DOM: just enough of `document` for the forum's own page
// builders (src/client) to run in the Worker, so a painted first screen
// (api/first-screen.ts) has the same markup the app renders a moment later.
//
// Safe by construction: only the tags and attributes listed here come out,
// every text and value goes through attributeEscape, links must pass
// isSafeLinkUrl, and nothing painted can be pressed or sent before the app is
// up (buttons are disabled; so are the pickers whose choice would get lost).
import { attributeEscape } from "../seo.ts";
import { isSafeLinkUrl } from "../../src/client/markdown.ts";
import { isOutboundHref, plainLinkText } from "../../src/client/plain-links.ts";

const SAFE_TAGS = new Set(["a", "article", "blockquote", "button", "code", "del", "div", "em", "form", "h1", "h2", "h3", "h4", "h5", "img",
  "input", "label", "li", "mark", "nav", "ol", "p", "pre", "section", "small", "span", "strong", "table", "tbody", "td", "th", "thead", "time", "tr", "ul"]);
const VOID_TAGS = new Set(["img", "input"]);
const SAFE_ATTRIBUTES = new Set(["class", "href", "rel", "target", "src", "alt", "role", "tabindex", "id", "for", "type", "name", "value",
  "maxlength", "placeholder", "autocomplete", "scope", "datetime", "start", "hidden", "data-kind", "data-app-link", "data-sort"]);
const isSafeAttribute = (name: string): boolean => SAFE_ATTRIBUTES.has(name) || /^aria-[a-z]+$/.test(name);
const LINK_ATTRIBUTES = new Set(["href", "src"]);
const LOCKED_INPUTS = new Set(["checkbox", "radio", "file", "submit", "button"]);

class MarkupText {
  readonly text: string;
  constructor(text: unknown) { this.text = String(text ?? ""); }
  get textContent(): string { return this.text; }
  toHtml(): string { return attributeEscape(this.text); }
}

// Already-escaped markup from this server's own renderers, never user text.
class ReadyMarkup {
  readonly html: string;
  readonly textContent = "";
  constructor(html: string) { this.html = html; }
  toHtml(): string { return this.html; }
}

type MarkupNode = MarkupElement | MarkupText | ReadyMarkup;
const asNode = (value: unknown): MarkupNode =>
  value instanceof MarkupElement || value instanceof MarkupText || value instanceof ReadyMarkup ? value : new MarkupText(value);

// A property the builders set -> the attribute it shows as.
const PROPERTIES: Readonly<Record<string, string>> = Object.freeze({
  className: "class", href: "href", id: "id", type: "type", name: "name", value: "value", dateTime: "datetime", maxLength: "maxlength",
  placeholder: "placeholder",
});

export class MarkupElement {
  readonly tagName: string;
  readonly ownerDocument: unknown;
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly classList = { add: (...names: string[]): void => this.addClasses(names) };
  hidden = false;
  private readonly attributes = new Map<string, string>();
  private children: MarkupNode[] = [];

  constructor(tagName: string, ownerDocument: unknown) {
    this.tagName = tagName.toLowerCase();
    this.ownerDocument = ownerDocument;
  }

  private addClasses(names: readonly string[]): void {
    this.setAttribute("class", [this.getAttribute("class"), ...names].filter(Boolean).join(" "));
  }
  setAttribute(name: string, value: unknown): void { this.attributes.set(name.toLowerCase(), String(value)); }
  getAttribute(name: string): string | null { return this.attributes.get(name.toLowerCase()) ?? null; }
  append(...nodes: unknown[]): void { this.children.push(...nodes.map(asNode)); }
  prepend(...nodes: unknown[]): void { this.children.unshift(...nodes.map(asNode)); }
  replaceChildren(...nodes: unknown[]): void { this.children = nodes.map(asNode); }
  addEventListener(): void {}
  querySelector(): null { return null; }
  querySelectorAll(): [] { return []; }
  // A copy with every outbound link as its text (src/client/plain-links.ts).
  withPlainLinks(): MarkupElement {
    const href = this.tagName === "a" ? this.getAttribute("href") ?? "" : "";
    const copy = new MarkupElement(href && isOutboundHref(href) ? "span" : this.tagName, this.ownerDocument);
    if (href && isOutboundHref(href)) {
      copy.setAttribute("class", "plain-link");
      copy.textContent = plainLinkText(this.textContent, href);
      return copy;
    }
    for (const [name, value] of this.attributes) copy.setAttribute(name, value);
    copy.hidden = this.hidden;
    copy.children = this.children.map((child) => child instanceof MarkupElement ? child.withPlainLinks() : child);
    return copy;
  }
  get textContent(): string { return this.children.map((child) => child.textContent).join(""); }
  set textContent(value: unknown) { this.children = [new MarkupText(value)]; }

  private locked(): boolean {
    return this.tagName === "button" || (this.tagName === "input" && LOCKED_INPUTS.has(this.getAttribute("type") ?? "text"));
  }
  innerMarkup(): string { return this.children.map((child) => child.toHtml()).join(""); }
  toHtml(): string {
    const inside = this.innerMarkup();
    if (!SAFE_TAGS.has(this.tagName)) return inside;
    const attributes = [...this.attributes]
      .filter(([name, value]) => isSafeAttribute(name) && (!LINK_ATTRIBUTES.has(name) || isSafeLinkUrl(value)))
      .map(([name, value]) => ` ${name}="${attributeEscape(value)}"`).join("") +
      (this.hidden ? " hidden" : "") + (this.locked() ? " disabled" : "") + (this.tagName === "form" ? ' method="post"' : "");
    return `<${this.tagName}${attributes}>` + (VOID_TAGS.has(this.tagName) ? "" : `${inside}</${this.tagName}>`);
  }
}
for (const [property, attribute] of Object.entries(PROPERTIES)) {
  Object.defineProperty(MarkupElement.prototype, property, {
    get(this: MarkupElement) { return this.getAttribute(attribute) ?? ""; },
    set(this: MarkupElement, value: unknown) { this.setAttribute(attribute, value); },
  });
}

// No page around it: a builder that looks for a site-modules meta finds none.
export const MARKUP_DOCUMENT: unknown = Object.freeze({
  createElement: (tag: string) => new MarkupElement(tag, MARKUP_DOCUMENT),
  createElementNS: (_space: string, tag: string) => new MarkupElement(tag, MARKUP_DOCUMENT),
  createTextNode: (text: unknown) => new MarkupText(text),
  querySelector: () => null,
});
// What a new account wrote: its links out are shown, not clickable.
export const plainOutboundMarkup = (nodes: readonly unknown[]): unknown[] =>
  nodes.map((node) => node instanceof MarkupElement ? node.withPlainLinks() : node);
export const readyMarkup = (html: string): unknown => new ReadyMarkup(html);
export const newMarkupRoot = (): MarkupElement => new MarkupElement("div", MARKUP_DOCUMENT);
