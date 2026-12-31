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

// Forums from before UTF-8 took over often kept UTF-8 text in tables marked
// "latin1". The forum itself showed it fine, but a modern export turns every
// letter into two or three wrong ones: "café" -> "cafÃ©". MySQL's latin1 is
// Windows-1252 with the five empty places kept as they are:
// https://dev.mysql.com/doc/refman/8.4/en/charset-we-sets.html (read 2026-12-31)
//
// Undoing it is safe when almost every non-English title and name in the
// backup has this shape. One person quoting "Ã©" is no reason to touch theirs.

const HIGH = "\u20ac\u0081\u201a\u0192\u201e\u2026\u2020\u2021\u02c6\u2030\u0160\u2039\u0152\u008d\u017d\u008f\u0090\u2018\u2019\u201c\u201d\u2022\u2013\u2014\u02dc\u2122\u0161\u203a\u0153\u009d\u017e\u0178";
const BYTE = new Map([...HIGH].map((letter, i) => [letter.charCodeAt(0), 128 + i]));
const strict = new TextDecoder("utf-8", { fatal: true });
const OTHER = /[^\p{ASCII}]/u;
const ENOUGH = 0.9;

/** The text as it was typed, or null when it isn't UTF-8 read as latin1. */
export function undoubled(text) {
  if (!OTHER.test(text)) return null;
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    const byte = code < 128 || (code >= 160 && code < 256) ? code : BYTE.get(code);
    if (byte === undefined) return null;
    bytes[i] = byte;
  }
  try {
    return strict.decode(bytes);
  } catch {
    return null;
  }
}

/** Looks at the short texts of the first pass, then mends the whole forum's
 *  text or none of it. */
export class Encoding {
  other = 0;
  doubled = 0;

  see(text) {
    if (!OTHER.test(text)) return;
    this.other += 1;
    if (undoubled(text) !== null) this.doubled += 1;
  }

  get broken() {
    return this.doubled > 0 && this.doubled >= this.other * ENOUGH;
  }

  mend(text) {
    return this.broken ? undoubled(text) ?? text : text;
  }
}
