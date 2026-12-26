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

// Small readers over a statement's tokens: names, nesting, clauses.
import { isSymbol, isWord, type Token } from "./sql-tokens.ts";

export class Cursor {
  readonly #tokens: readonly Token[];
  #at = 0;
  constructor(tokens: readonly Token[]) {
    this.#tokens = tokens;
  }

  get token(): Token | undefined {
    return this.#tokens[this.#at];
  }

  rest(): readonly Token[] {
    return this.#tokens.slice(this.#at);
  }

  // Steps over these words when they come next, all of them or none.
  skip(...words: readonly string[]): boolean {
    if (!words.every((word, index) => isWord(this.#tokens[this.#at + index], word))) return false;
    this.#at += words.length;
    return true;
  }

  skipAny(...words: readonly string[]): string | null {
    const { token } = this;
    if (!token || !isWord(token, ...words)) return null;
    this.#at += 1;
    return token.value;
  }

  // A table, index or column name; `main.` in front of it is dropped.
  name(): string {
    const first = this.#nameToken();
    if (!isSymbol(this.token, ".")) return first;
    this.#at += 1;
    return this.#nameToken();
  }

  #nameToken(): string {
    const { token } = this;
    if (!token || !["word", "quoted", "string"].includes(token.kind)) throw new Error("a name is missing");
    this.#at += 1;
    return token.value.toLowerCase();
  }
}

// The tokens outside every pair of parentheses.
export function outside(tokens: readonly Token[]): readonly Token[] {
  let depth = 0;
  return tokens.filter((token) => {
    if (isSymbol(token, ")")) depth -= 1;
    const out = depth === 0;
    if (isSymbol(token, "(")) depth += 1;
    return out;
  });
}

// From an opening parenthesis to its partner, without the two themselves.
export function group(tokens: readonly Token[], open: number): readonly Token[] {
  let depth = 0;
  for (let at = open; at < tokens.length; at += 1) {
    if (isSymbol(tokens[at], "(")) depth += 1;
    if (isSymbol(tokens[at], ")")) depth -= 1;
    if (depth === 0) return tokens.slice(open + 1, at);
  }
  return tokens.slice(open + 1);
}

export function splitCommas(tokens: readonly Token[]): readonly (readonly Token[])[] {
  const parts: Token[][] = [[]];
  let depth = 0;
  for (const token of tokens) {
    if (isSymbol(token, "(")) depth += 1;
    if (isSymbol(token, ")")) depth -= 1;
    if (isSymbol(token, ",") && depth === 0) parts.push([]);
    else parts.at(-1)?.push(token);
  }
  return parts.filter((part) => part.length > 0);
}

// Are these words next to each other anywhere in the tokens?
export function hasPhrase(tokens: readonly Token[], ...words: readonly string[]): boolean {
  return tokens.some((_, at) => words.every((word, index) => isWord(tokens[at + index], word)));
}

// The part after a keyword (outside parentheses), up to one of the others.
export function clause(tokens: readonly Token[], keyword: string, ...until: readonly string[]): readonly Token[] | null {
  let depth = 0;
  let from = -1;
  for (const [at, token] of tokens.entries()) {
    if (isSymbol(token, ")")) depth -= 1;
    if (depth === 0 && from === -1 && isWord(token, keyword)) from = at + 1;
    else if (depth === 0 && from !== -1 && isWord(token, ...until)) return tokens.slice(from, at);
    if (isSymbol(token, "(")) depth += 1;
  }
  return from === -1 ? null : tokens.slice(from);
}

const NOT_NAMES = [
  "true", "false", "null", "and", "or", "not", "is", "in", "between", "like", "glob", "escape", "case", "when", "then",
  "else", "end", "collate", "nocase", "binary", "rtrim", "cast", "as", "text", "integer", "real", "blob", "distinct", "from",
];

// Column and table names in an expression; functions and keywords left out.
export function namesIn(tokens: readonly Token[]): readonly string[] {
  return tokens.filter((token, at) => {
    if (token.kind === "quoted") return true;
    return token.kind === "word" && !NOT_NAMES.includes(token.value) && !isSymbol(tokens[at + 1], "(");
  }).map(({ value }) => value);
}

// Up to the comma or the closing parenthesis that ends this column.
function toColumnEnd(tokens: readonly Token[]): readonly Token[] {
  let depth = 0;
  const end = tokens.findIndex((token) => {
    if (depth === 0 && (isSymbol(token, ",") || isSymbol(token, ")"))) return true;
    if (isSymbol(token, "(")) depth += 1;
    if (isSymbol(token, ")")) depth -= 1;
    return false;
  });
  return end === -1 ? tokens : tokens.slice(0, end);
}

export interface Reference {
  readonly table: string;
  // Deleting the row it points to works: the reference goes away with it.
  readonly letsGo: boolean;
}

export function references(tokens: readonly Token[]): readonly Reference[] {
  return tokens.flatMap((token, at) => {
    if (!isWord(token, "references")) return [];
    const table = tokens[at + 1]?.value ?? "";
    let next = at + 2;
    if (isSymbol(tokens[next], "(")) next += group(tokens, next).length + 2;
    const own = toColumnEnd(tokens.slice(next));
    const letsGo = [["cascade"], ["set", "null"], ["set", "default"]].some((action) => hasPhrase(own, "on", "delete", ...action));
    return [{ table, letsGo }];
  });
}
