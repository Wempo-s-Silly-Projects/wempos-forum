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

// Post/reply word filter. The word list is PRIVATE: it comes from the
// FILTERED_WORDS secret (a comma-separated string; see
// config/filtered-words-template.txt) and is never imported from a source
// file. This module is the only consumer of that value.
//
// Masking writes "#" over the ORIGINAL characters it accepts, so the filter
// is length-preserving for ALL inputs (skipped occurrences leave their
// characters untouched, an accepted match never changes the stored length).
// Every pass writes into the same buffer; a character can only be masked,
// never revealed.
//
//   1. EXACT pass (v2.5, unchanged): case-folded literal search where only
//      WHOLE-WORD occurrences mask — an occurrence counts when the characters
//      immediately before and after it — checked in the ORIGINAL text — are
//      not [A-Za-z0-9] (or when it touches the text's start/end). Underscore
//      counts as a boundary, so username-style "my_ill" still matches the
//      entry "ill". Multi-word entries match their interiors literally.
//      ("LMFAO" folds to "lmfao" and masks if listed.)
//
//   2. SKELETON pass (v3.1 hardening, exact since v4.2.1): each
//      whitespace-delimited token is reduced to a normalized skeleton —
//      zero-width characters dropped, accents/fullwidth folded via NFKD with
//      combining marks stripped, Latin-lookalike homoglyphs mapped, leet
//      digits/symbols mapped (0→o, 1→i, 3→e, 4→a, 5→s, 7→t, 8→b, 9→g, @→a,
//      $→s), every other soft separator (punctuation, hyphens, underscores,
//      unmapped digits) dropped, letters only. An entry matches a token
//      EXACTLY: the entry's elongation pattern must consume the WHOLE token —
//      "wooord", "daaarn", "appple" and letter-bomb elongations mask, while
//      innocent carriers ("chill" via "ill") and true compounds ("coolscrub")
//      never do. Compounds that should mask are a regex/glob entry's job
//      ("*scrub*", "/badwords?/").
//
//   3. SCRAMBLE tolerance (v3.1): a token with no direct hit is also tested
//      with each single character deleted, against entries of 4+ letters —
//      "badsword" loses its "s" and reads exactly "badword", "dadrn" loses a
//      "d" and reads exactly "darn". The delete-one variant itself must match
//      the entry exactly. One deletion only; two-character scrambles
//      ("apxsple") stay a word-list matter.
//
//   4. STITCHING pass (v3.1): consecutive tokens whose skeletons are at most
//      TWO characters ("b a d", "d a a r n") are
//      concatenated; an entry masks a run's tail exactly when it matches the
//      stitched text from some token to the run's end — "b a d w o r d" masks
//      whole, "i am b a d w o r d" masks only "b a d w o r d". Multi-character
//      tokens never stitch, so "is land" cannot false-positive into
//      "island" — the boundary is a real word boundary, not obfuscation.
//
// Known deliberate limits (all over-mask-safe, all word-list matters):
// compounds and substrings ("coolscrub" via "scrub", plurals like
// "badwords" via "badword") no longer mask — list the variant, a glob
// ("badword*"), or a regex ("/badwords?/") when they should; soft-separator
// tails ("ullhe-ck") likewise only mask when the whole token reads as the
// entry. Two-character scrambles and unlisted variant spellings ("wurd",
// "asf") must be listed.
//
// Case folding is done per UTF-16 code unit (not via one String#toLowerCase
// call on the whole body) because lowercase folding can lengthen a string
// (e.g. U+0130 "İ" folds to "i" + U+0307). The exact pass records, for every
// folded position, the original index it came from, keeping mask positions
// aligned with the original. The skeleton passes map every skeleton
// character back to an original-character span the same way.

import { FILTER_SAFE_WORDS } from "./filter-safe-words.ts";

// Everything after this line in a word list is the built-in list
// (api/filterstore.ts). Only its masks and hits yield to FILTER_SAFE_WORDS:
// entries before the line, the owner's own, apply in full.
export const BUILTIN_LIST_MARKER = "\u0000builtin";

const COMPILE_CACHE_LIMIT = 64;
type Entry = { readonly skeleton: string; readonly regex: RegExp | null };
type CompiledFilter = { readonly words: readonly string[]; readonly entries: readonly Entry[]; readonly regexes: readonly RegExp[] };
// [start, end) of the original characters behind one skeleton letter.
type Span = readonly [number, number];
type SpanMap = readonly (Span | null)[];

const compileCache = new Map<string, CompiledFilter>();

// Per-token skeleton length that still gets the per-entry elongation and
// delete-one-scramble regex passes (review finding): a 4,750-character
// letter-spam token previously drove length × variants × entries exponential
// backtracking execs here. 96 dwarfs every wordish token (a stitched run caps
// its probes elsewhere), and tokens past it skip to the cheap passes —
// real vocabulary never comes close, while a spam blob can no longer price
// one character of text at quadratic work. The exact literal pass and the
// full-text pattern execs are unaffected (they are linear per entry).
const TOKEN_MATCH_MAX_CHARS = 96;

// Zero-width and invisible characters contribute nothing anywhere — the
// eslint-disable-next-line no-irregular-whitespace -- the comment shows a literal zero-width space on purpose
// cheapest and most common injection bypass ("w​ord" looks like "word").
const INVISIBLE_UNITS = new Set(["​", "‌", "‍", "⁠", "﻿", "­"]);

// Latin-lookalike homoglyphs NFKD does not fold (Cyrillic/Greek confusables
// — the letters Unicode's own confusables registry lists as most abused).
const HOMOGLYPHS: Readonly<Record<string, string>> = {
  "а": "a", // Cyrillic а
  "е": "e", // е
  "о": "o", // о
  "р": "p", // р
  "с": "c", // с
  "у": "y", // у
  "х": "x", // х
  "і": "i", // і
  "ѕ": "s", // ѕ
  "ј": "j", // ј
  "ι": "i", // Greek ι
  "ο": "o", // Greek ο
};

// Leet map shared by the skeleton passes and the username normalizer.
const LEET_UNITS: Readonly<Record<string, string>> = {
  "@": "a", "$": "s",
  "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "9": "g",
};

// One ORIGINAL UTF-16 unit → the lowercase ASCII letters it contributes to a
// skeleton (possibly zero, possibly several — NFKD folds ligatures like ﬃ
// into multiple letters). Anything that is not [a-z] after the fold maps
// contributes nothing and acts as a soft separator.
function normalizeUnitForSkeleton(unit: string): string {
  if (INVISIBLE_UNITS.has(unit)) return "";
  let lowered = unit.toLowerCase();
  if (lowered.charCodeAt(0) > 0x7f) {
    // NFKD: folds accents (ö → o + U+0308) and fullwidth/compatibility forms
    // (Ａ → A, ﬃ → ffi); the combining-mark strip then removes the residue.
    let decomposed = "";
    for (const part of lowered.normalize("NFKD")) {
      const code = part.charCodeAt(0);
      if (code >= 0x0300 && code <= 0x036f) continue; // combining mark
      decomposed += part;
    }
    decomposed = [...decomposed].map((part) => HOMOGLYPHS[part] || part).join("");
    lowered = decomposed.toLowerCase();
  }
  let mapped = "";
  for (const part of lowered) mapped += LEET_UNITS[part] || part;
  let letters = "";
  for (const part of mapped) {
    if (part >= "a" && part <= "z") letters += part;
  }
  return letters;
}

// The normalized form of one filter-list entry: the same unit pipeline with
// spaces dropped, so a multi-word entry matches its stitched single-token
// form ("bad word" the entry still catches the natural phrase via the exact
// pass and "b_a_d word"/"badword" via the skeleton passes).
function normalizeEntryForSkeleton(entry: unknown): string {
  let out = "";
  for (const unit of String(entry).toLowerCase()) {
    if (/\s/.test(unit)) continue;
    out += normalizeUnitForSkeleton(unit);
  }
  return out;
}

// Elongation-tolerant pattern for one normalized entry: every single letter
// matches one-or-more of itself ("darn" matches "daaarn"), and a run of n≥2
// identical letters matches n-or-more ("apple" matches "apppple" but never
// "aple" — the run is the word).
// Letters only, so no regex metacharacters can appear unescaped.
function elongationPattern(skeleton: string): RegExp | null {
  let pattern = "";
  let index = 0;
  while (index < skeleton.length) {
    const letter = skeleton[index];
    let run = 1;
    while (index + run < skeleton.length && skeleton[index + run] === letter) run += 1;
    pattern += run >= 2 ? letter + "{" + run + ",}" : letter + "+";
    index += run;
  }
  return pattern ? new RegExp(pattern) : null;
}

// Pattern entries (v4.2 compatible, owner's real list): three authored forms
// beyond plain words, compiled verbatim and matched case-insensitively:
//
// 1. SLASH REGEX — "/fu\s*(u|c)+k/" — compiled as written with the owner's
//    flags (g stripped so it is never doubled, i added when absent).
// 2. BARE REGEX — any unslashed entry carrying real regex constructs
//    (lookarounds like (?<!...), backslash escapes, [char classes], |
//    alternation, {n,m} quantifiers, ^/$ anchors, .* runs) compiles as a
//    pattern, exactly like the slash form — these were inert literals before.
//    Astral escapes are normalized on the way in: Ὑ5 (five hex digits)
//    rewrites to \u{1F595} with the u flag, which is the only JS form that
//    can encode them.
// 3. GLOB — an entry with plain * wildcards ("*zippet*", "bibi*", "*zab")
//    compiles as a pattern where each * matches anything and every other
//    character (dots, slashes, digits) is literal. Entries authored with
//    regex constructs never take the glob branch — .* / \* style stars are
//    regex already.
//
// Every pattern runs against BOTH the folded original text and the
// normalized skeleton (spaces intact), and the same compiled list drives
// containsFilteredWord, so usernames and social handles are enforceable
// through patterns too. An invalid pattern falls back to its literal form
// (never kills the whole filter); a pathological valid one can still burn
// CPU — the owner's risk.
const REGEX_HINT = /\\|\(\?|\[[^\]]*\]|\||\{[\d,]+\}|\^|\$|\.\*/;

// Compile-time pattern-complexity guards (review findings): a stored pattern
// is OWNER-authored, but it executes on MEMBER text, so the old "the owner's
// risk" stance was really "anyone who can get a pattern on the desk's list
// can burn CPU on every stored write". Three guards sit between a submitted
// pattern and the regex engines; each demotes the entry to its literal word
// form (a literal still masks its exact spelling, so the filter never dies):
// - catastrophic nesting: a quantified group ANYWHERE inside a quantified
//   group — the (x+)+, (a*b)+, (?:.*a*)+ families that backtrack
//   exponentially — is refused outright;
// - unbounded-quantifier budget: more than MAX_PATTERN_QUANTIFIERS
//   (*, +, {n,}) in one pattern is refused — linear patterns like
//   ".*sn[a4]k[e3].*" (two) stay far below it;
// - glob budget: a glob with more than MAX_GLOB_WILDCARDS * wildcards is
//   refused, since each \S* multiplies the backtracking surface.
const MAX_PATTERN_QUANTIFIERS = 6;
const MAX_GLOB_WILDCARDS = 4;

function hasCatastrophicQuantifiers(pattern: string): boolean {
  // Walk the pattern tracking each open group and whether its body carries an
  // unbounded quantifier (+, *, or {n,}); closing a group that does, when the
  // closer is ITSELF quantified, is the exponential shape.
  const groups: { quantified: boolean }[] = [];
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "\\") { i += 1; continue; }
    if (ch === "[") {
      // A char class is a unit: its contents (including ] and quantifier
      // characters after escapes) never structure the pattern.
      i += 1;
      while (i < pattern.length && pattern[i] !== "]") {
        if (pattern[i] === "\\") i += 1;
        i += 1;
      }
      continue;
    }
    if (ch === "(") { groups.push({ quantified: false }); continue; }
    if (ch === ")" && groups.length > 0) {
      const group = groups.pop();
      if (!group) continue;
      const rest = pattern.slice(i + 1);
      const closesQuantified = rest[0] === "+" || rest[0] === "*" ||
        /^\{[0-9]+,\}/.test(rest);
      if (group.quantified && closesQuantified) return true;
      // A nested quantified body makes every enclosing group's body carry
      // one — the inner quantifier's backtracking multiplies through any
      // outer quantifier just the same.
      if (group.quantified) {
        for (const enclosing of groups) enclosing.quantified = true;
      }
    }
    if ((ch === "+" || ch === "*" || /^\{[0-9]+,\}/.test(pattern.slice(i))) &&
        groups.length > 0) {
      const innermost = groups[groups.length - 1];
      if (innermost) innermost.quantified = true;
      if (ch === "{") i = pattern.indexOf("}", i);
    }
  }
  return false;
}

// Overlapping alternation (security audit): a quantified group whose branches
// can match the same text — (a|ab)+, (\w|\d)+ — backtracks exponentially with
// no inner quantifier at all. A quantified alternation passes only when every
// branch is one distinct plain character, like the (u|c)+ the docs show.
function hasOverlappingQuantifiedAlternation(pattern: string): boolean {
  const groups: { start: number; depth: number }[] = [];
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "\\") { i += 1; continue; }
    if (ch === "[") {
      i += 1;
      while (i < pattern.length && pattern[i] !== "]") {
        if (pattern[i] === "\\") i += 1;
        i += 1;
      }
      continue;
    }
    if (ch === "(") { groups.push({ start: i + 1, depth: groups.length }); continue; }
    if (ch === ")" && groups.length > 0) {
      const group = groups.pop();
      if (!group) continue;
      const rest = pattern.slice(i + 1);
      const quantified = rest[0] === "+" || rest[0] === "*" || /^\{[0-9]+,\}/.test(rest);
      if (!quantified) continue;
      const branches = topLevelBranches(pattern.slice(group.start, i).replace(/^\?(?::|=|!|<=|<!|<[A-Za-z_][A-Za-z0-9_]*>)/, ""));
      if (branches.length < 2) continue;
      const single = branches.every((branch) => /^[^\\.[\]()|?*+{}^$]$/u.test(branch));
      if (!single || new Set(branches.map((branch) => branch.toLowerCase())).size !== branches.length) return true;
    }
  }
  return false;
}

function topLevelBranches(body: string): string[] {
  const branches: string[] = [];
  let depth = 0;
  let current = "";
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === "\\") { current += ch + (body[i + 1] ?? ""); i += 1; continue; }
    if (ch === "[") {
      let end = i + 1;
      while (end < body.length && body[end] !== "]") end += body[end] === "\\" ? 2 : 1;
      current += body.slice(i, end + 1);
      i = end;
      continue;
    }
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (ch === "|" && depth === 0) { branches.push(current); current = ""; continue; }
    current += ch;
  }
  branches.push(current);
  return branches;
}

// Polynomial runs (security audit): every extra unbounded quantifier on a
// wide atom (., \w \W \d \D \S, a negated class) multiplies the work on a
// failed match, so at most MAX_WIDE_QUANTIFIERS of them; and the same atom
// quantified twice in a row (\s*\s*, a+a+) is refused outright.
const MAX_WIDE_QUANTIFIERS = 2;
const WIDE_QUANTIFIED = /(?:\.|\\[wWdDS]|\[\^(?:\\.|[^\]])*\])(?:[+*]|\{[0-9]+,\})/g;
const REPEATED_QUANTIFIED = /(\\.|\.|\[(?:\\.|[^\]])*\]|[^\\()[\]|?*+{}^$])[+*]\1[+*]/u;

function hasPolynomialRun(pattern: string): boolean {
  return (pattern.match(WIDE_QUANTIFIED) || []).length > MAX_WIDE_QUANTIFIERS || REPEATED_QUANTIFIED.test(pattern);
}

function unboundedQuantifierCount(pattern: string): number {
  return (pattern.match(/[+*]|\{[0-9]+,\}/g) || []).length;
}

function forceUnicodeAstral(pattern: string) {
  const braced = pattern.replace(/\\u\{?([0-9A-Fa-f]{5,8})\}?(?![0-9A-Fa-f])/g, "\\u{$1}");
  // \u{...} is only legal with the u flag — add it when the rewrite fired.
  return braced !== pattern ? { pattern: braced, astral: true } : { pattern, astral: false };
}

// isPatternTooSlow(pattern) -> true when any complexity guard refuses it.
export function isPatternTooSlow(pattern: string): boolean {
  return hasCatastrophicQuantifiers(pattern) ||
    unboundedQuantifierCount(pattern) > MAX_PATTERN_QUANTIFIERS ||
    hasOverlappingQuantifiedAlternation(pattern) || hasPolynomialRun(pattern);
}

function compilePatternRegex(body: string, ownerFlags?: string): RegExp | null {
  try {
    let flags = (ownerFlags || "").replace(/g/g, "");
    if (!flags.includes("i")) flags += "i";
    const { pattern, astral } = forceUnicodeAstral(body);
    if (astral && !flags.includes("u")) flags += "u";
    // Complexity guards (see the block comment above them): a refused pattern
    // returns null so the entry degrades to its literal form below.
    if (isPatternTooSlow(pattern)) return null;
    return new RegExp(pattern, flags + "g");
  } catch {
    return null;
  }
}

function compileRegexEntry(word: string): RegExp | null {
  const match = word.match(/^\/(.+)\/([a-z]*)$/);
  return match ? compilePatternRegex(match[1] ?? "", match[2]) : null;
}

// Glob semantics: * is the wildcard, every other character (including dots,
// slashes, digits, emoji) is literal. A backslash escapes the next character
// to literal — \* is a real asterisk. The wildcard compiles as \S* rather
// than .* so a mask never spans whitespace — "*zippet*" must mask "zippet",
// not the entire sentence it sits in.
function escapeRegexUnit(unit: string): string {
  return unit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function compileGlobEntry(word: string): RegExp | null {
  if ((word.match(/\*/g) || []).length > MAX_GLOB_WILDCARDS) return null;
  let pattern = "";
  for (let i = 0; i < word.length; i++) {
    const unit = word.charAt(i);
    if (unit === "\\" && i + 1 < word.length) {
      pattern += escapeRegexUnit(word.charAt(i + 1));
      i += 1;
      continue;
    }
    pattern += unit === "*" ? "\\S*" : escapeRegexUnit(unit);
  }
  return compilePatternRegex(pattern, "");
}

// One layer of the list format: NEWLINES separate entries (the owner's live
// list is line-based), and commas separate entries WITHIN a line — unless the
// line as a whole is itself a valid pattern, whose commas belong to it (char
// classes like [a, b] must never split a line mid-pattern). A \, escape also
// keeps a literal comma inside one entry. Exported so the desk's bulk-add can
// parse pasted text exactly like the filter itself will read it.
export function splitFilterEntries(wordsRaw: unknown): string[] {
  return String(wordsRaw).split(/[\r\n]+/).flatMap((line) => {
    const candidate = line.trim().replace(/\\,/g, ",")
      .replace(/\\u\{?([0-9A-Fa-f]{5,8})\}?/g, "\\u{$1}");
    if (candidate.includes(",") && REGEX_HINT.test(candidate) &&
        compilePatternRegex(candidate)) return [candidate];
    return line.split(/(?<!\\),/);
  });
}

function compileFilter(wordsRaw: string): CompiledFilter {
  const words: string[] = [];
  const entries: Entry[] = [];
  const regexes: RegExp[] = [];
  const seen = new Set<string>();
  for (const entry of splitFilterEntries(wordsRaw)) {
    const trimmed = entry.trim().replace(/\\,/g, ",");
    if (!trimmed) continue;
    // Slash-wrapped regex (existing format), then bare regex autodetection,
    // then glob wildcards — all compile verbatim, never lowercased, and run
    // case-insensitively. An invalid pattern falls back to its literal form.
    let regex = compileRegexEntry(trimmed);
    if (!regex && REGEX_HINT.test(trimmed)) regex = compilePatternRegex(trimmed);
    if (!regex && trimmed.includes("*")) regex = compileGlobEntry(trimmed);
    if (regex) {
      regexes.push(regex);
      continue;
    }
    const word = trimmed.toLowerCase();
    words.push(word);
    const skeleton = normalizeEntryForSkeleton(word);
    // Substring matching with fewer than two letters would mask half the
    // dictionary ("a" alone); the exact pass still handles 1-letter entries.
    if (skeleton.length < 2 || seen.has(skeleton)) continue;
    seen.add(skeleton);
    entries.push({ skeleton, regex: elongationPattern(skeleton) });
  }
  return { words, entries, regexes };
}

function compiledFilter(wordsRaw: string): CompiledFilter {
  const cached = compileCache.get(wordsRaw);
  if (cached) return cached;
  const compiled = compileFilter(wordsRaw);
  if (compileCache.size >= COMPILE_CACHE_LIMIT) compileCache.clear();
  compileCache.set(wordsRaw, compiled);
  return compiled;
}

// Whole-word boundary test on one UTF-16 code unit of the ORIGINAL text:
// exactly [A-Za-z0-9] continues a word; anything else (underscore, spaces,
// punctuation, non-ASCII letters) is a boundary. Plain range comparisons are
// exact for these ASCII ranges and deliberately treat every non-ASCII unit
// as a boundary — see tests/filter.test.ts, which pins that choice.
function isWordUnit(unit: string): boolean {
  return (unit >= "a" && unit <= "z") || (unit >= "A" && unit <= "Z") || (unit >= "0" && unit <= "9");
}

// The skeleton of the whole text: lowercase ASCII letters only, with original
// WHITESPACE preserved as " " separators (the one boundary the skeleton
// passes respect — soft separators stitch within a token, real words stay
// words). spans[i] is the original-character range [start, end) that
// produced skeleton[i]; a separator position carries null.
function buildSkeleton(text: string): { skeleton: string; spans: SpanMap } {
  const chars: string[] = [];
  const spans: (Span | null)[] = [];
  for (let i = 0; i < text.length; i++) {
    const unit = text.charAt(i);
    if (/\s/.test(unit)) {
      chars.push(" ");
      spans.push(null);
      continue;
    }
    const letters = normalizeUnitForSkeleton(unit);
    if (!letters) continue; // soft separator: stitches within a token
    for (const letter of letters) {
      chars.push(letter);
      spans.push([i, i + 1]);
    }
  }
  return { skeleton: chars.join(""), spans };
}

// Masks every original character from `start` to `end` (exclusive).
function maskSpan(masked: string[], start: number, end: number): void {
  for (let position = start; position < end; position++) {
    masked[position] = "#";
  }
}

// The span behind skeleton position `at`. Callers only ask for letter
// positions (never a separator), so a missing span is a bug: throw, the same
// TypeError the untyped lookup raised.
function spanAt(spans: SpanMap, at: number): Span {
  const span = spans[at];
  if (!span) throw new TypeError("word filter: no span at skeleton position " + at);
  return span;
}

// One entry's whole-string match against a skeleton token (or a stitched
// run), or null. Matching is EXACT: the elongation pattern must consume the
// entire haystack, so "wooord" matches "word" but "coolscrub" never matches
// "scrub" — compounds that genuinely should mask are a regex/glob entry's job
// ("*scrub*", "/bad|word/"). Runs over the SAME skeleton the caller built, so
// the returned range indexes that string.
function findEntryRange(haystack: string, entry: Entry): Span | null {
  if (!entry.regex) return null;
  // Cheap exact pre-check before the regex exec (the scramble pass calls this
  // tokens × variants × entries times): a whole-haystack elongation match
  // starts with the entry's first letter, ends with its last, and is never
  // shorter than the entry. Same answers, far fewer execs.
  const { skeleton } = entry;
  if (haystack.length < skeleton.length || haystack[0] !== skeleton[0] ||
      haystack[haystack.length - 1] !== skeleton[skeleton.length - 1]) return null;
  const match = entry.regex.exec(haystack);
  if (match && match[0].length === haystack.length) {
    return [match.index, match.index + match[0].length];
  }
  return null;
}

// Scramble tolerance: every delete-one variant of the haystack, against
// entries of 4+ letters. Returns [hitStart, hitEnd, deletedIndex] in
// HAYSTACK index space (the deleted position already re-expanded), or null.
// The variant itself must match the entry EXACTLY (whole variant, via
// findEntryRange), so only genuine one-character insertions mask —
// "badsword" → "badword", never "password" (its variants contain no listed
// entry as the whole string). One deletion catches the single-character
// insertions people actually use ("badsword", "dadrn"); two-character
// scrambles are a word-list matter.
function findScrambledRange(haystack: string, entries: readonly Entry[]): readonly [number, number, number] | null {
  if (haystack.length < 5) return null; // nothing worth deleting from
  for (let deleted = 0; deleted < haystack.length; deleted++) {
    const variant = haystack.slice(0, deleted) + haystack.slice(deleted + 1);
    for (const entry of entries) {
      if (entry.skeleton.length < 4) continue;
      if (findEntryRange(variant, entry)) {
        // The variant matched the entry exactly (findEntryRange requires the
        // whole variant), so the hit spans the entire token — mask all of it,
        // including the deleted position.
        return [0, haystack.length, deleted];
      }
    }
  }
  return null;
}

// The skeleton passes over one token. baseIndex is the token's first
// position in the full skeleton; spans is the full skeleton's span map.
function maskTokenMatch(masked: string[], token: string, entries: readonly Entry[], spans: SpanMap, baseIndex: number): void {
  // Oversized tokens (letter-spam, see TOKEN_MATCH_MAX_CHARS) skip the
  // per-entry elongation and scramble execs; no listed entry can reach them
  // and their variant fan-out is the quadratic blow-up being capped.
  if (token.length > TOKEN_MATCH_MAX_CHARS) return;
  for (const entry of entries) {
    const range = findEntryRange(token, entry);
    if (range) {
      maskSpan(masked, spanAt(spans, baseIndex + range[0])[0], spanAt(spans, baseIndex + range[1] - 1)[1]);
      return;
    }
  }
  const scrambled = findScrambledRange(token, entries);
  if (scrambled) {
    maskSpan(masked, spanAt(spans, baseIndex + scrambled[0])[0], spanAt(spans, baseIndex + scrambled[1] - 1)[1]);
  }
}

// Passes 2–4: skeleton matching, scramble tolerance, and cross-token
// stitching, all writing into the shared mask buffer. Regex entries also
// run over the skeleton here (they ran over the folded original in
// applyWordFilter).
function applySkeletonPasses(masked: string[], text: string, entries: readonly Entry[], regexes: readonly RegExp[]): void {
  if (entries.length === 0 && regexes.length === 0) return;
  const { skeleton, spans } = buildSkeleton(text);
  if (!skeleton) return;

  // Regex entries against the normalized skeleton — the space where "fu c c
  // kk"-style spacing still exists but leet/soft separators are gone, so a
  // pattern like /fu\s*(u|c)+k/ spans both shapes. Same lastIndex reset as
  // the folded pass above: these are shared global patterns.
  for (const pattern of regexes) {
    pattern.lastIndex = 0;
    let match = pattern.exec(skeleton);
    while (match) {
      // A match may start or end on a skeleton space (whose span is null —
      // `/(?<![a-z])twat\s*/` over "twat hello" eats the space after the
      // token). Mask only the covered non-space skeleton characters; a
      // match that covers nothing but spaces masks nothing.
      let from = match.index;
      while (from < spans.length && spans[from] === null) from += 1;
      let to = match.index + match[0].length - 1;
      while (to >= from && (to >= spans.length || spans[to] === null)) to -= 1;
      if (from <= to) {
        maskSpan(masked, spanAt(spans, from)[0], spanAt(spans, to)[1]);
      }
      if (match.index === pattern.lastIndex) pattern.lastIndex += 1; // no zero-length loops
      match = pattern.exec(skeleton);
    }
  }

  // Token walk: [start, end) skeleton indexes of each whitespace-delimited
  // token, in order. Short tokens (≤2 skeleton chars) also feed the
  // stitching runs.
  const tokens: { readonly start: number; readonly end: number }[] = [];
  let index = 0;
  while (index < skeleton.length) {
    while (index < skeleton.length && skeleton[index] === " ") index++;
    if (index >= skeleton.length) break;
    const start = index;
    while (index < skeleton.length && skeleton[index] !== " ") index++;
    tokens.push({ start, end: index });
  }

  for (const token of tokens) {
    maskTokenMatch(masked, skeleton.slice(token.start, token.end), entries, spans, token.start);
  }

  // Stitching: runs of consecutive short tokens concatenate ("b a d" →
  // "bad"; "d a a r n" → "daaarn", whose elongation pattern for "darn"
  // matches). A multi-character token breaks the run — "is land" can never
  // become "island" because "land" is four characters of real word.
  let runStart = 0;
  while (runStart < tokens.length) {
    let runEnd = runStart;
    for (let token = tokens[runEnd]; token && token.end - token.start <= 2; token = tokens[runEnd]) runEnd += 1;
    if (runEnd - runStart >= 2) {
      const run = tokens.slice(runStart, runEnd);
      const stitched = run.map((token) => skeleton.slice(token.start, token.end)).join("");
      // Exactness applies here too: an entry must consume the stitched text
      // from some token onward to the end of the run — "i am b a d w o r d"
      // matches "badword" starting at the third token and masks ONLY "b a d
      // w o r d", never the innocent words before it. Two cost guards keep
      // mile-long letter-spam runs from going quadratic: only the last
      // STITCH_PROBE_MAX token starts are probed (no stitched entry spans
      // more fragments than that), and a suffix shorter than an entry's
      // skeleton can never match it, so the scan skips those without a regex
      // exec.
      const prefixLengths = run.map((token) => token.end - token.start);
      const firstMin = Math.max(0, run.length - 64);
      let offset = 0;
      for (let first = 0; first < firstMin; first++) offset += prefixLengths[first] ?? 0;
      for (let first = firstMin; first < run.length; first++) {
        if (first > firstMin) offset += prefixLengths[first - 1] ?? 0;
        const suffixLength = stitched.length - offset;
        if (entries.some((entry) =>
          entry.skeleton.length <= suffixLength &&
          findEntryRange(stitched.slice(offset), entry))) {
          maskSpan(masked, spanAt(spans, run[first]?.start ?? -1)[0], spanAt(spans, (run[run.length - 1]?.end ?? 0) - 1)[1]);
          break;
        }
      }
    }
    runStart = Math.max(runEnd, runStart + 1);
  }
}

// Strings come back filtered; anything else passes through untouched.
// Emoji the forum bans outright (Wempo, 2026-12-18: 🖕 "baned"). Masked like a
// filtered word wherever the word filter runs (posts, replies, edits, DMs,
// chat, statuses), even when the word list is empty. A skin tone or VS16
// right after it is masked with it.
const BANNED_EMOJI = /\u{1F595}(?:[\u{1F3FB}-\u{1F3FF}]|\uFE0F)?/gu;
export function maskBannedEmoji(text: string): string {
  return text.replace(BANNED_EMOJI, "#");
}

export function applyWordFilter(text: string, wordsRaw: unknown): string;
export function applyWordFilter<T>(text: T, wordsRaw: unknown): T;
export function applyWordFilter(input: unknown, wordsRaw: unknown): unknown {
  // Non-string text passes through unchanged by design: in production the
  // only caller hands this the output of requiredText() (always a trimmed,
  // non-empty string), and api/filter.ts deliberately stays a pure module
  // with no HttpError dependency. The passthrough keeps the module testable
  // and cannot weaken any API validation, which happens before this call.
  // Banned emoji are masked first; past that, an unset/empty/whitespace-only
  // words secret is a strict no-op.
  if (typeof input !== "string") return input;
  const text = maskBannedEmoji(input);
  if (typeof wordsRaw !== "string") return text;
  const { owner, builtin } = splitBuiltin(wordsRaw);
  const own = maskList(text, owner);
  if (!builtin) return own;
  const masked = restoreSafeWords(maskList(text, builtin), text, builtin).split("");
  for (let i = 0; i < own.length; i++) if (own.charAt(i) === "#") masked[i] = "#";
  return masked.join("");
}

function splitBuiltin(wordsRaw: string): { owner: string; builtin: string } {
  const at = wordsRaw.lastIndexOf(BUILTIN_LIST_MARKER);
  if (at === -1) return { owner: wordsRaw, builtin: "" };
  return { owner: wordsRaw.slice(0, at), builtin: wordsRaw.slice(at + BUILTIN_LIST_MARKER.length) };
}

// The form a word is looked up in FILTER_SAFE_WORDS: lowercased, edge
// punctuation and a possessive "'s" dropped. Nothing else is normalized, so a
// disguised spelling (leet, separators, homoglyphs) never counts as safe.
export function safeWordKey(word: string): string {
  return word.toLowerCase()
    .replace(/^[^\p{L}\p{M}\p{N}@$]+|[^\p{L}\p{M}\p{N}@$]+$/gu, "")
    .replace(/['’]s$/u, "");
}

// Puts back the original characters of every safe word. In a compound holding
// one ("Nigeria-based", split at hyphens, dashes and slashes) the other parts
// are judged on their own, since the joined form is what got masked.
function restoreSafeWords(masked: string, original: string, wordsRaw: string): string {
  return original.replace(/\S+/g, (token: string, at: number) => {
    const parts = token.split(/([-–—/])/);
    if (!parts.some((part) => FILTER_SAFE_WORDS.has(safeWordKey(part)))) return masked.slice(at, at + token.length);
    return parts.map((part) => FILTER_SAFE_WORDS.has(safeWordKey(part)) ? part : maskList(part, wordsRaw)).join("");
  });
}

function maskList(text: string, wordsRaw: string): string {
  const compiled = compiledFilter(wordsRaw);
  // Strict no-op only when the list produced NOTHING to match — a regex-only
  // list (zero literal words) must still run its pattern passes.
  if (compiled.words.length === 0 && compiled.entries.length === 0 &&
      compiled.regexes.length === 0) return text;
  let folded = "";
  const origIndexMap: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const unitFolded = text.charAt(i).toLowerCase();
    folded += unitFolded;
    for (let k = 0; k < unitFolded.length; k++) origIndexMap.push(i);
  }
  const masked = text.split("");
  // Pass 1 — exact whole-word masking (v2.5 behavior, byte for byte).
  for (const word of compiled.words) {
    let index = folded.indexOf(word);
    while (index !== -1) {
      // folded indexes always map back (origIndexMap has one slot per folded unit).
      const start = origIndexMap[index] ?? 0;
      const end = (origIndexMap[index + word.length - 1] ?? 0) + 1;
      // Whole-word check against the ORIGINAL text around the occurrence's
      // original-character span. Checking here (rather than on the folded
      // string) keeps the boundary correct for fold-lengthening characters,
      // and inspecting only the two outer neighbors means multi-word entries
      // match their interiors literally, exactly as before.
      // Tail-fold edge: an entry beginning with U+0307 could match the tail
      // (second folded unit) of a U+0130 'İ' and pass the edge checks as a
      // string-edge match — over-masking only (the safe direction), and
      // unreachable via the curated word-list template.
      const beforeOk = start === 0 || !isWordUnit(text.charAt(start - 1));
      const afterOk = end === text.length || !isWordUnit(text.charAt(end));
      if (beforeOk && afterOk) {
        for (let position = start; position < end; position++) {
          masked[position] = "#";
        }
      }
      index = folded.indexOf(word, index + 1);
    }
  }
  // Regex entries against the lowercased original text (the same folded
  // string the exact pass reads, with the same original-index map, so
  // pattern matches mask exactly the characters they matched). A pattern
  // author controls word boundaries with \b — the exact pass's whole-word
  // rule never applies here. Compiled patterns are global; reset lastIndex
  // so state carried over from an earlier call can never skip the scan.
  for (const pattern of compiled.regexes) {
    pattern.lastIndex = 0;
    let match = pattern.exec(folded);
    while (match) {
      const start = origIndexMap[match.index] ?? 0;
      const end = (origIndexMap[match.index + match[0].length - 1] ?? 0) + 1;
      maskSpan(masked, start, end);
      if (match.index === pattern.lastIndex) pattern.lastIndex += 1; // no zero-length loops
      match = pattern.exec(folded);
    }
  }
  // Passes 2–4 — bypass hardening (v3.1), plus the regex entries' skeleton
  // run.
  applySkeletonPasses(masked, text, compiled.entries, compiled.regexes);
  return masked.join("");
}

// Username-filter hardening (v2.5, extended in v3.1): usernames and social
// handles are identity, not prose — their check is stricter than masking: the
// register flow rejects when the masked form does not survive intact OR this
// normalized form contains an entry. This normalizer runs the full skeleton
// pipeline (zero-width, NFKD accent/fullwidth folds, homoglyphs, leet) and
// strips every remaining non-letter, so "b_a_d_w_o_r_d", "badw0rd",
// eslint-disable-next-line no-irregular-whitespace -- the comment shows a literal zero-width space on purpose
// "badwоrd" (Cyrillic о) and "badw​ord" (zero-width) all normalize to the
// same thing. The companion containsFilteredWord also runs each entry's
// elongation pattern, so "theapplee" in a handle matches the entry "apple".
export function normalizeUsernameForFilter(value: unknown): string {
  let out = "";
  for (const unit of String(value ?? "").toLowerCase()) {
    if (INVISIBLE_UNITS.has(unit)) continue;
    out += normalizeUnitForSkeleton(unit);
  }
  return out;
}

export function containsFilteredWord(text: unknown, wordsRaw: unknown): boolean {
  if (typeof wordsRaw !== "string" || !wordsRaw.trim()) return false;
  const lowered = String(text ?? "").toLowerCase();
  const { owner, builtin } = splitBuiltin(wordsRaw);
  return listContains(lowered, owner) ||
    (!FILTER_SAFE_WORDS.has(safeWordKey(lowered)) && listContains(lowered, builtin));
}

function listContains(lowered: string, wordsRaw: string): boolean {
  const compiled = compiledFilter(wordsRaw);
  // Raw entries against the (already-normalized) input, then normalized
  // entries — an owner who lists a leet form ("p3nis") still matches the
  // fully-normalized username ("badword") — then each entry's elongation
  // pattern ("theapplee" matches "apple").
  for (const piece of compiled.words) {
    if (lowered.includes(piece)) return true;
  }
  for (const entry of compiled.entries) {
    if (lowered.includes(entry.skeleton)) return true;
    if (entry.regex && entry.regex.test(lowered)) return true;
  }
  for (const pattern of compiled.regexes) {
    // Global regexes carry lastIndex state between calls — reset before every
    // test so a hit earlier in one string can never hide a hit later.
    pattern.lastIndex = 0;
    if (pattern.test(lowered)) return true;
  }
  return false;
}
