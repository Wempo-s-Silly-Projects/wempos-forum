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

// Streaming reader for MySQL dumps: mysqldump, phpMyAdmin / cPanel
// "Export", and phpBB's own ACP backup. It runs in the owner's browser on a
// file that can be hundreds of MB, so it never holds more than one SQL
// statement at a time, and an INSERT into a table nobody asked for is
// skipped without being kept at all.
//
// Only standard web APIs (TextDecoder, DecompressionStream, ReadableStream):
// no Node, no Worker bindings.
//
// What it understands:
//   CREATE TABLE  -> the column order, so `INSERT INTO t VALUES (...)`
//                    without a column list can still be read
//   INSERT / REPLACE [IGNORE] INTO t [(cols)] VALUES (...),(...)
//   'strings' and "strings" with \' \" \\ \n \r \t \0 \Z \b escapes and ''
//   doubling, NULL, numbers, 0x.. and X'..' hex, b'..' bits, _binary / _utf8mb4
//   introducers, UNHEX('..') and a few more calls, `backtick`, "ansi" and
//   db.table names; what follows the rows (ON DUPLICATE KEY ...) is ignored
//   -- and # line comments, /* */ and /*!40101 ... */ comments (skipped:
//   dumps only put SET and ALTER statements in those)
// Statements may be cut anywhere by the chunking.

import { utf8OrLegacy } from "./legacy-text.js";

const MODE_NORMAL = 0;
const MODE_SQUOTE = 1;
const MODE_DQUOTE = 2;
const MODE_BACKTICK = 3;
const MODE_LINE_COMMENT = 4;
const MODE_BLOCK_COMMENT = 5;

/** Splits SQL text into statements. Feed chunks with push(), then end(). */
export class StatementSplitter {
  mode = MODE_NORMAL;
  escape = false;
  carry = "";
  buf = "";
  decision = "undecided";
  decide;

  constructor(decide = () => "keep") {
    this.decide = decide;
  }

  push(chunk) {
    return this.run(this.carry + chunk, false);
  }

  end() {
    const out = this.run(this.carry, true);
    if (this.decision !== "skip" && this.buf.trim() !== "") {
      const last = this.buf;
      this.buf = "";
      if (this.decide(last, true) === "keep") out.push(last);
    }
    return out;
  }

  run(s, final) {
    const out = [];
    let segStart = 0;
    let i = 0;
    const n = s.length;
    this.carry = "";
    for (; i < n; i += 1) {
      const c = s.charCodeAt(i);
      if (this.mode === MODE_NORMAL) {
        if (c === 59 /* ; */) {
          const stmt = this.decision === "skip" ? "" : this.buf + s.slice(segStart, i);
          if (stmt !== "" && this.decide(stmt, true) === "keep") out.push(stmt);
          this.buf = "";
          this.decision = "undecided";
          segStart = i + 1;
        } else if (c === 39 /* ' */) this.mode = MODE_SQUOTE;
        else if (c === 34 /* " */) this.mode = MODE_DQUOTE;
        else if (c === 96 /* ` */) this.mode = MODE_BACKTICK;
        else if (c === 35 /* # */) this.mode = MODE_LINE_COMMENT;
        else if (c === 45 /* - */ || c === 47 /* / */) {
          const need = c === 45 ? 2 : 1;
          if (i + need >= n && !final) break;
          if (c === 45 && s.charCodeAt(i + 1) === 45 && (i + 2 >= n || s.charCodeAt(i + 2) <= 32)) {
            this.mode = MODE_LINE_COMMENT;
          } else if (c === 47 && s.charCodeAt(i + 1) === 42 /* * */) {
            this.mode = MODE_BLOCK_COMMENT;
            i += 1;
          }
        }
      } else if (this.mode === MODE_SQUOTE || this.mode === MODE_DQUOTE) {
        if (this.escape) this.escape = false;
        else if (c === 92 /* \ */) this.escape = true;
        else if (c === (this.mode === MODE_SQUOTE ? 39 : 34)) this.mode = MODE_NORMAL;
      } else if (this.mode === MODE_BACKTICK) {
        if (c === 96) this.mode = MODE_NORMAL;
      } else if (this.mode === MODE_LINE_COMMENT) {
        if (c === 10 || c === 13) this.mode = MODE_NORMAL;
      } else if (c === 42 /* * */) {
        if (i + 1 >= n && !final) break;
        if (s.charCodeAt(i + 1) === 47) {
          this.mode = MODE_NORMAL;
          i += 1;
        }
      }
    }
    if (i < n) this.carry = s.slice(i);
    if (this.decision !== "skip") {
      this.buf += s.slice(segStart, i);
      if (this.decision === "undecided") {
        this.decision = this.decide(this.buf, false);
        if (this.decision === "skip") this.buf = "";
      }
    }
    return out;
  }
}

// ---------------------------------------------------------------- lexer

const KEY_WORDS = new Set(["PRIMARY", "KEY", "INDEX", "UNIQUE", "CONSTRAINT", "FULLTEXT", "SPATIAL", "FOREIGN", "CHECK", "PERIOD"]);
const INSERT_MODIFIERS = new Set(["LOW_PRIORITY", "DELAYED", "HIGH_PRIORITY", "IGNORE"]);
const hexDecoder = new TextDecoder("utf-8");

function isWordChar(c) {
  return (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36 || c > 127;
}

class Lexer {
  pos = 0;
  src;
  constructor(src) {
    this.src = src;
  }

  /** Skip whitespace and comments. */
  space() {
    const s = this.src;
    for (;;) {
      const c = s.charCodeAt(this.pos);
      if (c <= 32 && this.pos < s.length) this.pos += 1;
      else if (c === 35 || (c === 45 && s.charCodeAt(this.pos + 1) === 45 && (s.charCodeAt(this.pos + 2) <= 32 || this.pos + 2 >= s.length))) {
        const nl = s.indexOf("\n", this.pos);
        this.pos = nl === -1 ? s.length : nl + 1;
      } else if (c === 47 && s.charCodeAt(this.pos + 1) === 42) {
        const close = s.indexOf("*/", this.pos + 2);
        this.pos = close === -1 ? s.length : close + 2;
      } else return;
    }
  }

  atEnd() {
    this.space();
    return this.pos >= this.src.length;
  }

  peek() {
    this.space();
    return this.src[this.pos] ?? "";
  }

  eat(ch) {
    if (this.peek() !== ch) return false;
    this.pos += 1;
    return true;
  }

  expect(ch) {
    if (!this.eat(ch)) throw new Error(`SQL: expected "${ch}" at ${this.pos}`);
  }

  /** A bare word, or '' . `touchesEnd` tells if it ran into the end. */
  word() {
    this.space();
    const start = this.pos;
    while (this.pos < this.src.length && isWordChar(this.src.charCodeAt(this.pos))) this.pos += 1;
    return { text: this.src.slice(start, this.pos), touchesEnd: this.pos >= this.src.length };
  }

  /** A `quoted`, "quoted" (--compatible=ansi) or bare identifier; null if
   *  unfinished or absent. */
  ident() {
    this.space();
    const q = this.src[this.pos];
    if (q === "`" || q === '"') {
      let name = "";
      let at = this.pos + 1;
      for (;;) {
        const close = this.src.indexOf(q, at);
        if (close === -1) return null;
        name += this.src.slice(at, close);
        if (this.src[close + 1] === q) {
          name += q;
          at = close + 2;
        } else {
          this.pos = close + 1;
          return { name, touchesEnd: this.pos >= this.src.length };
        }
      }
    }
    const w = this.word();
    return w.text === "" ? null : { name: w.text, touchesEnd: w.touchesEnd };
  }

  /** db.table or table; the last part is the name. */
  tableName() {
    let id = this.ident();
    while (id && !id.touchesEnd && this.src[this.pos] === ".") {
      this.pos += 1;
      id = this.ident();
    }
    return id;
  }

  /** A quoted string body; the lexer sits on the opening quote. */
  string() {
    const s = this.src;
    const q = s[this.pos];
    let at = this.pos + 1;
    let out = "";
    for (;;) {
      let next = at;
      while (next < s.length && s[next] !== q && s[next] !== '\\') next += 1;
      if (next >= s.length) throw new Error("SQL: unterminated string");
      out += s.slice(at, next);
      if (s[next] === '\\') {
        out += unescape(s[next + 1] ?? "");
        at = next + 2;
      } else if (s[next + 1] === q) {
        out += q;
        at = next + 2;
      } else {
        this.pos = next + 1;
        return out;
      }
    }
  }
}

function unescape(c) {
  switch (c) {
    case "0": return "\0";
    case "n": return "\n";
    case "r": return "\r";
    case "t": return "\t";
    case "b": return "\b";
    case "Z": return "\x1a";
    case "%": return "\\%";
    case "_": return "\\_";
    default: return c;
  }
}

function hexToText(hex) {
  const clean = hex.length % 2 === 1 ? `0${hex}` : hex;
  const bytes = new Uint8Array(clean.length / 2);
  for (let i = 0; i < bytes.length; i += 1) bytes[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return hexDecoder.decode(bytes);
}

function base64ToText(text) {
  return hexDecoder.decode(Uint8Array.from(atob(text.replace(/\s+/g, "")), (c) => c.charCodeAt(0)));
}

function numberValue(text) {
  const n = Number(text);
  if (Number.isNaN(n)) return text;
  if (/^-?\d+$/.test(text) && !Number.isSafeInteger(n)) return text;
  return n;
}

function readValue(lx) {
  const s = lx.src;
  lx.space();
  const c = s[lx.pos] ?? "";
  const next = s[lx.pos + 1] ?? "";
  if (c === "'" || c === '"') return lx.string();
  if (c === "0" && (next === "x" || next === "X")) {
    lx.pos += 2;
    const start = lx.pos;
    while (/[0-9a-fA-F]/.test(s[lx.pos] ?? "")) lx.pos += 1;
    return hexToText(s.slice(start, lx.pos));
  }
  if ((c === "x" || c === "X") && next === "'") {
    lx.pos += 1;
    return hexToText(lx.string());
  }
  if ((c === "b" || c === "B") && next === "'") {
    lx.pos += 1;
    return parseInt(lx.string() || "0", 2);
  }
  if (/[-+.0-9]/.test(c)) {
    const start = lx.pos;
    lx.pos += 1;
    while (/[0-9.eE]/.test(s[lx.pos] ?? "") || (/[eE]/.test(s[lx.pos - 1] ?? "") && /[-+]/.test(s[lx.pos] ?? ""))) lx.pos += 1;
    return numberValue(s.slice(start, lx.pos));
  }
  const w = lx.word().text;
  if (w === "") throw new Error(`SQL: unexpected "${c}" at ${lx.pos}`);
  const upper = w.toUpperCase();
  if (upper === "NULL") return null;
  if (upper === "TRUE") return 1;
  if (upper === "FALSE") return 0;
  // _binary 'x', _utf8mb4'x': a character set introducer before a string.
  if (w.startsWith("_") && /['"xX0]/.test(lx.peek())) return readValue(lx);
  if (lx.eat("(")) return callValue(lx, upper);
  return w;
}

/** Adminer and HeidiSQL write some bytes and dates as a function call. The
 *  first argument is the value; what else is inside is skipped. */
function callValue(lx, name) {
  const first = lx.peek() === ")" ? null : readValue(lx);
  while (lx.peek() !== ")" && lx.peek() !== "") {
    if (lx.eat(",")) readValue(lx);
    else if (lx.word().text === "") lx.expect(")");
  }
  lx.expect(")");
  if (name === "UNHEX") return first === null ? null : hexToText(String(first).replace(/[^0-9a-fA-F]/g, ""));
  if (name === "FROM_BASE64") return first === null ? null : base64ToText(String(first));
  if (VALUE_CALLS.has(name)) return first;
  throw new Error(`This backup writes values with ${name}(), which can't be read here. Export again with mysqldump or phpMyAdmin.`);
}

/** Calls whose first argument is the value itself, or that say nothing a
 *  forum post needs (the time of the restore, an address). */
const VALUE_CALLS = new Set(["CONVERT", "CAST", "BINARY", "DATE", "TIMESTAMP", "INET6_ATON", "INET_ATON", "NOW", "CURRENT_TIMESTAMP", "UNIX_TIMESTAMP", "UUID"]);

// ---------------------------------------------------------------- statements

/** What a statement head says, enough to keep or skip it. */
function classify(head, complete, want) {
  const lx = new Lexer(head);
  const first = lx.word();
  if (first.text === "") return lx.atEnd() && !complete ? "undecided" : "skip";
  if (first.touchesEnd && !complete) return "undecided";
  const verb = first.text.toUpperCase();
  if (verb === "CREATE") {
    let w = lx.word();
    if (w.text.toUpperCase() === "TEMPORARY") w = lx.word();
    if (w.touchesEnd && !complete) return "undecided";
    return w.text.toUpperCase() === "TABLE" ? "keep" : "skip";
  }
  if (verb !== "INSERT" && verb !== "REPLACE") return "skip";
  for (;;) {
    const save = lx.pos;
    const w = lx.word();
    if (w.touchesEnd && !complete) return "undecided";
    const up = w.text.toUpperCase();
    if (up === "INTO") break;
    if (!INSERT_MODIFIERS.has(up)) {
      lx.pos = save;
      break;
    }
  }
  const name = lx.tableName();
  if (name === null) return complete ? "skip" : "undecided";
  if (name.touchesEnd && !complete) return "undecided";
  return want(name.name) ? "keep" : "skip";
}

function parseCreate(sql) {
  const lx = new Lexer(sql);
  if (lx.word().text.toUpperCase() !== "CREATE") return null;
  let w = lx.word().text.toUpperCase();
  if (w === "TEMPORARY") w = lx.word().text.toUpperCase();
  if (w !== "TABLE") return null;
  const save = lx.pos;
  if (lx.word().text.toUpperCase() === "IF") {
    lx.word(); // NOT
    lx.word(); // EXISTS
  } else lx.pos = save;
  const name = lx.tableName();
  if (!name || !lx.eat("(")) return null;
  const columns = [];
  for (;;) {
    const quoted = lx.peek() === "`" || lx.peek() === '"';
    const id = lx.ident();
    if (id && (quoted || !KEY_WORDS.has(id.name.toUpperCase()))) columns.push(id.name);
    if (!skipDefinition(lx)) break;
  }
  return { table: name.name, columns };
}

/** Skip to the next top-level ',' (true) or the closing ')' (false). */
function skipDefinition(lx) {
  let depth = 0;
  for (;;) {
    const c = lx.peek();
    if (c === "") return false;
    if (c === "'" || c === '"') {
      lx.string();
      continue;
    }
    if (c === "`") {
      lx.ident();
      continue;
    }
    lx.pos += 1;
    if (c === "(") depth += 1;
    else if (c === ")") {
      if (depth === 0) return false;
      depth -= 1;
    } else if (c === "," && depth === 0) return true;
  }
}

function parseInsert(sql, known) {
  const lx = new Lexer(sql);
  lx.word(); // INSERT / REPLACE
  for (;;) {
    const save = lx.pos;
    const up = lx.word().text.toUpperCase();
    if (up === "INTO") break;
    if (!INSERT_MODIFIERS.has(up)) {
      lx.pos = save;
      break;
    }
  }
  const table = lx.tableName()?.name ?? "";
  let columns;
  if (lx.eat("(")) {
    const list = [];
    do {
      const id = lx.ident();
      if (id) list.push(id.name);
    } while (lx.eat(","));
    lx.expect(")");
    columns = list;
  } else columns = known.get(table);
  const verb = lx.word().text.toUpperCase();
  if (verb !== "VALUES" && verb !== "VALUE") return { table, rows: [] };
  if (!columns) {
    throw new Error(`The backup has rows for the table "${table}" but not its layout (CREATE TABLE). Export again with "structure and data".`);
  }
  const rows = [];
  /** Columns with a NULL in at least one of these rows. */
  const nulls = new Set();
  do {
    lx.expect("(");
    const row = {};
    let col = 0;
    if (!lx.eat(")")) {
      do {
        const value = readValue(lx);
        const name = columns[col];
        if (name !== undefined) row[name] = value;
        if (value === null) nulls.add(name);
        col += 1;
      } while (lx.eat(","));
      lx.expect(")");
    }
    // A row that is cut short doesn't say what its last columns hold.
    for (; col < columns.length; col += 1) {
      row[columns[col]] = null;
      nulls.add(columns[col]);
    }
    rows.push(row);
  } while (lx.eat(","));
  return { table, rows, columns, nulls };
}

function makeTest(filter) {
  if (typeof filter === "function") return filter;
  return (t) => filter.has(t);
}

/** Every row of the wanted tables, in file order. `options.onCreateTable(table,
 *  columns)` hears every CREATE TABLE, `options.onColumns(table, columns, nulls)`
 *  what each INSERT brings, before its rows: the columns it fills and the ones
 *  among them that are NULL in some row. */
export async function* rows(
  chunks,
  wantTables,
  options = {},
) {
  const want = makeTest(wantTables);
  const columns = new Map();
  // A CREATE is read right here: `want` may go by its columns, and the
  // INSERT after it can sit in the same chunk.
  const splitter = new StatementSplitter((head, complete) => {
    const decision = classify(head, complete, want);
    const created = complete && decision === "keep" ? parseCreate(head) : null;
    if (created === null) return decision;
    columns.set(created.table, created.columns);
    options.onCreateTable?.(created.table, created.columns);
    return "skip";
  });
  function* handle(statements) {
    for (const sql of statements) {
      if (new Lexer(sql).word().text.toUpperCase() === "CREATE") continue;
      const parsed = parseInsert(sql, columns);
      if (parsed.rows.length > 0) options.onColumns?.(parsed.table, parsed.columns, parsed.nulls);
      for (const row of parsed.rows) yield { table: parsed.table, row };
    }
  }
  for await (const chunk of chunks) yield* handle(splitter.push(chunk));
  yield* handle(splitter.end());
}

// ---------------------------------------------------------------- bytes -> text

const GZIP_MAGIC_0 = 0x1f;
const GZIP_MAGIC_1 = 0x8b;

async function* gunzip(first, rest) {
  let sentFirst = false;
  const source = new ReadableStream({
    async pull(controller) {
      if (!sentFirst) {
        sentFirst = true;
        controller.enqueue(first);
        return;
      }
      const next = await rest.next();
      if (next.done) controller.close();
      else controller.enqueue(next.value);
    },
  });
  const reader = source.pipeThrough(new DecompressionStream("gzip")).getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    yield value;
  }
}

/** MySQL's names for character sets whose bytes a browser can read. */
const DUMP_CHARSETS = {
  latin2: "iso-8859-2", latin5: "windows-1254", latin7: "iso-8859-13", greek: "iso-8859-7", hebrew: "iso-8859-8",
  cp1250: "windows-1250", cp1251: "windows-1251", cp1256: "windows-1256", cp1257: "windows-1257", koi8r: "koi8-r", koi8u: "koi8-u",
  tis620: "windows-874", gb2312: "gbk", gbk: "gbk", gb18030: "gb18030", big5: "big5", sjis: "shift_jis", cp932: "shift_jis", ujis: "euc-jp", euckr: "euc-kr",
};
const SNIFF_BYTES = 8192;

/** UTF-8, where a byte that isn't comes out as its windows-1252 letter
 *  (legacy-text.js). Unless the dump says "SET NAMES cp1251" near its top and
 *  its first special letters are really no UTF-8. */
class DumpDecoder {
  decoder = utf8OrLegacy();
  strict = new TextDecoder("utf-8", { fatal: true });
  head = "";
  read = 0;

  decode(part) {
    if (this.strict && this.read < SNIFF_BYTES) this.head += new TextDecoder("latin1").decode(part.subarray(0, SNIFF_BYTES - this.read));
    this.read += part.length;
    if (this.strict && part.some((b) => b > 0x7f)) this.choose(part);
    return this.decoder.push(part);
  }

  choose(part) {
    const { strict } = this;
    this.strict = null;
    const said = /SET NAMES\s+'?(\w+)/i.exec(this.head)?.[1]?.toLowerCase() ?? "";
    try {
      strict.decode(part, { stream: true });
    } catch {
      if (!Object.hasOwn(DUMP_CHARSETS, said)) return;
      const decoder = new TextDecoder(DUMP_CHARSETS[said]);
      this.decoder = { push: (bytes) => decoder.decode(bytes, { stream: true }), end: () => decoder.decode() };
    }
  }

  end() {
    return this.decoder.end();
  }
}

/** File bytes (plain or .gz, sniffed) -> text chunks. */
export async function* bytesToText(bytes) {
  const it = bytes[Symbol.asyncIterator]();
  const head = await it.next();
  if (head.done) return;
  const first = head.value;
  const gz = first[0] === GZIP_MAGIC_0 && first[1] === GZIP_MAGIC_1;
  const restIterable = { [Symbol.asyncIterator]: () => it };
  async function* plain() {
    yield first;
    yield* restIterable;
  }
  const decoder = new DumpDecoder();
  for await (const part of gz ? gunzip(first, it) : plain()) {
    const text = decoder.decode(part);
    if (text !== "") yield text;
  }
  const tail = decoder.end();
  if (tail !== "") yield tail;
}
