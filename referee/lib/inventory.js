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

// Route inventory, read from a build's source the way a person would: every
// path string and every anchored path regex in the worker, the API handlers
// and the client router. There is no route table to lean on (docs/api.md
// lists five), so this scan is the table. Patterns are turned into concrete
// example paths by examplesFor().
import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import { uuid } from "./outcasts.js";

const SOURCE_EXT = /\.(ts|js|mjs)$/;
const SKIP_DIR = new Set(["node_modules", "vendor", "tests", "test", "locales", "ai"]);

function walk(dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (!SKIP_DIR.has(name)) walk(full, out);
    } else if (SOURCE_EXT.test(name) && !name.endsWith(".d.ts") && !name.includes(".test.")) {
      out.push(full);
    }
  }
  return out;
}

export function sourceFiles(root) {
  const files = [];
  for (const entry of ["worker.ts", "worker.js"]) if (existsSync(join(root, entry))) files.push(join(root, entry));
  files.push(...walk(join(root, "api")));
  files.push(...walk(join(root, "api", "ai")).filter((f) => !files.includes(f)));
  for (const router of ["src/client/router.ts", "public/js/router.js", "public/js/shared/router.js", "public/js/app/router.js"]) {
    if (existsSync(join(root, router))) files.push(join(root, router));
  }
  return files;
}

// Path-looking string literals: "/api/...", top-level pages and agent files.
const STRING_ROUTE = /["'`](\/(?:api\/[A-Za-z0-9_./:-]*|mcp|a2a|feed\.xml|llms(?:-full)?\.txt|robots\.txt|sitemap[a-z0-9-]*\.xml|\.well-known\/[A-Za-z0-9_.-]+|[a-z][a-z0-9-]*(?:\/[a-z][a-z0-9-]*)?))["'`]/g;
// Anchored regex literals that start with a slash: /^\/.../flags
const REGEX_ROUTE = /\/\^\\\/((?:\\.|\[(?:\\.|[^\]\\])*\]|[^/\\\n[])*)\/([a-z]*)/g;

const NOT_ROUTES = /(?:^\/(?:js|css|img|fonts|emoji|locales|vendor|icons|anubis|assets|static)\b)|(?:\.(?:css|js|png|svg|webp|woff2?|json|mp3|ico|map|html)$)/;

export function scanRoutes(root) {
  const strings = new Map();
  const prefixes = new Set(); // written with a slash at the end: something follows
  const regexes = new Map();
  for (const file of sourceFiles(root)) {
    const text = readFileSync(file, "utf8");
    const rel = relative(root, file);
    for (const match of text.matchAll(STRING_ROUTE)) {
      const path = match[1].replace(/\/+$/, "") || "/";
      if (NOT_ROUTES.test(path) || path.includes("//")) continue;
      if (!path.startsWith("/api/") && !/(?:===|==|has\(|case |\[|,\s*$|^\s*")/.test(text.slice(Math.max(0, match.index - 12), match.index))) continue;
      if (!strings.has(path)) strings.set(path, new Set());
      strings.get(path).add(rel);
      if (match[1] !== path) prefixes.add(path);
    }
    for (const match of text.matchAll(REGEX_ROUTE)) {
      const source = "^\\/" + match[1];
      if (/^\^\\\/\(\.\+\)|\\s|\\\\/.test(source)) continue;
      let re;
      try { re = new RegExp(source, match[2].replace(/[gy]/g, "")); } catch { continue; }
      if (re.test("/")) continue;
      if (!regexes.has(source)) regexes.set(source, { flags: match[2].replace(/[gy]/g, ""), files: new Set() });
      regexes.get(source).files.add(rel);
    }
  }
  const patterns = [];
  for (const [path, files] of [...strings].sort()) patterns.push({ id: "S " + path, kind: "string", path, ...(prefixes.has(path) ? { prefix: true } : {}), files: [...files].sort() });
  for (const [source, { flags, files }] of [...regexes].sort()) {
    patterns.push({ id: "R " + source, kind: "regex", source, flags, files: [...files].sort() });
  }
  return patterns;
}

// --- example paths from a regex ------------------------------------------

// A tiny regex walker that produces a few concrete strings for a pattern:
// every alternative of a group, optional parts both present and absent,
// digit runs as given ids. Enough for route regexes; not a full engine.
function parse(source) {
  let i = 0;
  function parseAlt() {
    const branches = [[]];
    while (i < source.length && source[i] !== ")") {
      if (source[i] === "|") { branches.push([]); i += 1; continue; }
      const atom = parseAtom();
      if (atom) branches[branches.length - 1].push(parseQuant(atom));
    }
    return { type: "alt", branches };
  }
  function parseQuant(atom) {
    const c = source[i];
    let min = 1;
    let max = 1;
    if (c === "?") { min = 0; max = 1; i += 1; } else if (c === "*") { min = 0; max = Infinity; i += 1; } else if (c === "+") { min = 1; max = Infinity; i += 1; } else if (c === "{") {
      const m = /^\{(\d+)(,(\d*))?\}/.exec(source.slice(i));
      if (m) {
        min = Number(m[1]);
        max = m[2] ? (m[3] ? Number(m[3]) : Infinity) : min;
        i += m[0].length;
      }
    }
    if (source[i] === "?") i += 1; // lazy
    return min === 1 && max === 1 ? atom : { type: "rep", atom, min, max };
  }
  function parseClass() {
    i += 1;
    let negate = false;
    if (source[i] === "^") { negate = true; i += 1; }
    let body = "";
    while (i < source.length && source[i] !== "]") {
      if (source[i] === "\\") { body += source.slice(i, i + 2); i += 2; } else { body += source[i]; i += 1; }
    }
    i += 1;
    return { type: "class", body, negate };
  }
  function parseAtom() {
    const c = source[i];
    if (c === "^" || c === "$") { i += 1; return null; }
    if (c === "(") {
      i += 1;
      let capture = true;
      if (source[i] === "?") {
        if (source[i + 1] === "=" || source[i + 1] === "!") {
          // lookahead: skip it
          let depth = 1;
          i += 2;
          while (i < source.length && depth > 0) {
            if (source[i] === "\\") i += 2;
            else { if (source[i] === "(") depth += 1; if (source[i] === ")") depth -= 1; i += 1; }
          }
          return null;
        }
        if (source[i + 1] === "<") { i = source.indexOf(">", i) + 1; } else i += 2;
        capture = false;
      }
      const inner = parseAlt();
      i += 1;
      return { type: "group", inner, capture };
    }
    if (c === "[") return parseClass();
    if (c === "\\") {
      const e = source[i + 1];
      i += 2;
      if (e === "d") return { type: "class", body: "0-9", negate: false };
      if (e === "w") return { type: "class", body: "a-z0-9_", negate: false };
      if (e === "b" || e === "B") return null;
      return { type: "lit", text: e };
    }
    if (c === ".") { i += 1; return { type: "class", body: "a-z", negate: false }; }
    i += 1;
    return { type: "lit", text: c };
  }
  return parseAlt();
}

// Seeded board slugs and usernames (lib/world.js), tried before made-up words.
export const WORDS = ["general", "alice"];

const UUID_LENGTH = 36;

// What to put where a class repeats: ids for digit runs, a word otherwise.
function fillClass(node, count, ids) {
  const { body, negate } = node;
  const n = Math.max(count, 1);
  if (!negate && /^(0-9|\\d)$/.test(body)) return ids.map((id) => String(id));
  if (!negate && /^1-9$/.test(body)) return ids.map((id) => String(id)[0]);
  if (!negate && body.includes("0-9a-f") && !body.includes("g")) {
    return n === UUID_LENGTH ? ids.map(uuid) : ["0".repeat(n)];
  }
  if (!negate && /^0-9A-F$/.test(body)) return ["0".repeat(n)];
  let alphabet;
  if (negate) alphabet = "a";
  else if (/a-z/.test(body)) alphabet = "a";
  else if (/A-Z/.test(body)) alphabet = "A";
  else if (/0-9/.test(body)) alphabet = "1";
  else alphabet = body.replace(/\\/g, "")[0] ?? "a";
  if (alphabet !== "a") return [alphabet.repeat(n)];
  // Real names from the seeded world first, so slugs and usernames hit rows.
  return [...WORDS.filter((word) => word.length >= n), "x".repeat(n)];
}

function expand(node, ids, limit) {
  switch (node.type) {
    case "alt": {
      const out = [];
      for (const branch of node.branches) {
        let acc = [""];
        for (const part of branch) {
          const next = [];
          for (const prefix of acc) for (const s of expand(part, ids, limit)) if (next.length < limit) next.push(prefix + s);
          acc = next;
        }
        out.push(...acc);
      }
      return [...new Set(out)].slice(0, limit);
    }
    case "group": return expand(node.inner, ids, limit);
    case "lit": return [node.text];
    case "class": return fillClass(node, 1, ids).slice(0, 1);
    case "rep": {
      if (node.atom.type === "class") {
        const len = Math.max(node.min, node.max === Infinity ? 0 : 0);
        const digits = /^(0-9|\\d)$/.test(node.atom.body) && !node.atom.negate;
        const hexish = /0-9a-f|0-9A-F/.test(node.atom.body);
        const want = digits ? 1 : hexish ? Math.max(node.min, node.max === Infinity ? 36 : node.max) : Math.max(node.min, 4);
        const opts = fillClass(node.atom, Math.max(want, len), ids);
        return node.min === 0 ? ["", ...opts].slice(0, limit) : opts;
      }
      const inner = expand(node.atom, ids, limit);
      if (node.min === 0) return ["", ...inner].slice(0, limit);
      return inner;
    }
    default: return [""];
  }
}

export function examplesFor(pattern, ids = [1, 2, 999999], limit = 6) {
  if (pattern.kind === "string") return [pattern.path];
  let tree;
  try { tree = parse(pattern.source.replace(/^\^\\\//, "^/")); } catch { return []; }
  const re = new RegExp(pattern.source, pattern.flags);
  const out = [];
  for (const candidate of expand(tree, ids, 40)) {
    let path = candidate;
    if (!path.startsWith("/")) path = "/" + path;
    if (re.test(path) && !out.includes(path)) out.push(path);
    if (out.length >= limit) break;
  }
  return out;
}
