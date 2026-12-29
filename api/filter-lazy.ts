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

// What keeps the word filter cheap. The list has about 900 entries, and building
// a regex for each one cost half a second of processor time in every fresh
// Worker, before the first post could be checked. So:
//
// - a plain word needs no regex: whether a token is "word" with stretched
//   letters is decided by comparing runs of letters, looked up by its letters;
// - a pattern made of plain letters and wildcards is only built once a text
//   holds the letters it can't match without. Most texts hold none of them.

/** "wooord" -> letters "word", counts [1, 3, 1, 1]. */
export function letterRuns(text: string): LetterRuns {
  let letters = "";
  const counts: number[] = [];
  for (const letter of text) {
    if (letter === letters[letters.length - 1]) counts[counts.length - 1] = (counts[counts.length - 1] ?? 0) + 1;
    else {
      letters += letter;
      counts.push(1);
    }
  }
  return { letters, counts };
}
export type LetterRuns = { readonly letters: string; readonly counts: readonly number[] };
export type WordEntry = LetterRuns & { readonly skeleton: string };

/** Finds the entries a whole token could be, by its letters without the stretching. */
export class WordIndex {
  readonly #byLetters = new Map<string, WordEntry[]>();

  constructor(entries: readonly WordEntry[]) {
    for (const entry of entries) {
      const same = this.#byLetters.get(entry.letters);
      if (same) same.push(entry);
      else this.#byLetters.set(entry.letters, [entry]);
    }
  }

  /** Is the whole token an entry (of minLength letters or more), stretched or not? */
  has(token: string, minLength = 0): boolean {
    const { letters, counts } = letterRuns(token);
    const entries = this.#byLetters.get(letters);
    return entries !== undefined && entries.some((entry) =>
      entry.skeleton.length >= minLength && entry.counts.every((count, at) => count <= (counts[at] ?? 0)));
  }
}

/** Does the text hold the entry anywhere, stretched or not? textLetters: letterRuns(text).letters. */
export function holdsStretched(text: string, textLetters: string, { letters, counts }: WordEntry): boolean {
  if (!letters || !textLetters.includes(letters)) return false;
  return new RegExp([...letters].map((letter, at) => `${letter}{${counts[at] ?? 1},}`).join("")).test(text);
}

/** One pattern entry. Empty needles: always worth running. */
export type Pattern = { readonly needles: readonly string[]; readonly regex: (forAscii: boolean) => RegExp };

// Letters, and the wildcards "any letters", "spaces" and "anything but a space".
// Every such pattern is valid, so building it can wait. Anything else can't.
const WILDCARD = String.raw`\[\\p\{L\}\\p\{N\}\]\*|\\s\+|\\S\*`;
const LITERAL = String.raw`\\[\^$\\.*+?()[\]{}|\/]|[^\^$\\.*+?()[\]{}|]`;
const EDGE = String.raw`\[\\p\{L\}\\p\{N\}\]|\\p\{Script=Han\}|\[\p{Script=Han}+\]`;
const PLAIN = new RegExp(String.raw`^(?:\(\?<!(?:${EDGE})\))?((?:${WILDCARD}|(?:${LITERAL})\+?)+)(?:\(\?[=!](?:${EDGE})\))?$`, "u");
const PIECE = new RegExp(String.raw`(?<wildcard>${WILDCARD})|(?<literal>${LITERAL})(?<repeat>\+?)`, "gu");
const PROPERTY = /\\p\{/;

/** One spelling for characters that count as the same letter when case is ignored. */
export const sameCase = (text: string): string => text.toLowerCase().toUpperCase().toLowerCase().replaceAll("ς", "σ");

/** The pieces of text a pattern can't match without, longest first, or null when it isn't a plain one. */
export function patternNeedles(pattern: string, flags: string): readonly string[] | null {
  if (!/^(?:i?u?|ui)$/.test(flags) || (PROPERTY.test(pattern) && !flags.includes("u"))) return null;
  const body = PLAIN.exec(pattern)?.[1];
  if (body === undefined) return null;
  let text = "";
  for (const { groups } of body.matchAll(PIECE)) {
    text += groups?.wildcard ? "\0" : (groups?.literal ?? "").replace(/^\\/, "") + (groups?.repeat ? "\0" : "");
  }
  return sameCase(text).split("\0").filter(Boolean).sort((a, b) => b.length - a.length);
}

// "Any letter or digit" out of all of Unicode takes a millisecond to build. In
// a text of plain ASCII it can only be one of these.
const ANY_LETTER = "[\\p{L}\\p{N}]";
const ASCII_LETTER = "[a-z0-9]";
const isAscii = (text: string): boolean => !/[^\0-\x7f]/.test(text);

export function lazyPattern(needles: readonly string[], source: string, flags: string): Pattern {
  let [ascii, full]: (RegExp | undefined)[] = [];
  return {
    needles,
    regex: (forAscii) => (forAscii ? ascii ??= new RegExp(source.replaceAll(ANY_LETTER, ASCII_LETTER), flags) : full ??= new RegExp(source, flags)),
  };
}

export const readyPattern = (regex: RegExp): Pattern => ({ needles: [], regex: () => regex });

/** The regexes that could match the text. Shared and global: reset lastIndex. */
export function likelyRegexes(patterns: readonly Pattern[], text: string): RegExp[] {
  if (patterns.length === 0) return [];
  const key = sameCase(text);
  const ascii = isAscii(text);
  return patterns.filter(({ needles }) => needles.every((needle) => key.includes(needle))).map(({ regex }) => regex(ascii));
}
