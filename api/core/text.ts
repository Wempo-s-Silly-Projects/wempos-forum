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

// @ts-nocheck -- not typed yet; listed in tests/typescript-nocheck.json (docs/typescript.md)
import stripBom from "strip-bom";

// normalize-newline was evaluated and NOT used: v5 folds only CRLF and
// leaves a lone CR (old Mac line ending) in place, which this contract folds.
const LINE_BREAKS = /\r\n?/g;

// normalizeBodyText(value) -> member-written text with one leading U+FEFF
// dropped (strip-bom) and CRLF / lone CR folded to LF. Runs BEFORE trimming
// and length caps so a pasted Windows body is counted the way it is stored.
// Non-strings pass through untouched (strip-bom throws on them) so the
// caller's own type check still answers.
export function normalizeBodyText(value) {
  if (typeof value !== "string") return value;
  return stripBom(value).replace(LINE_BREAKS, "\n");
}

// isRefusedChar(code) -> true for a code point that one-line member text
// (lock reasons, saved search names, private notes) refuses: C0 (NUL, tab and
// line breaks included), DEL and C1, the line/paragraph separators, and the
// bidi embedding/override (U+202A-202E) and isolate (U+2066-2069) controls.
// The plain direction marks U+200E/200F stay allowed.
export const isRefusedChar = (code) =>
  code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029 ||
  (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069);
