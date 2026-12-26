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

// Test helpers for the Discourse import tests: a tiny tar writer (ustar,
// pax, GNU long names) and a pg_dump COPY block writer, so every backup
// the tests read is built in memory from made-up rows.

export type TarFormat = 'ustar' | 'pax' | 'gnu' | 'ustar-prefix';
export interface TarFile {
  name: string;
  data: string | Uint8Array;
  type?: string;
  format?: TarFormat;
}

const BLOCK = 512;
const enc = new TextEncoder();

function octal(n: number, width: number): string {
  return n.toString(8).padStart(width - 1, '0') + '\0';
}

function header(name: string, size: number, type: string, prefix = ''): Uint8Array {
  const h = new Uint8Array(BLOCK);
  const put = (s: string, at: number) => h.set(enc.encode(s), at);
  put(name.slice(0, 100), 0);
  put(octal(0o644, 8), 100);
  put(octal(0, 8), 108);
  put(octal(0, 8), 116);
  put(octal(size, 12), 124);
  put(octal(0, 12), 136);
  put('        ', 148);
  put(type, 156);
  put('ustar\0', 257);
  put('00', 263);
  if (prefix !== '') put(prefix, 345);
  let sum = 0;
  for (const b of h) sum += b;
  put(`${sum.toString(8).padStart(6, '0')}\0 `, 148);
  return h;
}

function padded(data: Uint8Array): Uint8Array[] {
  const pad = (BLOCK - (data.length % BLOCK)) % BLOCK;
  return [data, new Uint8Array(pad)];
}

function paxRecord(key: string, value: string): string {
  const body = ` ${key}=${value}\n`;
  let len = body.length + 2;
  while (String(len).length + enc.encode(body).length !== len) len = String(len).length + enc.encode(body).length;
  return `${len}${body}`;
}

/** A whole tar archive, ending in two zero blocks. */
export function tarArchive(files: readonly TarFile[]): Uint8Array {
  const parts: Uint8Array[] = [];
  for (const f of files) {
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    const type = f.type ?? '0';
    const format = f.format ?? 'ustar';
    if (format === 'gnu') {
      const longName = enc.encode(`${f.name}\0`);
      parts.push(header('././@LongLink', longName.length, 'L'), ...padded(longName));
      parts.push(header(f.name.slice(0, 99), data.length, type));
    } else if (format === 'pax') {
      const rec = enc.encode(paxRecord('path', f.name) + paxRecord('size', String(data.length)));
      parts.push(header('PaxHeader/x', rec.length, 'x'), ...padded(rec));
      parts.push(header('ignored-name', 999_999, type));
    } else if (format === 'ustar-prefix') {
      const cut = f.name.lastIndexOf('/');
      parts.push(header(f.name.slice(cut + 1), data.length, type, f.name.slice(0, cut)));
    } else {
      parts.push(header(f.name, data.length, type));
    }
    parts.push(...padded(data));
  }
  parts.push(new Uint8Array(BLOCK * 2));
  return Buffer.concat(parts);
}

/** Bytes as an async stream of `size`-byte chunks. */
export async function* chunked(bytes: Uint8Array, size: number): AsyncGenerator<Uint8Array> {
  for (let i = 0; i < bytes.length; i += size) yield bytes.subarray(i, i + size);
}

function copyField(v: string | number | boolean | null): string {
  if (v === null) return '\\N';
  if (typeof v === 'boolean') return v ? 't' : 'f';
  return String(v).replace(/\\/g, '\\\\').replace(/\t/g, '\\t').replace(/\n/g, '\\n').replace(/\r/g, '\\r');
}

/** One pg_dump COPY block. */
export function copyBlock(table: string, columns: readonly string[], rows: readonly (readonly (string | number | boolean | null)[])[]): string {
  const lines = rows.map((r) => r.map(copyField).join('\t'));
  return [`COPY public.${table} (${columns.join(', ')}) FROM stdin;`, ...lines, '\\.', '', ''].join('\n');
}
