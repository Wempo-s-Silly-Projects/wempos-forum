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

// Reads SQLite SQL into tokens and statements, so a word in a comment, a
// string or a trigger body is never mistaken for a statement of its own.
// Token rules: https://www.sqlite.org/lang_expr.html and
// https://www.sqlite.org/lang_comment.html

const CLOSERS = { "'": "'", "\"": "\"", "`": "`", "[": "]" };
const SPACE = /[\s\uFEFF]+/y;
const WORD = /[A-Za-z_\u0080-\uFFFF][\w$\u0080-\uFFFF]*/y;
const NUMBER = /0[xX][0-9a-fA-F_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d+)?/y;
const TEXT_LENGTH = 90;

function matchAt(pattern, sql, at) {
  pattern.lastIndex = at;
  return pattern.exec(sql)?.[0] ?? null;
}

// '…', "…" and `…` double their quote to escape it; […] can't be escaped.
function readQuoted(sql, at, open) {
  const close = CLOSERS[open] ?? open;
  let end = at + 1;
  for (;;) {
    end = sql.indexOf(close, end);
    if (end === -1) return { kind: "broken", value: "", end: sql.length };
    if (open === "[" || sql[end + 1] !== close) break;
    end += 2;
  }
  const inside = sql.slice(at + 1, end);
  if (open === "'") return { kind: "string", value: inside.replaceAll("''", "'"), end: end + 1 };
  return { kind: "quoted", value: inside.replaceAll(close + close, close).toLowerCase(), end: end + 1 };
}

function readComment(sql, at) {
  if (sql.startsWith("--", at)) {
    const newline = sql.indexOf("\n", at);
    const end = newline === -1 ? sql.length : newline;
    return { kind: "comment", value: sql.slice(at, end), end };
  }
  if (!sql.startsWith("/*", at)) return null;
  const close = sql.indexOf("*/", at + 2);
  if (close === -1) return { kind: "broken", value: "", end: sql.length };
  return { kind: "comment", value: sql.slice(at, close + 2), end: close + 2 };
}

function readToken(sql, at) {
  const char = sql[at] ?? "";
  if (char in CLOSERS) return readQuoted(sql, at, char);
  const comment = readComment(sql, at);
  if (comment) return comment;
  const word = matchAt(WORD, sql, at);
  if (word) return { kind: "word", value: word.toLowerCase(), end: at + word.length };
  const number = matchAt(NUMBER, sql, at);
  if (number) return { kind: "number", value: number, end: at + number.length };
  return { kind: "symbol", value: char, end: at + 1 };
}

export function tokenize(sql) {
  const tokens = [];
  let at = 0;
  let line = 1;
  const moveTo = (end) => {
    line += sql.slice(at, end).split("\n").length - 1;
    at = end;
  };
  while (at < sql.length) {
    const space = matchAt(SPACE, sql, at);
    if (space) {
      moveTo(at + space.length);
      continue;
    }
    const read = readToken(sql, at);
    tokens.push({ ...read, start: at, line });
    moveTo(read.end);
  }
  return tokens;
}

export function isWord(token, ...words) {
  return token?.kind === "word" && words.includes(token.value);
}

export function isSymbol(token, symbol) {
  return token?.kind === "symbol" && token.value === symbol;
}

function startsTrigger(tokens) {
  if (!isWord(tokens[0], "create")) return false;
  return isWord(tokens[isWord(tokens[1], "temp", "temporary") ? 2 : 1], "trigger");
}

// How many BEGIN/CASE blocks are open after this token. `new.end` is a column.
function nextDepth(depth, token, before) {
  if (isSymbol(before, ".")) return depth;
  if (depth === 0) return isWord(token, "begin") ? 1 : 0;
  if (isWord(token, "case")) return depth + 1;
  return isWord(token, "end") ? depth - 1 : depth;
}

function toStatement(sql, tokens, unfinished) {
  const [first] = tokens;
  const last = tokens.at(-1);
  const text = sql.slice(first?.start ?? 0, last?.end ?? 0).replace(/--[^\n]*/g, "").replace(/\s+/g, " ");
  return {
    tokens,
    line: first?.line ?? 1,
    text: text.length > TEXT_LENGTH ? `${text.slice(0, TEXT_LENGTH)}…` : text,
    broken: unfinished || tokens.some(({ kind }) => kind === "broken"),
  };
}

export function statements(sql, tokens = tokenize(sql)) {
  const found = [];
  let current = [];
  let depth = 0;
  for (const token of tokens) {
    if (token.kind === "comment") continue;
    if (isSymbol(token, ";") && depth === 0) {
      if (current.length) found.push(toStatement(sql, current, false));
      current = [];
      continue;
    }
    if (startsTrigger(current)) depth = nextDepth(depth, token, current.at(-1));
    current.push(token);
  }
  if (current.length) found.push(toStatement(sql, current, depth > 0));
  return found;
}
