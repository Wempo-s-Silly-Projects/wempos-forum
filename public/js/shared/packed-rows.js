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

// Two small tables kept in packs, next to the threads (thread-pack.js).
//
// A key map leads from an old id or name to an id here: { k: [...], v: [...] },
// sorted by key, thousands to a row. Old ids that are numbers are kept as the
// difference to the one before, so they squeeze well.
//
// A list is thread ids by last activity, newest first: { ids: [...], at: [...] }.
import { gunzipCapped, gzipBytes } from "../import-readers/upload-format.js";

const KEYS_PER_ROW = 4000;
const THREADS_PER_LIST_ROW = 1000;
const VALUES_ROW_CHARS = 128 * 1024;
const MAX_ROW_TEXT_BYTES = 4 * 1024 * 1024;
const MAX_TEXT_BYTES = 16 * 1024 * 1024;
const NUMBER_DIGITS = 15;
const IS_NUMBER = /^(?:0|[1-9]\d{0,14})$/;

/** An old id or name as a sortable ASCII key: numbers by size, then everything else. */
export const packKey = (text) =>
  (IS_NUMBER.test(text) ? text.padStart(NUMBER_DIGITS, "0") : "~" + encodeURIComponent(text.toWellFormed()));

/** A gzipped text sent as hex. */
export async function readPackedText(hex) {
  const bytes = Uint8Array.fromHex?.(hex) ?? Uint8Array.from({ length: hex.length / 2 }, (_, at) => Number.parseInt(hex.slice(at * 2, at * 2 + 2), 16));
  const text = await gunzipCapped(bytes, MAX_TEXT_BYTES);
  if (!text) throw new Error("this packed text is damaged.");
  return new TextDecoder().decode(text);
}

/** Any value as one packed row. */
export const packRow = async (value) => gzipBytes(new TextEncoder().encode(JSON.stringify(value)));

export async function readPackedRow(bytes) {
  const text = await gunzipCapped(bytes, MAX_ROW_TEXT_BYTES);
  if (!text) throw new Error("this packed row is damaged.");
  return JSON.parse(new TextDecoder().decode(text));
}

/** What a key map is made from. Numbers go in typed arrays: a big forum has millions. */
export class KeyMap {
  #numbers = new Float64Array(1024);
  #ids = new Float64Array(1024);
  #count = 0;
  #names = [];

  add(text, id) {
    if (!IS_NUMBER.test(text)) {
      this.#names.push([packKey(text), id]);
      return;
    }
    if (this.#count === this.#numbers.length) {
      for (const field of ["numbers", "ids"]) this.#grow(field);
    }
    this.#numbers[this.#count] = Number(text);
    this.#ids[this.#count] = id;
    this.#count += 1;
  }

  #grow(field) {
    const old = field === "numbers" ? this.#numbers : this.#ids;
    const bigger = new Float64Array(old.length * 2);
    bigger.set(old);
    if (field === "numbers") this.#numbers = bigger;
    else this.#ids = bigger;
  }

  /** Sorts what is in so far. has() needs it, rows() does it. */
  sort() {
    const order = new Uint32Array(this.#count).map((_, index) => index).sort((a, b) => this.#numbers[a] - this.#numbers[b]);
    this.#numbers = Float64Array.from(order, (index) => this.#numbers[index]);
    this.#ids = Float64Array.from(order, (index) => this.#ids[index]);
    this.#names.sort(([a], [b]) => (a < b ? -1 : Number(a > b)));
  }

  /** Is this old id in here? After sort(). */
  has(text) {
    if (!IS_NUMBER.test(text)) return this.#names.some(([key]) => key === packKey(text));
    const wanted = Number(text);
    let low = 0;
    let high = this.#count;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (this.#numbers[middle] < wanted) low = middle + 1;
      else high = middle;
    }
    return low < this.#count && this.#numbers[low] === wanted;
  }

  /** Every row, in order: { firstKey, bytes }. */
  async* rows() {
    this.sort();
    for (let at = 0; at < this.#count; at += KEYS_PER_ROW) {
      const keys = this.#numbers.subarray(at, Math.min(at + KEYS_PER_ROW, this.#count));
      const value = { k: Array.from(keys, (key, index) => (index ? key - keys[index - 1] : key)), v: Array.from(this.#ids.subarray(at, at + keys.length)) };
      yield { firstKey: packKey(String(keys[0])), bytes: await packRow(value) };
    }
    for (let at = 0; at < this.#names.length; at += KEYS_PER_ROW) {
      const part = this.#names.slice(at, at + KEYS_PER_ROW);
      yield { firstKey: part[0][0], bytes: await packRow({ k: part.map(([key]) => key), v: part.map(([, id]) => id) }) };
    }
  }
}

/** Any values by old id or name, [[text, value], ...], as the rows of a key map: { firstKey, bytes }. */
export async function* valueRows(entries) {
  const sorted = entries.map(([text, value]) => [packKey(text), value]).sort(([a], [b]) => (a < b ? -1 : Number(a > b)));
  let part = [];
  let size = 0;
  const row = async () => ({ firstKey: part[0][0], bytes: await packRow({ k: part.map(([key]) => key), v: part.map(([, value]) => value) }) });
  for (const entry of sorted) {
    const length = JSON.stringify(entry).length;
    if (part.length && (part.length >= KEYS_PER_ROW || size + length > VALUES_ROW_CHARS)) {
      yield await row();
      part = [];
      size = 0;
    }
    part.push(entry);
    size += length;
  }
  if (part.length) yield await row();
}

/** The ids a key leads to, in the row that would hold it. Usually one, or none. */
export function idsForKey({ k, v }, key) {
  if (typeof k[0] === "string") return v.filter((_, index) => k[index] === key);
  const wanted = Number(key);
  let sum = 0;
  return v.filter((_, index) => { sum += k[index]; return sum === wanted; });
}

/** Thread entries [{ id, at }] as list rows: { lowAt, lowId, bytes }, newest first. */
export async function* listRows(entries) {
  const sorted = [...entries].sort((a, b) => b.at - a.at || b.id - a.id);
  for (let from = 0; from < sorted.length; from += THREADS_PER_LIST_ROW) {
    const part = sorted.slice(from, from + THREADS_PER_LIST_ROW);
    const { id: lowId, at: lowAt } = part.at(-1);
    yield { lowAt, lowId, bytes: await packRow({ ids: part.map(({ id }) => id), at: part.map(({ at }) => at) }) };
  }
}
