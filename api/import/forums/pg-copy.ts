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

// Streaming reader for PostgreSQL plain-text dumps (pg_dump, as in a
// Discourse backup's dump.sql.gz). Table data there is a block per table:
//
//   COPY public.posts (id, user_id, raw) FROM stdin;
//   1<TAB>2<TAB>hello\nworld
//   \.
//
// One row per line; fields split by TAB; \N is NULL; backslash escapes
// (\t \n \r \b \f \v \\ \ooo octal, \xHH hex, any other \c = c). The
// file can be hundreds of MB, so it holds one line at a time and rows of
// tables nobody asked for are passed over without being decoded.
// Chunks may be cut anywhere, even inside an escape.
//
// Everything outside COPY blocks (CREATE TABLE, functions, indexes) is
// ignored. Only standard web APIs.

export type CopyValue = string | null;
export type CopyRow = Record<string, CopyValue>;
export interface CopyTableRow {
  table: string;
  row: CopyRow;
}

/** Wanted tables (name without schema) -> the columns to decode, or null
 *  for all of them. */
export type CopyFilter = ReadonlyMap<string, ReadonlySet<string> | null>;

const COPY_HEAD = /^COPY\s+((?:"(?:[^"]|"")+"|[^\s.("]+)(?:\.(?:"(?:[^"]|"")+"|[^\s.("]+))?)\s*(?:\(([^)]*)\))?\s+FROM\s+stdin\b/i;
const END_OF_DATA = '\\.';

function unquoteIdent(s: string): string {
  const t = s.trim();
  return t.startsWith('"') && t.endsWith('"') && t.length >= 2 ? t.slice(1, -1).replace(/""/g, '"') : t.toLowerCase();
}

/** Splits "a.b" / "\"x.y\".z" on the dot outside quotes; returns the last part. */
function tableName(qualified: string): string {
  let inQuote = false;
  let lastDot = -1;
  for (let i = 0; i < qualified.length; i++) {
    const c = qualified[i];
    if (c === '"') inQuote = !inQuote;
    else if (c === '.' && !inQuote) lastDot = i;
  }
  return unquoteIdent(qualified.slice(lastDot + 1));
}

function splitColumns(list: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuote = false;
  for (const c of list) {
    if (c === '"') inQuote = !inQuote;
    if (c === ',' && !inQuote) {
      out.push(unquoteIdent(cur));
      cur = '';
    } else cur += c;
  }
  if (cur.trim() !== '') out.push(unquoteIdent(cur));
  return out;
}

/** Parses a COPY ... FROM stdin; line, or null. */
export function parseCopyHead(line: string): { table: string; columns: string[] | null } | null {
  const m = COPY_HEAD.exec(line);
  if (!m) return null;
  return { table: tableName(m[1] ?? ''), columns: m[2] === undefined ? null : splitColumns(m[2]) };
}

const SIMPLE: Record<string, string> = { b: '\b', f: '\f', n: '\n', r: '\r', t: '\t', v: '\v' };
const OCTAL = /[0-7]/;
const HEX = /[0-9a-fA-F]/;

/** Decodes one COPY text field (not \N). Octal/hex escapes are bytes, put
 *  back together as UTF-8. */
export function unescapeCopy(field: string): string {
  if (!field.includes('\\')) return field;
  let out = '';
  let bytes: number[] = [];
  const flush = () => {
    if (bytes.length > 0) {
      out += new TextDecoder('utf-8').decode(new Uint8Array(bytes));
      bytes = [];
    }
  };
  let i = 0;
  while (i < field.length) {
    const c = field[i] as string;
    if (c !== '\\' || i + 1 >= field.length) {
      flush();
      out += c;
      i++;
      continue;
    }
    const e = field[i + 1] as string;
    if (OCTAL.test(e)) {
      let j = i + 1;
      let digits = '';
      while (j < field.length && digits.length < 3 && OCTAL.test(field[j] as string)) digits += field[j++];
      bytes.push(parseInt(digits, 8) & 0xff);
      i = j;
    } else if (e === 'x' && i + 2 < field.length && HEX.test(field[i + 2] as string)) {
      let j = i + 2;
      let digits = '';
      while (j < field.length && digits.length < 2 && HEX.test(field[j] as string)) digits += field[j++];
      bytes.push(parseInt(digits, 16));
      i = j;
    } else {
      flush();
      out += SIMPLE[e] ?? e;
      i += 2;
    }
  }
  flush();
  return out;
}

function decodeRow(line: string, columns: readonly string[] | null, only: ReadonlySet<string> | null): CopyRow {
  const fields = line.split('\t');
  const row: CopyRow = {};
  const names = columns ?? fields.map((_f, i) => String(i));
  names.forEach((name, i) => {
    if (only !== null && !only.has(name)) return;
    const raw = fields[i];
    row[name] = raw === undefined || raw === '\\N' ? null : unescapeCopy(raw);
  });
  return row;
}

interface Block {
  table: string;
  columns: string[] | null;
  wanted: boolean;
  only: ReadonlySet<string> | null;
}

/** Every row of the wanted tables, in file order. `onTable` hears every
 *  COPY block's table, wanted or not (so an empty table still counts). */
export async function* copyRows(chunks: AsyncIterable<string>, want: CopyFilter, onTable?: (table: string, columns: readonly string[]) => boolean | void): AsyncGenerator<CopyTableRow> {
  let carry = '';
  let block: Block | null = null;
  function* line(text: string): Generator<CopyTableRow> {
    if (block !== null) {
      if (text === END_OF_DATA || text === `${END_OF_DATA}\r`) {
        block = null;
        return;
      }
      if (block.wanted) yield { table: block.table, row: decodeRow(text, block.columns, block.only) };
      return;
    }
    if (!text.startsWith('COPY ') && !text.startsWith('copy ')) return;
    const head = parseCopyHead(text);
    if (!head) return;
    // onTable can ask for a table the filter doesn't name.
    const asked = onTable?.(head.table, head.columns ?? []) === true;
    const wanted = asked || want.has(head.table);
    block = { table: head.table, columns: head.columns, wanted, only: wanted ? (want.get(head.table) ?? null) : null };
  }
  for await (const chunk of chunks) {
    const text = carry + chunk;
    let start = 0;
    for (;;) {
      const nl = text.indexOf('\n', start);
      if (nl === -1) break;
      yield* line(text.slice(start, nl));
      start = nl + 1;
    }
    carry = text.slice(start);
  }
  if (carry !== '') yield* line(carry);
}
