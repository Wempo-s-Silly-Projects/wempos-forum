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

// PHP's serialize() format, which WordPress and Vanilla keep settings in:
//   a:2:{i:0;i:12;s:3:"key";s:5:"value";}
// Lengths count bytes, not characters. Arrays come back as Maps (numbers as
// keys turn into text), objects are never built. Anything that doesn't add up
// gives undefined, so callers must say what that means for them.

const MAX_DEPTH = 20;
const decoder = new TextDecoder("utf-8");
const encoder = new TextEncoder();
const QUOTE = 34;
const SEMICOLON = 59;

class Broken extends Error {}

export function unserialize(input) {
  const bytes = encoder.encode(input);
  let i = 0;
  const upTo = (mark) => {
    const end = bytes.indexOf(mark, i);
    if (end < 0 || end - i > 40) throw new Broken();
    const word = decoder.decode(bytes.subarray(i, end));
    i = end + 1;
    return word;
  };
  const whole = (word) => {
    if (!/^-?\d+$/.test(word)) throw new Broken();
    return Number(word);
  };
  const expect = (code) => {
    if (bytes[i] !== code) throw new Broken();
    i += 1;
  };
  const value = (depth) => {
    if (depth > MAX_DEPTH) throw new Broken();
    const type = String.fromCharCode(bytes[i] ?? 0);
    i += 1;
    if (type === "N") {
      expect(SEMICOLON);
      return null;
    }
    expect(58);
    if (type === "i") return whole(upTo(SEMICOLON));
    if (type === "b") return whole(upTo(SEMICOLON)) === 1;
    if (type === "d") return Number(upTo(SEMICOLON));
    if (type === "s") {
      const length = whole(upTo(58));
      expect(QUOTE);
      const text = decoder.decode(bytes.subarray(i, i + length));
      i += length;
      expect(QUOTE);
      expect(SEMICOLON);
      return text;
    }
    if (type !== "a") throw new Broken();
    const count = whole(upTo(58));
    if (count < 0 || count > bytes.length) throw new Broken();
    expect(123);
    const map = new Map();
    for (let n = 0; n < count; n += 1) {
      const key = value(depth + 1);
      if (typeof key !== "number" && typeof key !== "string") throw new Broken();
      map.set(String(key), value(depth + 1));
    }
    expect(125);
    return map;
  };
  try {
    const out = value(0);
    return i === bytes.length ? out : undefined;
  } catch (error) {
    if (error instanceof Broken) return undefined;
    throw error;
  }
}
