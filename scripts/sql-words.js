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

// The words of some SQL, which is how scripts/affected-tests.js knows the tables
// a test can touch (scripts/schema-prints.js). On its own, and with no imports,
// because scripts/trace-inputs.js takes it into every test process.

export const EVERYTHING = "*";
const NAMED_PRAGMAS = new Set(["table_info", "table_xinfo", "index_list", "index_info", "index_xinfo", "foreign_key_list"]);
const SWITCHES = new Set(["foreign_keys", "defer_foreign_keys", "journal_mode", "synchronous"]);

// Text and comments, or a name in quotes: "a name", `a name` or [a name].
const QUOTED = /'(?:[^']|'')*'|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"((?:[^"]|"")*)"|`((?:[^`]|``)*)`|\[([^\]]*)\]/g;
const ONE_WORD = /^[\p{L}_][\p{L}\p{N}_$]*$/u;

// Every word in some SQL, quoted or not, or just "*" when it looks at the
// database as a whole.
export function wordsOf(sql) {
  const words = [...new Set(sql.toLowerCase().match(/[\p{L}_][\p{L}\p{N}_$]*/gu) ?? [])];
  const pragmas = [...sql.matchAll(/\bpragma(?:\s+(?:\w+\s*\.\s*)?|_)(\w+)(\s*\(\s*[^\s)])?/gi)];
  const wide = pragmas.some(([, name = "", argument]) =>
    !SWITCHES.has(name.toLowerCase()) && !(NAMED_PRAGMAS.has(name.toLowerCase()) && argument !== undefined));
  // One written in a way the line above can't read, such as PRAGMA "table_list".
  const unread = (sql.match(/\bpragma(?:\b|_)/gi) ?? []).length > pragmas.length;
  // A name in quotes can hold anything, and then it isn't one of the words.
  const oddName = [...sql.matchAll(QUOTED)].some(([, ...names]) => names.some((name) => name !== undefined && !ONE_WORD.test(name)));
  const inside = words.some((word) => (word.startsWith("sqlite_") && word !== "sqlite_version") || ["vacuum", "attach", "dbstat"].includes(word));
  return wide || unread || oddName || inside ? [EVERYTHING] : words;
}
