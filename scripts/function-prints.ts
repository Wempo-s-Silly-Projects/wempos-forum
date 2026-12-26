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
//   "x.0"     the first function body or branch inside scope x, and so on down.
//             A branch is what an if or a case holds, or everything after an
//             if that returns or throws: most of a handler comes after its
//             "not my page" check
// A scope's hash covers its own tokens. Scopes inside it show up as a
// marker, and comments, layout and types don't count.
//
// What a test depends on in a file is then: the "" scope, the ones it ran,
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
  branch?: [start: number, end: number]; // where a branch is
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

interface Piece { id: string; start: number; end: number; functionEnd: number; marker?: string }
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
        parent.hash.update(`\0{${piece.marker ?? "function"}}`);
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
  return all.map(({ id, start: from, end, functionEnd, marker, hash, words }) => ({
    id, end: functionEnd, ...(marker === undefined ? {} : { branch: [from, end] }), hash: hash.digest("hex").slice(0, 24), uses: [...words],
  }));
}

function boundNames(pattern: Pattern): string[] {
  switch (pattern.type) {
    case "Identifier": return [pattern.name];
    case "ObjectPattern": return pattern.properties.flatMap((item) => boundNames(item.type === "RestElement" ? item.argument : item.value));
    case "ArrayPattern": return pattern.elements.flatMap((item) => (item ? boundNames(item) : []));
    case "RestElement": return boundNames(pattern.argument);
    case "AssignmentPattern": return boundNames(pattern.left);
    default: return [];
  }
}

function leaves(statement: Statement): boolean {
  const last = statement.type === "BlockStatement" ? statement.body.at(-1) : statement;
  return last !== undefined && ["ReturnStatement", "ThrowStatement", "ContinueStatement", "BreakStatement"].includes(last.type);
}

// The branches of a file. Declaring a name in one can change what the same
// name means in code before it, which did run. Those names go in the marker,
// so that adding one shows in the scope around the branch.
function findBranches(program: Program, tokens: readonly Token[], code: string): Piece[] {
  const pieces: Piece[] = [];
  const add = (body: readonly Statement[], kind: string, around: AnyNode, shared: boolean): void => {
    const [first, last] = [body[0], body.at(-1)];
    if (!first || !last) return;
    const names = shared ? body.flatMap((node) => (node.type === "VariableDeclaration" ? node.declarations.flatMap(({ id }) => boundNames(id))
      : node.type === "FunctionDeclaration" || node.type === "ClassDeclaration" ? [node.id.name] : [])) : [];
    for (const statement of body) {
      everyNode(statement, (node) => {
        if (node.type === "VariableDeclaration" && node.kind === "var") names.push(...node.declarations.flatMap(({ id }) => boundNames(id)));
      });
    }
    const wanted = new Set(names);
    const clash = wanted.size === 0 ? [] : tokens.filter(({ start, end }) => start >= around.start && end <= around.end && (start < first.start || start >= last.end))
      .map(({ start, end }) => code.slice(start, end)).filter((text) => wanted.has(text));
    pieces.push({ id: "", start: first.start, end: last.end, functionEnd: -1, marker: [kind, ...new Set(clash)].join(" ") });
  };
  const walk = (node: AnyNode, around: AnyNode): void => {
    const inside = node.type === "FunctionDeclaration" || node.type === "FunctionExpression" || node.type === "ArrowFunctionExpression" ? node : around;
    if (node.type === "IfStatement") {
      for (const branch of [node.consequent, node.alternate]) if (branch?.type === "BlockStatement") add(branch.body, "branch", inside, false);
    }
    if (node.type === "SwitchCase") add(node.consequent, "case", inside, true);
    if (node.type === "BlockStatement") {
      node.body.forEach((statement, index) => {
        if (statement.type === "IfStatement" && leaves(statement.consequent)) add(node.body.slice(index + 1), "rest", inside, true);
      });
    }
    for (const child of children(node)) walk(child, inside);
  };
  walk(program, program);
  return pieces;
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
  pieces.push(...findBranches(program, tokens, code));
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

// V8 can say for free which functions ran, but following branches as well makes
// every test 60% slower. So each branch gets a marker as its first statement
// instead: `__forumRan[123] = 1;`, no line break, in the copy of the module the
// recorder loads. The numbers come from the file's content, so the recorder and
// the reader agree on them without passing anything along. When two files share
// a number, both branches count as run, which only runs more tests.
export const MARKS = 2 ** 22;
const markNumber = (hash: string, index: number): number => (Number.parseInt(hash.slice(0, 8), 16) + index) % MARKS;
const markText = (hash: string, index: number): string => `__forumRan[${markNumber(hash, index)}]=1;`;

interface Mark { at: number; text: string }
function marksOf(module: Module, hash: string): Mark[] {
  return module.scopes.flatMap(({ branch }, index) => (branch ? [{ at: branch[0], text: markText(hash, index) }] : [])).sort((a, b) => a.at - b.at);
}

// The code of a module with a marker in every branch. `hash` is its file's.
export function markBranches(code: string, module: Module, hash: string): string {
  let from = 0;
  const parts = marksOf(module, hash).map(({ at, text }) => {
    const part = code.slice(from, at) + text;
    from = at;
    return part;
  });
  return parts.join("") + code.slice(from);
}

// `ends` is where the functions that ran end, as V8 reports it. `marks` are the
// numbers of the branches that ran; null when the code had no markers in it.
export interface Report { ends: ReadonlySet<number>; marks: ReadonlySet<number> | null }

// The scopes that ran. A function counts as run when any function ending at the
// same place did, and so does everything around it. A branch counts when its
// marker says so, or when nobody knows and what is around it ran.
export function ranScopes(module: Module, hash: string, { ends, marks }: Report): string[] {
  const parentOf = (id: string): string => id.slice(0, id.lastIndexOf("."));
  const added = marks === null ? [] : marksOf(module, hash);
  const shifted = (end: number): number => added.reduce((sum, { at, text }) => (at < end ? sum + text.length : sum), end);
  const ran = new Set<string>([""]);
  for (const { id, end } of module.scopes) {
    if (end < 0 || !ends.has(shifted(end))) continue;
    const parts = id.split(".");
    parts.forEach((_, index) => ran.add(parts.slice(0, index + 1).join(".")));
  }
  module.scopes.forEach(({ id, branch }, index) => {
    if (branch && (marks === null ? ran.has(parentOf(id)) : marks.has(markNumber(hash, index)))) ran.add(id);
  });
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
