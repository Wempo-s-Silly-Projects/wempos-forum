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

// Member-written text helpers shared by every route that stores text.
import stripBom from "strip-bom";

// normalize-newline was looked at and not used: it folds only CRLF and leaves
// a lone CR (old Mac line ending) in place, which this contract folds too.
const LINE_BREAKS = /\r\n?/g;

/**
 * Drops one leading U+FEFF and folds CRLF / lone CR to LF. Runs BEFORE
 * trimming and length caps, so a pasted Windows body is counted the way it's
 * stored. Non-strings pass through untouched so the caller's type check answers.
 */
export function normalizeBodyText(value) {
  if (typeof value !== "string") return value;
  return stripBom(value).replace(LINE_BREAKS, "\n");
}

/**
 * True for a code point one-line text refuses: C0 (tab and line breaks
 * included), DEL and C1, the line/paragraph separators, and the bidi
 * embedding/override (U+202A-202E) and isolate (U+2066-2069) controls. The
 * plain direction marks U+200E/200F stay allowed.
 */
export const isRefusedChar = (code) =>
  code < 0x20 || (code >= 0x7f && code <= 0x9f) || code === 0x2028 || code === 0x2029 ||
  (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069);

/**
 * Ready-made composer text (canned replies, board templates): line breaks as
 * LF, no control characters but tabs, no blank lines in front or space at the
 * end. "" when nothing is left.
 */
export const cleanComposerText = (value) => String(value ?? "").replace(LINE_BREAKS, "\n").replace(/[^\P{Cc}\n\t]/gu, "")
  .replace(/^\n+/, "").trimEnd();

const MAX_REASON_CHARS = 500;

/** Why a staff member did something, for the staff log. null when they didn't say. */
export const staffReason = (value) => (typeof value === "string" ? value.normalize("NFC").trim().slice(0, MAX_REASON_CHARS) : "") || null;
