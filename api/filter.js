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

// The post and reply word filter. The word list is private: it comes from
// the FILTERED_WORDS secret or the owner's desk list, never from a source file.
//
// Masking writes "#" over the ORIGINAL characters, so the filter keeps the
// length of every input, and a character can only ever be masked, never
// revealed. Passes, all writing into one buffer:
//
//   1. Exact: a case-folded literal search where only whole-word hits mask
//      (the characters either side, in the original text, aren't
//      [A-Za-z0-9]; underscore counts as a boundary, so "my_ill" matches
//      "ill"). Multi-word entries match literally.
//   2. Skeleton: each whitespace-split token is reduced to plain letters
//      (zero-width characters dropped, accents and fullwidth folded with
//      NFKD, lookalike Cyrillic/Greek letters mapped, leet mapped: 0o 1i 3e
//      4a 5s 7t 8b 9g @a $s, every other separator dropped). An entry must
//      match the WHOLE token, allowing stretched letters ("wooord"), so
//      "chill" never masks via "ill" and compounds never mask; compounds are
//      a glob or regex entry's job.
//   3. Scramble: a token with no hit is tried again with each single letter
//      deleted, against entries of 4+ letters ("badsword" -> "badword").
//   4. Stitching: runs of tokens of at most two letters ("b a d w o r d")
//      are joined, and an entry masks the run's tail when it matches from
//      some token to the end. Longer tokens never stitch, so "is land"
//      can't become "island". Pattern entries get the same treatment: they
//      mask any stretch of such a run they match from end to end, unless it's
//      all everyday short words ("as so").
//   5. Lookalike g: "q" and "@" beside each other or beside a "g" ("bi@@er")
//      are read as "g" as well, and passes 2 to 4 run once more. Email
//      addresses and @names are left alone.
//
// These passes also hit real words by accident ("shirt", "count", "horse"),
// so the built-in list yields to FILTER_SAFE_WORDS. The owner's own entries
// never do: what the owner lists gets masked.
//
// Case folding goes one UTF-16 unit at a time, because folding can lengthen
// text ("İ" becomes "i" + U+0307); every folded and skeleton position maps
// back to the original characters it came from.
import { REGEX_HINT, asciiPattern, compileGlobEntry, compilePatternRegex, compileRegexEntry, lazyPattern, patternsFor } from "./core/filter-patterns.js";
import { FILTER_SAFE_WORDS } from "./filter-safe-words.js";
import { hasStretchedWord, isStretchedWord, stretchedWords } from "./core/stretched-words.js";

export { isPatternTooSlow } from "./core/filter-patterns.js";

const COMPILE_CACHE_LIMIT = 64;
const compileCache = new Map();

// Tokens longer than this skip the per-entry regex passes: real words never
// get close, and a letter-spam blob can't buy quadratic work per character.
const TOKEN_MATCH_MAX_CHARS = 96;
const STITCH_MAX_TOKEN = 2;
const STITCH_MAX_STARTS = 64;
// Pattern entries on stitched runs: the longest stretch tried, and the most
// tries one text can cost.
const STITCH_MAX_LETTERS = 24;
const STITCH_MAX_TRIES = 20_000;
const SCRAMBLE_MIN_TOKEN = 5;
const SCRAMBLE_MIN_ENTRY = 4;

// Everyday words of one or two letters. Two of these in a row are a sentence,
// not a word spelled out.
const SHORT_WORDS = new Set(("a i am an as at be by do go he hi if in is it me my no of oh ok on or so to up us we " +
  "de la le el en es un tu te se si su ya yo da du et il je ne on ou ce ca ma sa ta au zu er im ab so wo ja").split(" "));

// The cheapest bypass: invisible characters inside a word.
const INVISIBLE_UNITS = new Set(["\u200B", "\u200C", "\u200D", "\u2060", "\uFEFF", "\u00AD"]);

// Latin lookalikes NFKD doesn't fold (the confusables most abused).
const HOMOGLYPHS = Object.freeze({
  "\u0430": "a", "\u0435": "e", "\u043E": "o", "\u0440": "p", "\u0441": "c", "\u0443": "y",
  "\u0445": "x", "\u0456": "i", "\u0455": "s", "\u0458": "j", "\u03B9": "i", "\u03BF": "o",
});

const LEET_UNITS = Object.freeze({ "@": "a", $: "s", 0: "o", 1: "i", 3: "e", 4: "a", 5: "s", 7: "t", 8: "b", 9: "g" });

const isCombiningMark = (part) => part.charCodeAt(0) >= 0x0300 && part.charCodeAt(0) <= 0x036f;

/** The lowercase a-z letters one original unit adds to a skeleton (maybe none, maybe several). */
function skeletonLetters(unit) {
  if (INVISIBLE_UNITS.has(unit)) return "";
  let lowered = unit.toLowerCase();
  if (lowered.charCodeAt(0) > 0x7f) {
    const folded = [...lowered.normalize("NFKD")].filter((part) => !isCombiningMark(part)).join("");
    lowered = [...folded].map((part) => HOMOGLYPHS[part] || part).join("").toLowerCase();
  }
  let letters = "";
  for (const part of lowered) {
    const mapped = LEET_UNITS[part] || part;
    for (const letter of mapped) if (letter >= "a" && letter <= "z") letters += letter;
  }
  return letters;
}

function entrySkeleton(entry) {
  let out = "";
  for (const unit of String(entry).toLowerCase()) if (!/\s/.test(unit)) out += skeletonLetters(unit);
  return out;
}

/**
 * Splits the raw list into entries: comma- or line-separated, "\," for a
 * literal comma. A whole line that reads as a valid regex and holds a comma
 * stays one entry, so "a{1,3}" isn't cut in two.
 */
export function splitFilterEntries(wordsRaw) {
  return String(wordsRaw).split(/[\r\n]+/).flatMap((line) => {
    const candidate = line.trim().replace(/\\,/g, ",").replace(/\\u\{?([0-9A-Fa-f]{5,8})\}?/g, "\\u{$1}");
    if (candidate.includes(",") && REGEX_HINT.test(candidate) && compilePatternRegex(candidate)) return [candidate];
    return line.split(/(?<!\\),/);
  });
}

// An entry's pattern, or null for a plain word.
const entryRegex = (entry) => compileRegexEntry(entry) ||
  (REGEX_HINT.test(entry) ? compilePatternRegex(entry) : null) ||
  (entry.includes("*") ? compileGlobEntry(entry) : null);

const cleanEntries = (wordsRaw) => splitFilterEntries(wordsRaw).map((entry) => entry.trim().replace(/\\,/g, ",")).filter(Boolean);

function compileFilter(wordsRaw) {
  const words = [];
  const patterns = [];
  for (const entry of cleanEntries(wordsRaw)) {
    const regex = entryRegex(entry);
    if (regex) patterns.push(lazyPattern(regex.source, () => regex));
    else words.push(entry.toLowerCase());
  }
  return { words, entries: stretchedWords(wordSkeletons(words)), patterns };
}

const wordSkeletons = (words) => new Set(words.map(entrySkeleton).filter((skeleton) => skeleton.length >= 2));

const NOTHING = Object.freeze({ words: [], entries: stretchedWords(new Set()), patterns: [] });

let builtin = { raw: "", compiled: NOTHING };

/**
 * Tells the filter about the list that ends every raw list. Its "/pattern/u"
 * lines are known to be fine, so none of them is built before it's needed.
 */
export function useBuiltinEntries(raw) {
  const [patterns, words] = [[], []];
  for (const entry of cleanEntries(raw)) (entry.startsWith("/") ? patterns : words).push(entry);
  builtin = {
    raw,
    compiled: {
      words: words.map((word) => word.toLowerCase()),
      entries: stretchedWords(wordSkeletons(words)),
      patterns: patterns.map((entry) => lazyPattern(
        entry.slice(1, entry.lastIndexOf("/")), () => compileRegexEntry(entry), () => compileRegexEntry(asciiPattern(entry)),
      )),
    },
  };
}

function compiledFilter(wordsRaw) {
  const cached = compileCache.get(wordsRaw);
  if (cached) return cached;
  const compiled = compileFilter(wordsRaw);
  if (compileCache.size >= COMPILE_CACHE_LIMIT) compileCache.clear();
  compileCache.set(wordsRaw, compiled);
  return compiled;
}

// A raw list as its two halves: the owner's own entries and the built-in ones.
function splitBuiltin(wordsRaw) {
  if (!builtin.raw || !(wordsRaw === builtin.raw || wordsRaw.endsWith("\n" + builtin.raw))) {
    return { own: compiledFilter(wordsRaw), shared: NOTHING };
  }
  return { own: compiledFilter(wordsRaw.slice(0, -builtin.raw.length)), shared: builtin.compiled };
}

/**
 * The form a word is looked up in FILTER_SAFE_WORDS: lowercase, without edge
 * punctuation or a possessive "'s". Nothing else is folded, so a disguised
 * spelling (leet, separators, lookalikes) never counts as safe.
 */
export const safeWordKey = (word) => word.toLowerCase()
  .replace(/^[^\p{L}\p{M}\p{N}@$]+|[^\p{L}\p{M}\p{N}@$]+$/gu, "")
  .replace(/['\u2019]s$/u, "");

const isSafeWord = (word) => FILTER_SAFE_WORDS.has(safeWordKey(word));

const isWordUnit = (unit) => /^[A-Za-z0-9]$/.test(unit);

// The skeleton of the whole text, with each letter's original [start, end)
// span. Whitespace becomes " " (no span); separators vanish, which is what
// stitches "w.o.r.d" inside one token.
function buildSkeleton(text) {
  const chars = [];
  const spans = [];
  for (let i = 0; i < text.length; i++) {
    const unit = text.charAt(i);
    if (/\s/.test(unit)) {
      chars.push(" ");
      spans.push(null);
      continue;
    }
    for (const letter of skeletonLetters(unit)) {
      chars.push(letter);
      spans.push([i, i + 1]);
    }
  }
  return { skeleton: chars.join(""), spans };
}

function maskRange(masked, start, end) {
  for (let position = start; position < end; position++) masked[position] = "#";
}

function spanAt(spans, at) {
  const span = spans[at];
  if (!span) throw new TypeError("word filter: no span at skeleton position " + at);
  return span;
}

const maskSkeleton = (masked, spans, from, to) => maskRange(masked, spanAt(spans, from)[0], spanAt(spans, to)[1]);

function scrambledMatch(token, entries) {
  if (token.length < SCRAMBLE_MIN_TOKEN) return false;
  for (let deleted = 0; deleted < token.length; deleted++) {
    if (isStretchedWord(token.slice(0, deleted) + token.slice(deleted + 1), entries, SCRAMBLE_MIN_ENTRY)) return true;
  }
  return false;
}

function splitTokens(skeleton) {
  const tokens = [];
  for (let index = 0; index < skeleton.length;) {
    while (skeleton[index] === " ") index++;
    if (index >= skeleton.length) break;
    const start = index;
    while (index < skeleton.length && skeleton[index] !== " ") index++;
    tokens.push({ start, end: index });
  }
  return tokens;
}

function maskPatternsOnSkeleton(masked, skeleton, spans, patterns) {
  for (const pattern of patternsFor(skeleton, patterns)) {
    pattern.lastIndex = 0;
    for (let match = pattern.exec(skeleton); match; match = pattern.exec(skeleton)) {
      // Trim whitespace (no span) off both ends of the hit.
      let from = match.index;
      while (from < spans.length && spans[from] === null) from += 1;
      let to = match.index + match[0].length - 1;
      while (to >= from && (to >= spans.length || spans[to] === null)) to -= 1;
      if (from <= to) maskSkeleton(masked, spans, from, to);
      if (match.index === pattern.lastIndex) pattern.lastIndex += 1; // no zero-length loops
    }
  }
}

// The runs of two or more short tokens, each token with its letters.
function shortRuns(skeleton, tokens) {
  const runs = [];
  let run = [];
  for (const { start, end } of tokens) {
    if (end - start <= STITCH_MAX_TOKEN) {
      run.push({ start, end, letters: skeleton.slice(start, end) });
      continue;
    }
    runs.push(run);
    run = [];
  }
  return [...runs, run].filter(({ length }) => length >= 2);
}

const joined = (run) => run.map(({ letters }) => letters).join("");

function maskStitchedRuns(masked, spans, runs, entries) {
  for (const run of runs) {
    const stitched = joined(run);
    // Only the last STITCH_MAX_STARTS tokens can start a match.
    const firstMin = Math.max(0, run.length - STITCH_MAX_STARTS);
    let offset = joined(run.slice(0, firstMin)).length;
    for (let first = firstMin; first < run.length; first++) {
      if (first > firstMin) offset += run[first - 1].letters.length;
      if (isStretchedWord(stitched.slice(offset), entries)) {
        maskSkeleton(masked, spans, run[first].start, run[run.length - 1].end - 1);
        break;
      }
    }
  }
}

function matchesWhole(pattern, letters) {
  pattern.lastIndex = 0;
  const match = pattern.exec(letters);
  return match?.index === 0 && match[0].length === letters.length;
}

function maskPatternsOnRuns(masked, spans, runs, patterns) {
  // Nearly every text stops here: no pattern has its letters in any run.
  const regexes = patternsFor(runs.map(joined).join(" "), patterns);
  if (regexes.length === 0) return;
  let tries = 0;
  for (const run of runs) {
    for (let first = 0; first < run.length; first++) {
      let letters = run[first].letters;
      let everyday = SHORT_WORDS.has(letters);
      for (let last = first + 1; last < run.length && letters.length < STITCH_MAX_LETTERS; last++) {
        letters += run[last].letters;
        everyday &&= SHORT_WORDS.has(run[last].letters);
        if (everyday) continue;
        tries += regexes.length;
        if (tries > STITCH_MAX_TRIES) return;
        if (!regexes.some((pattern) => matchesWhole(pattern, letters))) continue;
        maskSkeleton(masked, spans, run[first].start, run[last].end - 1);
        first = last;
        break;
      }
    }
  }
}

function applySkeletonPasses(masked, text, entries, patterns) {
  if (entries.size === 0 && patterns.length === 0) return;
  const { skeleton, spans } = buildSkeleton(text);
  if (!skeleton) return;
  maskPatternsOnSkeleton(masked, skeleton, spans, patterns);
  const tokens = splitTokens(skeleton);
  for (const { start, end } of tokens) {
    if (end - start > TOKEN_MATCH_MAX_CHARS) continue;
    const token = skeleton.slice(start, end);
    if (isStretchedWord(token, entries) || scrambledMatch(token, entries)) maskSkeleton(masked, spans, start, end - 1);
  }
  const runs = shortRuns(skeleton, tokens);
  maskStitchedRuns(masked, spans, runs, entries);
  maskPatternsOnRuns(masked, spans, runs, patterns);
}

// "q" and "@" standing in for "g", in one token or spelled out. One alone
// stays what it is: "faq", "niqab", "me@home".
const FAKE_G = /(?<=[\p{L}\p{N}])[gq@]{2,}|(?<=[\p{L}\p{N}]\s)(?:[gq@]{2}|[gq@](?:\s[gq@])+)(?=\s|$)/giu;
const ADDRESS = /(?<![^\s@])[^\s@]+@[^\s@]+\.[^\s@.]{2,}/g;

/** The text with those read as "g", as long as it was, or the same text. */
function withRealG(text) {
  if (!/[q@]/i.test(text)) return text;
  const looked = text.replace(ADDRESS, (address) => " ".repeat(address.length));
  const letters = text.split("");
  for (const { 0: found, index } of looked.matchAll(FAKE_G)) {
    for (let i = 0; i < found.length; i++) if (/[q@]/i.test(found[i])) letters[index + i] = "g";
  }
  return letters.join("");
}

// The middle finger emoji (with any skin tone or presentation selector) is
// always masked, list or no list.
const BANNED_EMOJI = /\u{1F595}(?:[\u{1F3FB}-\u{1F3FF}]|\uFE0F)?/gu;
export const maskBannedEmoji = (text) => text.replace(BANNED_EMOJI, "#");

// Lowercases one unit at a time, remembering where each folded unit came from.
function foldWithMap(text) {
  let folded = "";
  const origin = [];
  for (let i = 0; i < text.length; i++) {
    const unit = text.charAt(i).toLowerCase();
    folded += unit;
    for (let k = 0; k < unit.length; k++) origin.push(i);
  }
  return { folded, origin };
}

function maskExactWords(masked, text, folded, origin, words) {
  for (const word of words) {
    for (let index = folded.indexOf(word); index !== -1; index = folded.indexOf(word, index + 1)) {
      const start = origin[index] ?? 0;
      const end = (origin[index + word.length - 1] ?? 0) + 1;
      const wholeWord = (start === 0 || !isWordUnit(text.charAt(start - 1))) && (end === text.length || !isWordUnit(text.charAt(end)));
      if (wholeWord) maskRange(masked, start, end);
    }
  }
}

function maskPatternsOnText(masked, folded, origin, patterns) {
  for (const pattern of patternsFor(folded, patterns)) {
    pattern.lastIndex = 0;
    for (let match = pattern.exec(folded); match; match = pattern.exec(folded)) {
      maskRange(masked, origin[match.index] ?? 0, (origin[match.index + match[0].length - 1] ?? 0) + 1);
      if (match.index === pattern.lastIndex) pattern.lastIndex += 1; // no zero-length loops
    }
  }
}

const isEmpty = ({ words, patterns }) => words.length === 0 && patterns.length === 0;

function maskList(text, list) {
  if (isEmpty(list)) return text;
  const { folded, origin } = foldWithMap(text);
  const masked = text.split("");
  maskExactWords(masked, text, folded, origin, list.words);
  maskPatternsOnText(masked, folded, origin, list.patterns);
  applySkeletonPasses(masked, text, list.entries, list.patterns);
  const reread = withRealG(text);
  if (reread !== text) applySkeletonPasses(masked, reread, list.entries, list.patterns);
  return masked.join("");
}

// A token's runs of letters, with everything between them: "count+=2" is
// "count" and "+=2".
const LETTER_RUNS = /([^\p{L}\p{M}'\u2019]+)/u;

// Safe words inside a longer token ("Nigeria-based", "count+=2") show, and
// what stands between them is judged on its own, because the joined form is
// what got masked. A token that spells a listed word stays masked.
function restoreInside(token, kept, list, judge) {
  const parts = token.split(LETTER_RUNS);
  if (!parts.some(isSafeWord) || isStretchedWord(buildSkeleton(token).skeleton, list.entries)) return kept;
  let [out, between] = ["", ""];
  for (const part of parts) {
    if (isSafeWord(part)) {
      out += judge(between) + part;
      between = "";
    } else between += part;
  }
  return out + judge(between);
}

// Gives back the answer it already has: code repeats itself a lot, and one
// look through the whole list costs too much to do again for every "=2".
function remembered(work) {
  const answers = new Map();
  return (text) => {
    if (!answers.has(text)) answers.set(text, work(text));
    return answers.get(text);
  };
}

// No listed word is one character long.
const SHORTEST_LISTED = 2;

// Puts back every safe word the list masked by accident.
function restoreSafeWords(masked, original, list) {
  if (masked === original) return masked;
  const judge = remembered((text) => (text.length < SHORTEST_LISTED ? text : maskList(text, list)));
  return original.replace(/\S+/g, (token, at) => {
    const kept = masked.slice(at, at + token.length);
    if (kept === token || isSafeWord(token)) return token;
    return restoreInside(token, kept, list, judge);
  });
}

/** The text with every filtered word masked by "#". Non-strings pass through. */
export function applyWordFilter(input, wordsRaw) {
  if (typeof input !== "string") return input;
  const text = maskBannedEmoji(input);
  if (typeof wordsRaw !== "string") return text;
  const { own, shared } = splitBuiltin(wordsRaw);
  const ownMasked = maskList(text, own);
  if (isEmpty(shared)) return ownMasked;
  const masked = restoreSafeWords(maskList(text, shared), text, shared).split("");
  for (let i = 0; i < masked.length; i++) if (ownMasked[i] === "#") masked[i] = "#";
  return masked.join("");
}

/** A username's skeleton, for the sign-up check. */
export function normalizeUsernameForFilter(value) {
  let out = "";
  for (const unit of String(value ?? "").toLowerCase()) if (!INVISIBLE_UNITS.has(unit)) out += skeletonLetters(unit);
  return out;
}

function holdsListed(lowered, { words, entries, patterns }) {
  if (words.some((piece) => lowered.includes(piece)) || hasStretchedWord(lowered, entries)) return true;
  return patternsFor(lowered, patterns).some((pattern) => {
    pattern.lastIndex = 0;
    return pattern.test(lowered);
  });
}

function listContains(lowered, list) {
  const reread = withRealG(lowered);
  return holdsListed(lowered, list) || (reread !== lowered && holdsListed(reread, list));
}

/** Loose substring check (usernames, titles): any word, skeleton or pattern anywhere. */
export function containsFilteredWord(text, wordsRaw) {
  if (typeof wordsRaw !== "string" || !wordsRaw.trim()) return false;
  const lowered = String(text ?? "").toLowerCase();
  const { own, shared } = splitBuiltin(wordsRaw);
  return listContains(lowered, own) || (!isSafeWord(lowered) && listContains(lowered, shared));
}
