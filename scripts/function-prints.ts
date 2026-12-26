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

// Reads a source file as a set of separate pieces, so scripts/affected-tests.ts
// can tell an edit a test runs from one it never gets to.
//
// The pieces ("scopes") are:
//   ""        the code that runs when the module loads
//   "#name"   a top-level function, or a constant that only holds plain data
//             or a function: loading it does nothing by itself
//   "x.0"     the body of the first function inside scope x, and so on down
// A scope's hash covers its own tokens. Functions inside it show up as a
// marker, and comments, layout and types don't count.
//
// What a test depends on in a file is then: the "" scope, the bodies it ran,
// and every #name those mention, followed until nothing new turns up. Same
// hashes for all of that means the test would run the same code.
//
// Anything that can't be parsed gives null, and the caller compares the whole
// file instead. When in doubt, code counts as running on load.

import { createHash } from "node:crypto";
import { stripTypeScriptTypes } from "node:module";
import { parse } from "acorn";
import type { AnyNode, Expression, ModuleDeclaration, Pattern, Program, Statement, Token } from "acorn";

export interface Scope {
  id: string;
  end: number; // where the function ends, which is how V8's coverage names it; -1 when it isn't one
  hash: string;
  uses: string[]; // the #names and imported names its tokens mention
}
export interface ImportedName { from: string; name: string; local: string }
export interface Module {
  scopes: Scope[];
  data: string[]; // exported #names that hold data: other files can read those without running anything here
  exports: string[]; // every exported name; "*" when some can't be listed
  imports: string[]; // what it imports from, in order
  names: ImportedName[];
  whole: string[]; // imported as one object, where a new export shows; "*" when it can't be told what
}

interface Piece { id: string; start: number; end: number; functionEnd: number }
interface Open extends Piece { children: number; hash: ReturnType<typeof createHash>; words: Set<string> }
type TopLevel = Statement | ModuleDeclaration;

const isNode = (value: unknown): value is AnyNode =>
  typeof value === "object" && value !== null && typeof Reflect.get(value, "type") === "string";

function children(node: AnyNode): AnyNode[] {
  return (Object.values(node) as unknown[]).flatMap((value) => (Array.isArray(value) ? (value as unknown[]) : [value])).filter(isNode);
}

function everyNode(node: AnyNode, visit: (node: AnyNode) => void): void {
  visit(node);
  for (const child of children(node)) everyNode(child, visit);
}

const PLAIN_OPERATORS = new Set(["+", "-", "*", "/", "%", "**", "|", "&", "^", "<<", ">>", ">>>"]);
const PLAIN_NAMES = new Set(["undefined", "NaN", "Infinity"]);

// Whether working out this value can't do, notice or break anything. `known`
// are the plain names declared above it.
function isPlain(node: Expression, known: ReadonlySet<string>): boolean {
  const plain = (value: Expression): boolean => isPlain(value, known);
  switch (node.type) {
    case "Literal": return node.bigint === undefined || node.bigint === null;
    case "ArrowFunctionExpression": case "FunctionExpression": return true;
    case "Identifier": return known.has(node.name) || PLAIN_NAMES.has(node.name);
    case "TemplateLiteral": return node.expressions.every((part) => part.type === "Literal" && plain(part));
    case "UnaryExpression": return ["-", "+", "!"].includes(node.operator) && node.argument.type === "Literal" && plain(node.argument);
    case "BinaryExpression": return PLAIN_OPERATORS.has(node.operator) && node.left.type !== "PrivateIdentifier" && plain(node.left) && plain(node.right);
    case "ArrayExpression": return node.elements.every((item) => item !== null && item.type !== "SpreadElement" && plain(item));
    case "ObjectExpression": return node.properties.every((item) => item.type === "Property" && !item.computed && plain(item.value));
    case "NewExpression": {
      const [list, ...more] = node.arguments;
      if (node.callee.type !== "Identifier" || more.length > 0) return false;
      if (list === undefined) return ["Set", "Map"].includes(node.callee.name);
      if (list.type !== "ArrayExpression" || !plain(list)) return false;
      return node.callee.name === "Set" || (node.callee.name === "Map" && list.elements.every((item) => item?.type === "ArrayExpression"));
    }
    default: return false;
  }
}

// The name a top-level statement declares, when loading it does nothing else.
function plainName(statement: TopLevel, known: ReadonlySet<string>): { name: string; data: boolean } | null {
  const node = statement.type === "ExportNamedDeclaration" ? statement.declaration : statement;
  if (node?.type === "FunctionDeclaration") return { name: node.id.name, data: false };
  if (node?.type !== "VariableDeclaration" || node.kind !== "const" || node.declarations.length !== 1) return null;
  const [{ id, init } = { id: undefined, init: undefined }] = node.declarations;
  if (id?.type !== "Identifier" || !init || !isPlain(init, known)) return null;
  return { name: id.name, data: init.type !== "ArrowFunctionExpression" && init.type !== "FunctionExpression" };
}

const nameOf = (node: { type: string }): string => String(Reflect.get(node, "name") ?? Reflect.get(node, "value"));
const declared = (pattern: Pattern): string => (pattern.type === "Identifier" ? pattern.name : "*");

function exportedNames(statement: TopLevel): string[] {
  if (statement.type === "ExportDefaultDeclaration") return ["default"];
  if (statement.type === "ExportAllDeclaration") return [statement.exported ? nameOf(statement.exported) : "*"];
  if (statement.type !== "ExportNamedDeclaration") return [];
  const { declaration } = statement;
  if (!declaration) return statement.specifiers.map(({ exported }) => nameOf(exported));
  return declaration.type === "VariableDeclaration" ? declaration.declarations.map(({ id }) => declared(id)) : [declaration.id.name];
}

function readImports(program: Program): Pick<Module, "imports" | "names" | "whole"> {
  const imports: string[] = [];
  const names: ImportedName[] = [];
  const whole = new Set<string>();
  for (const node of program.body) {
    if (node.type === "ImportDeclaration") {
      const from = String(node.source.value);
      imports.push(from);
      for (const item of node.specifiers) {
        const name = item.type === "ImportSpecifier" ? nameOf(item.imported) : item.type === "ImportDefaultSpecifier" ? "default" : "*";
        if (name === "*") whole.add(from);
        names.push({ from, name, local: item.local.name });
      }
    } else if ((node.type === "ExportNamedDeclaration" || node.type === "ExportAllDeclaration") && node.source) {
      const from = String(node.source.value);
      imports.push(from);
      if (node.type === "ExportAllDeclaration") whole.add(from);
      else for (const { local } of node.specifiers) names.push({ from, name: nameOf(local), local: "" });
    }
  }
  everyNode(program, (node) => {
    if (node.type === "ImportExpression") whole.add(node.source.type === "Literal" ? String(node.source.value) : "*");
    if (node.type === "Identifier" && (node.name === "require" || node.name === "createRequire")) whole.add("*");
  });
  return { imports, names, whole: [...whole] };
}

// Cuts the token stream into scopes. `pieces` nest properly and come in order.
function cut(code: string, tokens: readonly Token[], pieces: readonly Piece[], known: ReadonlySet<string>): Scope[] {
  const start = (piece: Piece): Open => ({ ...piece, children: 0, hash: createHash("sha256"), words: new Set() });
  const top = start({ id: "", start: 0, end: Infinity, functionEnd: -1 });
  const all = [top];
  const open = [top];
  let next = 0;
  let last = 0;
  for (const token of tokens) {
    while ((open.at(-1)?.end ?? Infinity) <= token.start) open.pop();
    for (let piece = pieces[next]; piece && piece.start <= token.start; piece = pieces[++next]) {
      const parent = open.at(-1) ?? top;
      const scope = start(piece);
      if (piece.id === "") { // a function body: named after its place in the scope around it
        scope.id = `${parent.id}.${parent.children}`;
        parent.children += 1;
        parent.hash.update("\0{function}");
      }
      all.push(scope);
      open.push(scope);
    }
    const scope = open.at(-1) ?? top;
    const text = code.slice(token.start, token.end);
    if (text === "" && token.start === code.length) break; // the end-of-file mark
    // A line break can end a statement, so it counts; how many doesn't.
    scope.hash.update(`\0${last === 0 || code.slice(last, token.start).includes("\n") ? "\n" : " "}${text}`);
    if (known.has(text)) scope.words.add(text);
    last = token.end;
  }
  return all.map(({ id, functionEnd, hash, words }) => ({ id, end: functionEnd, hash: hash.digest("hex").slice(0, 24), uses: [...words] }));
}

// `code` is plain JavaScript; null when it doesn't parse as a module.
export function readModule(code: string): Module | null {
  const tokens: Token[] = [];
  let program: Program;
  try {
    program = parse(code, { ecmaVersion: "latest", sourceType: "module", allowHashBang: true, onToken: tokens });
  } catch {
    return null;
  }
  const known = new Set<string>();
  const data: string[] = [];
  const pieces: Piece[] = [];
  for (const statement of program.body) {
    const { start, end } = statement;
    if (statement.type === "ImportDeclaration") {
      pieces.push({ id: "import", start, end, functionEnd: -1 });
      continue;
    }
    const plain = plainName(statement, known);
    if (!plain) continue;
    known.add(plain.name);
    pieces.push({ id: `#${plain.name}`, start, end, functionEnd: -1 });
    if (plain.data && statement.type === "ExportNamedDeclaration") data.push(plain.name);
  }
  everyNode(program, (node) => {
    if (node.type !== "FunctionDeclaration" && node.type !== "FunctionExpression" && node.type !== "ArrowFunctionExpression") return;
    pieces.push({ id: "", start: node.body.start, end: node.body.end, functionEnd: node.end });
  });
  pieces.sort((a, b) => a.start - b.start || b.end - a.end);
  const imported = readImports(program);
  const words = new Set([...known, ...imported.names.map(({ local }) => local)]);
  const scopes = cut(code, tokens, pieces, words).filter(({ id }) => id !== "import");
  return { scopes, data, exports: program.body.flatMap(exportedNames), ...imported };
}

export function toJavaScript(path: string, source: string): string | null {
  if (!path.endsWith(".ts")) return /\.m?js$/.test(path) ? source : null;
  try {
    return stripTypeScriptTypes(source);
  } catch {
    return null;
  }
}

// The scopes of the functions that ran, given the end offsets V8 reported. A
// function counts as run when any function ending at the same place did, and so
// does everything around it.
export function ranScopes(module: Module, ends: ReadonlySet<number>): string[] {
  const ran = new Set<string>();
  for (const { id, end } of module.scopes) {
    if (end < 0 || !ends.has(end)) continue;
    const parts = id.split(".");
    parts.forEach((_, index) => ran.add(parts.slice(0, index + 1).join(".")));
  }
  ran.delete("");
  return module.scopes.map(({ id }) => id).filter((id) => ran.has(id));
}

// One hash over everything a test depends on in this file, given the scopes it
// ran and the exported data it could read; null when one of those is gone.
export function printOf(module: Module, ran: readonly string[], data: readonly string[]): string | null {
  const scopes = new Map(module.scopes.map((scope) => [scope.id, scope]));
  const imported = new Map(module.names.map((name) => [name.local, name]));
  const lines = new Map<string, string>();
  const queue = ["", ...data.map((name) => `#${name}`), ...ran];
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (lines.has(id)) continue;
    const scope = scopes.get(id);
    if (!scope) return null;
    lines.set(id, scope.hash);
    for (const name of scope.uses) {
      const source = imported.get(name);
      if (source) lines.set(`import ${name}`, `${source.name} ${source.from}`);
      else queue.push(`#${name}`);
    }
  }
  const sorted = [...lines].map(([id, hash]) => `${id} ${hash}`).sort();
  return createHash("sha256").update(sorted.join("\n")).digest("hex").slice(0, 24);
}
