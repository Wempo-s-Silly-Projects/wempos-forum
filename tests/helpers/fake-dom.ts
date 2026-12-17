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

// Shared fake DOM for client-module tests. Its collections behave like the
// browser's, not like arrays: `.children` / getElementsBy* return a live
// HTMLCollection (indexed, length, item(), iterable — no forEach/map/find),
// `.childNodes` / querySelectorAll return a NodeList (adds forEach/entries/
// keys/values — still no map/find/filter). copy-link.js shipped in v4.9.0
// calling children.find and only a real browser caught it; this fake makes
// the suite catch that class of bug.

const ELEMENT_NODE = 1;
const TEXT_NODE = 3;

export type FakeChild = FakeNode | FakeText;
export interface FakeEvent { preventDefault(): void; target?: unknown; [key: string]: unknown }
export type FakeListener = (event: FakeEvent) => unknown;
// What liveCollection hands out: array-like, iterable, read-only.
export interface FakeCollection<T> extends Iterable<T> {
  readonly length: number;
  readonly [index: number]: T;
  item(index: number): T | null;
  forEach?(callback: (node: T, index: number, list: FakeCollection<T>) => void, thisArg?: unknown): void;
  namedItem?(name: string): T | null;
}

const isElement = (node: FakeChild | null | undefined): node is FakeNode => node?.nodeType === ELEMENT_NODE;

// A live, read-only, array-like view over whatever `read()` returns now.
const liveCollection = <T extends FakeChild>(read: () => T[], kind: "NodeList" | "HTMLCollection"): FakeCollection<T> => {
  const base: Record<PropertyKey, unknown> = {
    item: (index: number) => read()[index] ?? null,
    [Symbol.iterator]: () => read()[Symbol.iterator](),
    [Symbol.toStringTag]: kind,
  };
  if (kind === "NodeList") {
    base.forEach = (callback: (node: T, index: number, list: FakeCollection<T>) => void, thisArg?: unknown) => read().forEach((node, i) => callback.call(thisArg, node, i, proxy as unknown as FakeCollection<T>));
    base.entries = () => read().entries();
    base.keys = () => read().keys();
    base.values = () => read().values();
  }
  if (kind === "HTMLCollection") {
    base.namedItem = (name: string) => read().find((node) => isElement(node) && (node.id === name || node.getAttribute("name") === name)) ?? null;
  }
  const proxy = new Proxy(base, {
    get(target, key) {
      if (key === "length") return read().length;
      if (typeof key === "string" && /^\d+$/.test(key)) return read()[Number(key)];
      return Reflect.get(target, key);
    },
    has(target, key) {
      if (typeof key === "string" && /^\d+$/.test(key)) return Number(key) < read().length;
      return key === "length" || key in target;
    },
    set() { return false; },
  });
  return proxy as unknown as FakeCollection<T>;
};

// Minimal selector support: "tag", ".class", "tag.class", "[attr]", "[attr=v]"
// and comma lists — enough for the client modules, strict about the rest.
const matchesSimple = (node: FakeNode, selector: string): boolean => {
  const match = /^([a-zA-Z][\w-]*)?((?:\.[\w-]+)*)((?:\[[\w-]+(?:="[^\]"]*"|=[^\]"]*)?\])*)$/.exec(selector.trim());
  if (!match) throw new Error(`fake-dom: unsupported selector "${selector}"`);
  const [, tag, classes, attrs] = match;
  if (tag && node.tagName !== tag.toUpperCase()) return false;
  const own = String(node.className ?? "").split(/\s+/);
  for (const name of (classes ?? "").split(".").filter(Boolean)) if (!own.includes(name)) return false;
  for (const [, name = "", quoted, bare] of (attrs ?? "").matchAll(/\[([\w-]+)(?:="([^\]"]*)"|=([^\]"]*))?\]/g)) {
    const value = quoted ?? bare;
    if (!node.hasAttribute(name)) return false;
    if (value !== undefined && node.getAttribute(name) !== value) return false;
  }
  return true;
};
const matches = (node: FakeNode, selector: string): boolean => selector.split(",").some((part) => matchesSimple(node, part));

export class FakeText {
  readonly nodeType: number;
  textContent: string;
  parentNode: FakeNode | null;

  constructor(text: unknown) {
    this.nodeType = TEXT_NODE;
    this.textContent = String(text);
    this.parentNode = null;
  }
}

export class FakeNode {
  // Tests and client code hang DOM expandos (disabled, href, onclick...) on nodes.
  [key: string]: unknown;
  readonly nodeType: number;
  readonly tagName: string;
  readonly nodeName: string;
  attributes: Record<string, string>;
  listeners: Record<string, FakeListener[]>;
  dataset: Record<string, string>;
  style: Record<string, string>;
  className: string;
  hidden: boolean;
  value: string;
  parentNode: FakeNode | null;
  _nodes: FakeChild[];
  _text: string;
  readonly children: FakeCollection<FakeNode>;
  readonly childNodes: FakeCollection<FakeChild>;
  ownerFocused?: boolean;

  constructor(tagName: string) {
    this.nodeType = ELEMENT_NODE;
    this.tagName = tagName.toUpperCase();
    this.nodeName = this.tagName;
    this.attributes = {};
    this.listeners = {};
    this.dataset = {};
    this.style = {};
    this.className = "";
    this.hidden = false;
    this.value = "";
    this.parentNode = null;
    this._nodes = [];
    this._text = "";
    this.children = liveCollection(() => this._nodes.filter(isElement), "HTMLCollection");
    this.childNodes = liveCollection(() => this._nodes, "NodeList");
  }
  get parentElement(): FakeNode | null { return isElement(this.parentNode) ? this.parentNode : null; }
  get firstChild(): FakeChild | null { return this._nodes[0] ?? null; }
  get lastChild(): FakeChild | null { return this._nodes.at(-1) ?? null; }
  get firstElementChild(): FakeNode | null { return this.children[0] ?? null; }
  get lastElementChild(): FakeNode | null { return this.children[this.children.length - 1] ?? null; }
  get childElementCount(): number { return this.children.length; }
  get textContent(): string {
    return this._nodes.length ? this._nodes.map((child) => child.textContent ?? "").join("") : this._text;
  }
  set textContent(value: unknown) { this._detachAll(); this._text = String(value ?? ""); }
  // A DOMTokenList over className (wave 5.25: the reply highlight).
  get classList() {
    const tokens = () => this.className.split(/\s+/).filter(Boolean);
    const write = (list: string[]): void => { this.className = [...new Set(list)].join(" "); };
    return {
      add: (...names: string[]) => write([...tokens(), ...names]),
      remove: (...names: string[]) => write(tokens().filter((name) => !names.includes(name))),
      contains: (name: string) => tokens().includes(name),
      toggle: (name: string, force?: boolean) => {
        const on = force ?? !tokens().includes(name);
        write(on ? [...tokens(), name] : tokens().filter((token) => token !== name));
        return on;
      },
    };
  }
  get id(): string { return this.attributes.id ?? ""; }
  set id(value: unknown) { this.attributes.id = String(value); }
  setAttribute(name: string, value: unknown): void {
    if (name === "class") this.className = String(value);
    this.attributes[name] = String(value);
  }
  getAttribute(name: string): string | null { return name === "class" ? this.className || null : this.attributes[name] ?? null; }
  hasAttribute(name: string): boolean { return name === "class" ? Boolean(this.className) : name in this.attributes; }
  removeAttribute(name: string): void {
    if (name === "class") this.className = "";
    delete this.attributes[name];
  }
  toggleAttribute(name: string, force?: boolean): boolean {
    const on = force ?? !this.hasAttribute(name);
    if (on) this.setAttribute(name, ""); else this.removeAttribute(name);
    return on;
  }
  _adopt(node: FakeChild | string): FakeChild {
    const child = typeof node === "string" ? new FakeText(node) : node;
    if (child.parentNode?._nodes) child.parentNode._release(child);
    child.parentNode = this;
    return child;
  }
  _release(child: FakeChild): void {
    this._nodes = this._nodes.filter((node) => node !== child);
    child.parentNode = null;
  }
  _detachAll(): void {
    for (const node of this._nodes) node.parentNode = null;
    this._nodes = [];
  }
  append(...nodes: (FakeChild | string)[]): void {
    const adopted = nodes.map((node) => this._adopt(node));
    this._nodes = [...this._nodes, ...adopted];
  }
  prepend(...nodes: (FakeChild | string)[]): void {
    const adopted = nodes.map((node) => this._adopt(node));
    this._nodes = [...adopted, ...this._nodes];
  }
  appendChild<T extends FakeChild>(node: T): T { this.append(node); return node; }
  insertBefore<T extends FakeChild | string>(node: T, reference: FakeChild | null | undefined): T {
    // DOM spec: inserting a node before itself means before its next sibling.
    if (reference === node) reference = this._nodes[this._nodes.indexOf(reference) + 1] ?? null;
    const child = this._adopt(node);
    const at = reference ? this._nodes.indexOf(reference) : -1;
    this._nodes = at < 0
      ? [...this._nodes, child]
      : [...this._nodes.slice(0, at), child, ...this._nodes.slice(at)];
    return node;
  }
  removeChild<T extends FakeChild>(node: T): T { this._release(node); return node; }
  insertAdjacentElement<T extends FakeChild>(position: string, node: T): T {
    if (position !== "afterend" || !this.parentNode) throw new Error(`fake-dom: insertAdjacentElement("${position}") unsupported`);
    const parent = this.parentNode;
    const at = parent._nodes.indexOf(this);
    parent.insertBefore(node, parent._nodes[at + 1] ?? null);
    return node;
  }
  replaceChildren(...nodes: (FakeChild | string)[]): void {
    this._detachAll();
    this._text = "";
    this.append(...nodes);
  }
  remove(): void { this.parentNode?._release?.(this); }
  // ChildNode siblings (Moderation v4 desk/notice modules use them).
  before(...nodes: (FakeChild | string)[]): void {
    const parent = this.parentNode;
    if (!parent) return;
    for (const node of nodes) parent.insertBefore(node, this);
  }
  after(...nodes: (FakeChild | string)[]): void {
    const parent = this.parentNode;
    if (!parent) return;
    const next = parent._nodes[parent._nodes.indexOf(this) + 1] ?? null;
    for (const node of nodes) parent.insertBefore(node, next);
  }
  replaceWith(...nodes: (FakeChild | string)[]): void {
    const parent = this.parentNode;
    if (!parent) return;
    this.before(...nodes);
    parent._release(this);
  }
  contains(node: FakeChild | null | undefined): boolean {
    for (let cur: FakeChild | null | undefined = node; cur; cur = cur.parentNode) if (cur === this) return true;
    return false;
  }
  closest(selector: string): FakeNode | null {
    if (!isElement(this)) return null;
    if (matches(this, selector)) return this;
    for (let cur: FakeNode | null = this.parentNode; isElement(cur); cur = cur.parentNode) if (matches(cur, selector)) return cur;
    return null;
  }
  matches(selector: string): boolean { return matches(this, selector); }
  _descendants(): FakeNode[] {
    return this._nodes.filter(isElement).flatMap((child) => [child, ...child._descendants()]);
  }
  querySelectorAll(selector: string): FakeCollection<FakeNode> {
    const hits = this._descendants().filter((node) => matches(node, selector));
    return liveCollection(() => hits, "NodeList");
  }
  querySelector(selector: string): FakeNode | null { return this._descendants().find((node) => matches(node, selector)) ?? null; }
  getElementsByClassName(name: string): FakeCollection<FakeNode> {
    return liveCollection(() => this._descendants().filter((node) => matchesSimple(node, `.${name}`)), "HTMLCollection");
  }
  getElementsByTagName(tag: string): FakeCollection<FakeNode> {
    return liveCollection(() => this._descendants().filter((node) => tag === "*" || node.tagName === tag.toUpperCase()), "HTMLCollection");
  }
  addEventListener(type: string, listener: FakeListener): void { (this.listeners[type] ??= []).push(listener); }
  removeEventListener(type: string, listener: FakeListener): void {
    this.listeners[type] = (this.listeners[type] ?? []).filter((fn) => fn !== listener);
  }
  // A caller-built event (one with its own preventDefault) is passed through
  // as-is so the caller can read back what the listener did to it.
  _event(event: Readonly<Record<string, unknown>>): FakeEvent {
    return typeof event.preventDefault === "function" ? event as FakeEvent : { preventDefault() {}, target: this, ...event };
  }
  async fire(type: string, event: Readonly<Record<string, unknown>> = {}): Promise<void> {
    for (const listener of this.listeners[type] ?? []) await listener(this._event(event));
  }
  dispatch(type: string, event: Readonly<Record<string, unknown>> = {}): void {
    for (const listener of this.listeners[type] ?? []) listener(this._event(event));
  }
  focus(): void { this.ownerFocused = true; }
}

// What makeFakeDocument returns; tests may hang more on it (querySelector,
// documentElement, body...).
export interface FakeDocument {
  createElement(tag: string): FakeNode;
  createElementNS(ns: string, tag: string): FakeNode;
  createTextNode(text: unknown): FakeText;
  [key: string]: unknown;
}

// Client code is typed against the DOM, which this program only sees
// through the Workers types. Fakes cross that line here: toDom() fits any
// DOM-typed parameter, asFake() reads a returned node back as a FakeNode.
export const toDom = (fake: unknown): never => fake as never;
export const asFake = (node: unknown): FakeNode => node as FakeNode;

export const makeFakeDocument = (extra: Readonly<Record<string, unknown>> = {}): FakeDocument => ({
  createElement: (tag: string) => new FakeNode(tag),
  createElementNS: (ns: string, tag: string) => new FakeNode(tag),
  createTextNode: (text: unknown) => new FakeText(text),
  ...extra,
});

// Anything with a className and child elements: a FakeNode or a hand-built tree.
export interface ClassTree<T> { readonly className?: unknown; readonly children?: Iterable<T> }

export const findByClass = <T extends ClassTree<T>>(node: T, name: string): T | null => {
  if (String(node.className ?? "").split(" ").includes(name)) return node;
  for (const child of node.children ?? []) {
    const hit = findByClass(child, name);
    if (hit) return hit;
  }
  return null;
};

export const countByClass = <T extends ClassTree<T>>(node: T, name: string): number =>
  (String(node.className ?? "").split(" ").includes(name) ? 1 : 0)
  + Array.from(node.children ?? []).reduce((sum: number, child) => sum + countByClass(child, name), 0);
