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

// Walks one screen's JavaScript and writes it in another language. Only the
// parts listed here exist; everything else stops with the line it stands on.
import { parse } from "acorn";
import { Untranslatable } from "./fault.js";

const OPERATORS = Object.freeze({
  "+": "add", "-": "subtract", "*": "multiply", "/": "divide", "%": "remainder",
  "<": "less", "<=": "lessOrSame", ">": "more", ">=": "moreOrSame", "===": "same", "!==": "different",
});
// Method -> [helper, fewest arguments, most arguments].
const METHODS = Object.freeze({
  slice: ["slice", 0, 2], join: ["join", 0, 1], includes: ["includes", 1, 1], concat: ["concat", 1, 1], indexOf: ["indexOf", 1, 1],
  trim: ["trim", 0, 0], toUpperCase: ["upper", 0, 0], toLowerCase: ["lower", 0, 0], split: ["split", 0, 1],
  startsWith: ["startsWith", 1, 1], endsWith: ["endsWith", 1, 1], padStart: ["padStart", 2, 2],
});
const LOOPS = Object.freeze({ map: "map", filter: "filter", find: "find", some: "some", every: "every" });
const MATH = Object.freeze({ floor: 1, ceil: 1, round: 1, abs: 1, min: 2, max: 2 });
const TURN_INTO = Object.freeze({ String: "toText", Number: "toNumber", Boolean: "isTruthy" });
/** What a piece can hear in an app. */
const EVENTS = Object.freeze(["click", "contextmenu", "input", "enter", "select"]);
const TOOLS = new Set(["el", "act"]);

export function emitModule(source, file, lang) {
  const stop = (message, node) => { throw new Untranslatable(message, file, node.loc?.start ?? node); };
  let tree;
  try {
    tree = parse(source, { ecmaVersion: 2024, sourceType: "module", locations: true });
  } catch (error) {
    throw new Untranslatable(error.message.replace(/ \(\d+:\d+\)$/, ""), file, error.loc ?? { line: 1, column: 0 });
  }

  /** const add = (a, b) => a + b at the top is a function like any other. */
  const asFunction = ({ id, init }) => {
    if (init?.type !== "ArrowFunctionExpression") return null;
    const lines = init.body.type === "BlockStatement" ? init.body : { type: "BlockStatement", body: [{ type: "ReturnStatement", argument: init.body }] };
    return { type: "FunctionDeclaration", id, params: init.params, body: lines, async: init.async };
  };

  // What each name means at the top of the file.
  const top = new Map();
  const declare = (scope, name, meaning, node) => {
    if (scope.has(name)) stop(`"${name}" already exists`, node);
    scope.set(name, meaning);
  };
  const declarations = [];
  for (const item of tree.body) {
    if (item.type === "ImportDeclaration") {
      for (const part of item.specifiers) {
        if (part.type !== "ImportSpecifier" || !TOOLS.has(part.imported.name) || part.local.name !== part.imported.name) stop("a screen can only import { el, act }", part);
        declare(top, part.local.name, { kind: "tool" }, part);
      }
      continue;
    }
    const open = item.type === "ExportNamedDeclaration";
    const inner = open ? item.declaration : item;
    if (inner?.type === "FunctionDeclaration") {
      if (inner.async || inner.generator) stop("a screen's functions can't be async or generators", inner);
      declare(top, inner.id.name, { kind: "function", arity: inner.params.length }, inner);
      declarations.push({ open, node: inner });
    } else if (inner?.type === "VariableDeclaration" && inner.kind === "const") {
      for (const part of inner.declarations) {
        if (part.id.type !== "Identifier") stop("a const at the top needs a plain name", part);
        const made = asFunction(part);
        if (made?.async) stop("a screen's functions can't be async or generators", part);
        declare(top, part.id.name, made ? { kind: "function", arity: made.params.length } : { kind: "constant" }, part);
        declarations.push({ open, node: made ?? part });
      }
    } else stop("only imports, functions and const can stand at the top of a screen", item);
  }

  let spare = 0;
  const child = (scope) => ({ parent: scope, names: new Map() });
  const lookup = (scope, name) => {
    for (let at = scope; at; at = at.parent) if (at.names.has(name)) return at.names.get(name);
    return null;
  };

  /** Statements that pull the names of a pattern out of `value`. */
  function unpack(pattern, value, scope) {
    if (pattern.type === "Identifier") {
      declare(scope.names, pattern.name, { kind: "value", as: lang.name(pattern.name) }, pattern);
      return [lang.keep(lang.name(pattern.name), value)];
    }
    if (pattern.type !== "ObjectPattern") stop("only a name or { a, b } can stand here", pattern);
    spare += 1;
    const whole = `from${spare}_`;
    return [lang.keep(whole, value), ...pattern.properties.flatMap((part) => {
      if (part.type !== "Property" || part.computed || part.key.type !== "Identifier") stop("this kind of { } can't be translated yet", part);
      return unpack(part.value, lang.helper("get", [lang.use(whole), lang.text(part.key.name)]), scope);
    })];
  }

  function parameters(params, scope) {
    const before = [];
    const names = params.map((param) => {
      if (param.type === "Identifier") {
        declare(scope.names, param.name, { kind: "value", as: lang.name(param.name) }, param);
        return lang.name(param.name);
      }
      spare += 1;
      const name = `given${spare}_`;
      before.push(...unpack(param, lang.use(name), scope));
      return name;
    });
    return { names, before };
  }

  const ends = (statements) => {
    const last = statements.at(-1);
    if (!last) return false;
    if (last.type === "ReturnStatement") return true;
    if (last.type === "BlockStatement") return ends(last.body);
    return last.type === "IfStatement" && Boolean(last.alternate) && ends([last.consequent]) && ends([last.alternate]);
  };
  const inner = (node, scope) => statements(node.type === "BlockStatement" ? node.body : [node], child(scope));

  function statements(list, scope) {
    return list.flatMap((node) => {
      if (node.type === "ReturnStatement") return [lang.answer(node.argument ? value(node.argument, scope) : lang.helper("missing", []))];
      if (node.type === "IfStatement") return [lang.when(test(node.test, scope), inner(node.consequent, scope), node.alternate ? inner(node.alternate, scope) : null)];
      if (node.type === "VariableDeclaration" && node.kind === "const") return node.declarations.flatMap((part) => {
        // The value first: a const can't use its own name.
        const made = value(part.init, scope);
        return unpack(part.id, made, scope);
      });
      return stop(node.type === "VariableDeclaration" ? "use const here" : "a screen can only use const, if and return", node);
    });
  }
  const body = (list, scope) => [...statements(list, scope), ...(ends(list) ? [] : [lang.answer(lang.helper("missing", []))])];

  /** An arrow (or one of the screen's own functions) as a callback that gets `count` values. */
  function callback(node, scope, count) {
    if (node?.type === "Identifier" && !lookup(scope, node.name)) {
      const known = top.get(node.name);
      const names = Array.from({ length: count }, (_, index) => `item${index}_`);
      if (known?.kind === "function") {
        const given = Array.from({ length: known.arity }, (_, index) => (index < count ? lang.use(names[index]) : lang.helper("missing", [])));
        return lang.each(names, [lang.answer(`${lang.name(node.name)}(${given.join(", ")})`)]);
      }
      if (!known && Object.hasOwn(TURN_INTO, node.name)) return lang.each(names, [lang.answer(lang.helper(TURN_INTO[node.name], [lang.use(names[0])]))]);
    }
    if (node?.type !== "ArrowFunctionExpression" || node.async) stop("an arrow function goes here, like (post) => ...", node ?? { line: 1, column: 0 });
    if (node.params.length > count) stop(`this function only gets ${count} values`, node.params[count]);
    const own = child(scope);
    const { names, before } = parameters(node.params, own);
    while (names.length < count) names.push(`unused${names.length}_`);
    const lines = node.body.type === "BlockStatement" ? body(node.body.body, own) : [lang.answer(value(node.body, own))];
    return lang.each(names, [...before, ...lines]);
  }

  /** () => act.openPost(post.id) becomes data: what to do and with what. The app does it on a click. */
  function handler(node, scope) {
    if (node.type !== "ArrowFunctionExpression" || node.params.length) stop("write a handler as () => act.something(...)", node);
    const calls = node.body.type === "BlockStatement"
      ? node.body.body.map((line) => (line.type === "ExpressionStatement" ? line.expression : stop("a handler can only call act.something(...)", line)))
      : [node.body];
    return lang.list(calls.map((call) => {
      const { callee } = call;
      const known = call.type === "CallExpression" && callee.type === "MemberExpression" && !callee.computed && callee.object.name === "act" && top.get("act")?.kind === "tool";
      if (!known) stop("a handler can only call act.something(...)", call);
      return lang.object([["do", lang.text(callee.property.name)], ["with", items(call.arguments, scope)]]);
    }));
  }

  /** A list, with ...spreads joined in. */
  function items(nodes, scope) {
    if (!nodes.some((node) => node?.type === "SpreadElement")) return lang.list(nodes.map((node) => value(node ?? stop("a list can't have holes", nodes.find(Boolean)), scope)));
    return nodes.reduce((sofar, node) => lang.helper("spread", [sofar, node.type === "SpreadElement" ? value(node.argument, scope) : lang.list([value(node, scope)])]), lang.list([]));
  }

  function keyOf(part) {
    if (part.type !== "Property" || part.computed || part.method || part.kind !== "init") stop("this kind of { } can't be translated yet", part);
    return part.key.type === "Identifier" ? part.key.name : String(part.key.value);
  }

  function object(node, scope, read = value) {
    const pieces = [];
    let entries = [];
    for (const part of node.properties) {
      if (part.type === "SpreadElement") {
        pieces.push(lang.object(entries), value(part.argument, scope));
        entries = [];
      } else entries.push([keyOf(part), read(part.value, scope, keyOf(part))]);
    }
    if (!pieces.length) return lang.object(entries);
    return [...pieces, lang.object(entries)].reduce((sofar, piece) => lang.helper("merge", [sofar, piece]));
  }

  function element(node, scope) {
    const [tag, options, ...children] = node.arguments;
    if (tag?.type !== "Literal" || typeof tag.value !== "string") stop('el() starts with a tag, like el("p", ...)', node);
    if (options && options.type !== "ObjectExpression") stop("el()'s second part is its { options }, even when empty", options);
    const made = options ? object(options, scope, (part, own, key) => {
      if (key !== "on") return value(part, own);
      if (part.type !== "ObjectExpression") stop("write on as { click: () => act.something(...) }", part);
      const strange = part.properties.find((event) => event.type !== "Property" || !EVENTS.includes(keyOf(event)));
      if (strange) stop(`an app doesn't know "${strange.key?.name ?? strange.key?.value ?? "..."}": use click, contextmenu, input or enter`, strange);
      return object(part, own, handler);
    }) : lang.object([]);
    return lang.helper("el", [lang.text(tag.value), made, items(children, scope)]);
  }

  function call(node, scope) {
    const { callee } = node;
    const plain = () => node.arguments.map((part) => (part.type === "SpreadElement" ? stop("... can't be used in this call", part) : value(part, scope)));
    if (callee.type === "Identifier" && !lookup(scope, callee.name)) {
      const known = top.get(callee.name);
      if (callee.name === "el" && known?.kind === "tool") return element(node, scope);
      if (known?.kind === "function") {
        const args = plain();
        if (args.length > known.arity) stop(`${callee.name} takes ${known.arity} values`, node);
        while (args.length < known.arity) args.push(lang.helper("missing", []));
        return `${lang.name(callee.name)}(${args.join(", ")})`;
      }
      if (!known && Object.hasOwn(TURN_INTO, callee.name) && node.arguments.length === 1) {
        return lang.helper(TURN_INTO[callee.name], plain());
      }
    }
    if (callee.type !== "MemberExpression" || callee.computed || callee.optional || node.optional) stop("this call can't be translated yet", node);
    const method = callee.property.name;
    if (callee.object.name === "Math" && !lookup(scope, "Math")) {
      if (!Object.hasOwn(MATH, method) || node.arguments.length !== MATH[method]) stop(`Math.${method} can't be used like this`, node);
      return lang.helper(method, plain());
    }
    if (callee.object.name === "act" && top.get("act")?.kind === "tool") stop("act only works inside on: { click: () => ... }", node);
    const on = value(callee.object, scope);
    if (Object.hasOwn(LOOPS, method)) {
      if (node.arguments.length !== 1) stop(`.${method}() takes one function`, node);
      return lang.helper(LOOPS[method], [on, callback(node.arguments[0], scope, 2)]);
    }
    if (!Object.hasOwn(METHODS, method)) stop(`.${method}() can't be translated yet`, callee.property);
    const [helper, fewest, most] = METHODS[method];
    const args = plain();
    if (args.length < fewest || args.length > most) stop(`.${method}() can't be used with ${args.length} values`, node);
    while (args.length < most) args.push(lang.helper("missing", []));
    return lang.helper(helper, [on, ...args]);
  }

  const emptyish = (node) => (node.type === "Literal" && node.value === null && !node.regex && !node.bigint);

  const EXPRESSIONS = {
    Literal(node) {
      if (node.regex || node.bigint) stop("regular expressions and big numbers can't be translated", node);
      if (node.value === null) return lang.helper("nothing", []);
      if (typeof node.value === "string") {
        if (!node.value.isWellFormed()) stop("this text has half an emoji in it", node);
        return lang.text(node.value);
      }
      return typeof node.value === "number" ? lang.number(node.value) : lang.helper(node.value ? "yes" : "no", []);
    },
    Identifier(node, scope) {
      const local = lookup(scope, node.name);
      if (local) return lang.use(local.as);
      if (top.get(node.name)?.kind === "constant") return `${lang.name(node.name)}()`;
      if (node.name === "undefined") return lang.helper("missing", []);
      return stop(`"${node.name}" isn't something a screen can use`, node);
    },
    TemplateLiteral: (node, scope) => lang.helper("glue", [lang.list(node.quasis.flatMap((part, index) => [
      ...(part.value.cooked ? [lang.text(part.value.cooked)] : []),
      ...(index < node.expressions.length ? [value(node.expressions[index], scope)] : []),
    ]))]),
    ArrayExpression: (node, scope) => items(node.elements, scope),
    ObjectExpression: (node, scope) => object(node, scope),
    ConditionalExpression: (node, scope) => lang.either(test(node.test, scope), value(node.consequent, scope), value(node.alternate, scope)),
    LogicalExpression: (node, scope) => lang.helper({ "&&": "both", "||": "either", "??": "fallback" }[node.operator], [value(node.left, scope), lang.later(value(node.right, scope))]),
    UnaryExpression(node, scope) {
      if (node.operator === "-" && node.argument.type === "Literal" && typeof node.argument.value === "number") return lang.number(-node.argument.value);
      const helper = { "!": "not", "-": "negative", "+": "toNumber" }[node.operator];
      return helper ? lang.helper(helper, [value(node.argument, scope)]) : stop(`"${node.operator}" can't be translated yet`, node);
    },
    BinaryExpression(node, scope) {
      if (node.operator === "==" || node.operator === "!=") {
        if (!emptyish(node.right)) stop("use === here (== only works with null)", node);
        const empty = lang.helper("isEmpty", [value(node.left, scope)]);
        return node.operator === "==" ? empty : lang.helper("not", [empty]);
      }
      if (!Object.hasOwn(OPERATORS, node.operator)) stop(`"${node.operator}" can't be translated yet`, node);
      return lang.helper(OPERATORS[node.operator], [value(node.left, scope), value(node.right, scope)]);
    },
    MemberExpression: (node, scope) => lang.helper("get", [value(node.object, scope), node.computed ? value(node.property, scope) : lang.text(node.property.name)]),
    ChainExpression: (node, scope) => value(node.expression, scope),
    CallExpression: call,
  };

  function value(node, scope) {
    if (!node) return lang.helper("missing", []);
    return Object.hasOwn(EXPRESSIONS, node.type) ? EXPRESSIONS[node.type](node, scope) : stop(`this (${node.type}) can't be translated yet`, node);
  }
  const test = (node, scope) => lang.truthy(value(node, scope));

  return declarations.map(({ open, node }) => {
    if (node.type === "VariableDeclarator") return lang.fn(lang.name(node.id.name), [], [lang.answer(value(node.init, null))], open);
    const scope = child(null);
    const { names, before } = parameters(node.params, scope);
    return lang.fn(lang.name(node.id.name), names, [...before, ...body(node.body.body, scope)], open);
  }).join("\n\n");
}
