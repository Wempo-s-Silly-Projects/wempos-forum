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

// Text from before everybody used UTF-8.
//
//   utf8OrLegacy()  a decoder for the file: UTF-8, and a byte that isn't UTF-8
//                   comes out as its windows-1252 letter instead of a "?" box
//   LegacyText      puts a text right afterwards, once the forum's own letters
//                   are known: "Ïðèâåò" was windows-1251, and "cafÃ©" was
//                   UTF-8 kept in a latin1 table and exported a second time
//   guessCharset()  which letters those were
//
// A text that was right already is left alone: only one that fits in
// windows-1252 letter by letter can have come from single bytes.

const FIRST_HIGH = 0x80;
const strict = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const HIGH = [...new TextDecoder("windows-1252").decode(Uint8Array.from({ length: 128 }, (_, i) => FIRST_HIGH + i))];
const BYTE_OF = new Map(HIGH.map((letter, i) => [letter.charCodeAt(0), FIRST_HIGH + i]));

/** How many bytes the UTF-8 letter that starts with this byte takes; 0: none does. */
function letterLength(lead) {
  if (lead >= 0xc2 && lead <= 0xdf) return 2;
  if (lead >= 0xe0 && lead <= 0xef) return 3;
  return lead >= 0xf0 && lead <= 0xf4 ? 4 : 0;
}

/** What the second byte may be, so no letter is written longer than needed. */
function secondFits(lead, second) {
  const low = lead === 0xe0 ? 0xa0 : lead === 0xf0 ? 0x90 : 0x80;
  const high = lead === 0xed ? 0x9f : lead === 0xf4 ? 0x8f : 0xbf;
  return second >= low && second <= high;
}

function isLetterAt(bytes, i, length) {
  if (length === 0 || i + length > bytes.length || !secondFits(bytes[i], bytes[i + 1])) return false;
  for (let k = 2; k < length; k += 1) if (bytes[i + k] < 0x80 || bytes[i + k] > 0xbf) return false;
  return true;
}

/** Where a letter that isn't all here yet starts, else the end. */
function wholeUntil(bytes) {
  for (let back = 1; back <= Math.min(3, bytes.length); back += 1) {
    const length = letterLength(bytes[bytes.length - back]);
    if (length > back) return bytes.length - back;
    if (length > 0 || bytes[bytes.length - back] < FIRST_HIGH) break;
  }
  return bytes.length;
}

function decodeMixed(bytes) {
  let out = "";
  let from = 0;
  let i = 0;
  while (i < bytes.length) {
    const length = bytes[i] < FIRST_HIGH ? 1 : letterLength(bytes[i]);
    if (bytes[i] < FIRST_HIGH || isLetterAt(bytes, i, length)) {
      i += length;
      continue;
    }
    if (i > from) out += strict.decode(bytes.subarray(from, i));
    out += HIGH[bytes[i] - FIRST_HIGH];
    i += 1;
    from = i;
  }
  return out + strict.decode(bytes.subarray(from));
}

const decode = (bytes) => {
  try {
    return strict.decode(bytes);
  } catch {
    return decodeMixed(bytes);
  }
};

/** Bytes in any pieces -> text. */
export function utf8OrLegacy() {
  let carry = new Uint8Array(0);
  let started = false;
  const text = (bytes) => {
    const out = decode(bytes);
    const isFirst = !started && out !== "";
    started ||= isFirst;
    return isFirst && out.startsWith("\ufeff") ? out.slice(1) : out;
  };
  return {
    push(part) {
      const bytes = new Uint8Array(carry.length + part.length);
      bytes.set(carry);
      bytes.set(part, carry.length);
      const end = wholeUntil(bytes);
      carry = bytes.slice(end);
      return text(bytes.subarray(0, end));
    },
    end() {
      const last = carry;
      carry = new Uint8Array(0);
      return text(last);
    },
  };
}

/** The bytes this text was, or null when it can't have been windows-1252. */
function toBytes(s) {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    const byte = code < FIRST_HIGH ? code : BYTE_OF.get(code);
    if (byte === undefined) return null;
    out[i] = byte;
  }
  return out;
}

const NOT_ASCII = /[^\0-\x7f]/;
const LATIN = new Set(["windows-1252", "utf-8"]);

function decoderFor(charset) {
  try {
    const decoder = new TextDecoder(charset);
    return LATIN.has(decoder.encoding) ? null : decoder;
  } catch {
    return null; // a name nobody knows
  }
}

export class LegacyText {
  decoder;
  constructor(charset) {
    this.decoder = charset ? decoderFor(charset) : null;
  }

  fix(s) {
    if (!NOT_ASCII.test(s)) return s;
    const bytes = toBytes(s);
    if (bytes === null) return s;
    // Two letters like "Ã©" have to be in it before it can be UTF-8 twice.
    if (bytes.some((b, i) => isLetterAt(bytes, i, letterLength(b)))) {
      try {
        return strict.decode(bytes);
      } catch { /* not UTF-8 all through */ }
    }
    return this.decoder ? this.decoder.decode(bytes) : s;
  }
}

const LANGUAGES = [
  [/^(?:russian|ukrainian|bulgarian|belarusian|macedonian|serbian_cyrillic)/, "windows-1251"],
  [/^greek/, "windows-1253"], [/^turkish/, "windows-1254"], [/^hebrew/, "windows-1255"], [/^arabic|^persian/, "windows-1256"],
  [/^polish|^hungarian|^czech|^slovak|^slovenian|^croatian|^romanian/, "iso-8859-2"], [/^lithuanian|^latvian/, "windows-1257"], [/^thai/, "windows-874"],
];
const WORD = /[A-Za-z\u0080-\uffff]{4,}/g;
/** A whole word of these letters is no Latin word, but it is a Cyrillic one. */
const CYRILLIC_BYTES = /^[\u00a8\u00b8\u00c0-\u00ff]+$/;
const MIN_WORDS = 3;

/** The forum's own setting, else the language most members picked, else a
 *  look at names from it: Cyrillic is the one that can be told apart. */
export function guessCharset({ setting = "", languages = [], samples = [] }) {
  if (setting.trim() !== "") return setting.trim();
  const counts = new Map();
  for (const name of languages) {
    const charset = LANGUAGES.find(([language]) => language.test(name.toLowerCase()))?.[1];
    if (charset && !/utf-?8/i.test(name)) counts.set(charset, (counts.get(charset) ?? 0) + 1);
  }
  const [top] = [...counts].sort((a, b) => b[1] - a[1]);
  if (top) return top[0];
  const words = samples.join(" ").match(WORD)?.filter((word) => NOT_ASCII.test(word)) ?? [];
  const cyrillic = words.filter((word) => CYRILLIC_BYTES.test(word)).length;
  return cyrillic >= MIN_WORDS && cyrillic * 2 > words.length ? "windows-1251" : "";
}
