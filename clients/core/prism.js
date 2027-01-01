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

// node clients/core/prism.js: how the website colours code, for the apps. Every
// language in its Prism file goes into src/prism.json as data, and
// src/prism.rs reads code with it the way Prism does. The result is committed,
// so building an app needs no Node.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";

const HERE = import.meta.dirname;
export const PRISM_FILE = join(HERE, "src/prism.json");

/** The website's Prism, the same file. Without a page around it, it only reads. */
export function loadPrism() {
  const context = createContext({});
  runInContext(`${readFileSync(join(HERE, "../../public/js/vendor/prism.js"), "utf8")}\nglobalThis.Prism = Prism;`, context);
  return context.Prism;
}

/** `languages`: a name and which grammar. A grammar is [[token, patterns]], a pattern [source, flags, lookbehind, greedy, aliases, inside]. */
export function grammars() {
  const { languages } = loadPrism();
  const all = [];
  const numbers = new Map();
  const known = new Map();
  const sources = [];
  const source = (text) => {
    if (!known.has(text)) known.set(text, sources.push(text) - 1);
    return known.get(text);
  };
  const isPattern = (value) => Object.prototype.toString.call(value) === "[object RegExp]";
  function grammar(found) {
    if (numbers.has(found)) return numbers.get(found);
    const number = all.push(null) - 1;
    numbers.set(found, number);
    const { rest, ...own } = found;
    const tokens = Object.entries({ ...own, ...rest }).filter(([name, patterns]) => name !== "rest" && patterns);
    all[number] = tokens.map(([name, patterns]) => [name, [patterns].flat().map((pattern) => {
      const { pattern: regex, lookbehind = false, greedy = false, alias = [], inside } = isPattern(pattern) ? { pattern } : pattern;
      return [source(regex.source), regex.flags.replace(/[gy]/g, ""), Number(Boolean(lookbehind)), Number(Boolean(greedy)), [alias].flat(), inside ? grammar(inside) : null];
    })]);
    return number;
  }
  const named = Object.entries(languages).filter(([, value]) => typeof value === "object").map(([name, value]) => [name, grammar(value)]);
  return { languages: Object.fromEntries(named), sources, grammars: all };
}

export const prismFile = () => `${JSON.stringify(grammars())}\n`;

if (process.argv[1] === fileURLToPath(import.meta.url)) writeFileSync(PRISM_FILE, prismFile());
