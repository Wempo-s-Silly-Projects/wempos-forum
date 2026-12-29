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

// Shared types and string helpers for the Lookout first-stage detectors.

export type FindingKind = "personal_info" | "spam" | "threat" | "abuse";

export type Finding = {
  kind: FindingKind;
  rule: string;
  /** 0..1, how sure the rule is. Admins decide; nothing acts on this alone. */
  score: number;
  /** Short masked snippet: never a whole email, phone, card or account number. */
  evidence: string;
};

export type Post = {
  /** Title and body together. */
  raw: string;
  /** Lowercased, accent-free copy of `raw` for phrase matching. */
  folded: string;
  /** Ranges of `folded` that quote someone else (">" lines and quote marks). */
  quotes: readonly (readonly [number, number])[];
  /** URLs and bare link-like domains found in `raw`. */
  links: readonly string[];
  linkSpans: readonly (readonly [number, number])[];
  linkCount: number;
  isNewAuthor: boolean;
};

const INVISIBLE = /[\u00ad\u200b-\u200f\u2060\ufeff]/g;

/**
 * Lowercase and drop accents, so "Mátate" and "matate" read the same. Phrase
 * patterns go through this too (Cyrillic й/ё fold the same way on both sides),
 * so they must not use upper-case regex escapes such as \S or \B.
 */
export function fold(s: string): string {
  return s
    .replace(INVISIBLE, "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[\u2018\u2019\u02bc`´]/g, "'")
    .replace(/[^\S\n]+/g, " ");
}

/**
 * One regex for a list of phrases. Only the end boundary is in the regex; read
 * matches through `matches()`, which checks the start. A leading lookbehind made
 * V8 about ten times slower here.
 */
export function phrases(list: readonly string[]): RegExp {
  const body = list.map((p) => fold(p)).join("|");
  return new RegExp(`(?:${body})(?![\\p{L}\\p{N}])`, "gu");
}

const WORD_CHAR = /[\p{L}\p{N}]/u;

/** Matches of a global regex that don't start in the middle of a word. */
export function* matches(re: RegExp, text: string): Generator<RegExpExecArray> {
  re.lastIndex = 0;
  let from = 0;
  for (;;) {
    re.lastIndex = from;
    const m = re.exec(text);
    if (!m) return;
    if (m.index > 0 && WORD_CHAR.test(text.charAt(m.index - 1))) {
      from = m.index + 1;
    } else {
      from = m.index + Math.max(1, m[0].length);
      yield m;
    }
  }
}

export function finding(kind: FindingKind, rule: string, score: number, evidence: string): Finding {
  const clamped = Math.round(Math.min(1, Math.max(0, score)) * 100) / 100;
  return { kind, rule, score: clamped, evidence };
}

/** Keeps a few characters at each end and hides the rest. */
export function maskMiddle(s: string, head = 2, tail = 2): string {
  if (s.length <= head + tail) return "***";
  return `${s.slice(0, head)}***${s.slice(s.length - tail)}`;
}

/** For phrase evidence: trims it and blanks any email or long number inside. */
export function snippet(s: string): string {
  return s
    .slice(0, 60)
    .replace(/[\w.%+-]{1,64}@[\w.-]{1,80}/g, "***@***")
    .replace(/\d(?:[ .()-]?\d){3,}/g, "***");
}

type Span = readonly [start: number, end: number];

/** Sorted spans with the overlapping ones joined, ready for `overlaps()`. */
export function mergeSpans(spans: readonly Span[]): Span[] {
  const out: Span[] = [];
  for (const [start, end] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last && start < last[1]) out[out.length - 1] = [last[0], Math.max(last[1], end)];
    else out.push([start, end]);
  }
  return out;
}

/**
 * Does start..end touch any span? The spans must be sorted and apart (what
 * `matchAll` gives, or `mergeSpans`): it is a binary search, because a post
 * full of quotes and matches made a plain scan quadratic.
 */
export function overlaps(spans: readonly Span[], start: number, end: number): boolean {
  let low = 0;
  let high = spans.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((spans[middle]?.[1] ?? 0) <= start) low = middle + 1;
    else high = middle;
  }
  const next = spans[low];
  return next !== undefined && next[0] < end;
}
