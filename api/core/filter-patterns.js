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

// Owner-written regex and glob entries for the word filter, compiled only
// when they can't be made to backtrack for ages: the filter runs on every
// post, so one slow pattern would price every post in CPU time.
const MAX_PATTERN_QUANTIFIERS = 6;
const MAX_GLOB_WILDCARDS = 4;
const MAX_WIDE_QUANTIFIERS = 2;
const UNBOUNDED_AT = /^\{[0-9]+,\}/;

/** Text that looks like a regex rather than a plain word. */
export const REGEX_HINT = /\\|\(\?|\[[^\]]*\]|\||\{[\d,]+\}|\^|\$|\.\*/;

const quantifiedAfter = (rest) => rest[0] === "+" || rest[0] === "*" || UNBOUNDED_AT.test(rest);

// Index of the "]" closing the class that opens at `open`, skipping escapes.
function classEnd(pattern, open) {
  let i = open + 1;
  while (i < pattern.length && pattern[i] !== "]") i += pattern[i] === "\\" ? 2 : 1;
  return i;
}

// A quantified group that holds a quantifier, like (a+)+ : the classic
// exponential shape. Quantifiers inside count for every enclosing group.
function hasNestedQuantifiers(pattern) {
  const groups = [];
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "\\") {
      i += 1;
      continue;
    }
    if (ch === "[") {
      i = classEnd(pattern, i);
      continue;
    }
    if (ch === "(") {
      groups.push({ quantified: false });
      continue;
    }
    if (ch === ")" && groups.length > 0) {
      const group = groups.pop();
      if (group.quantified && quantifiedAfter(pattern.slice(i + 1))) return true;
      if (group.quantified) for (const enclosing of groups) enclosing.quantified = true;
    }
    if ((ch === "+" || ch === "*" || UNBOUNDED_AT.test(pattern.slice(i))) && groups.length > 0) {
      groups[groups.length - 1].quantified = true;
      if (ch === "{") i = pattern.indexOf("}", i);
    }
  }
  return false;
}

// Branches of a group body split on top-level "|".
function topLevelBranches(body) {
  const branches = [];
  let depth = 0;
  let current = "";
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === "\\") {
      current += ch + (body[i + 1] ?? "");
      i += 1;
      continue;
    }
    if (ch === "[") {
      const end = classEnd(body, i);
      current += body.slice(i, end + 1);
      i = end;
      continue;
    }
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (ch === "|" && depth === 0) {
      branches.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  branches.push(current);
  return branches;
}

// A quantified alternation whose branches can match the same text, like
// (a|a)+ or (ab|a)+. Only distinct single literal characters are safe.
function hasOverlappingAlternation(pattern) {
  const groups = [];
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i];
    if (ch === "\\") {
      i += 1;
      continue;
    }
    if (ch === "[") {
      i = classEnd(pattern, i);
      continue;
    }
    if (ch === "(") {
      groups.push(i + 1);
      continue;
    }
    if (ch === ")" && groups.length > 0) {
      const start = groups.pop();
      if (!quantifiedAfter(pattern.slice(i + 1))) continue;
      const body = pattern.slice(start, i).replace(/^\?(?::|=|!|<=|<!|<[A-Za-z_][A-Za-z0-9_]*>)/, "");
      const branches = topLevelBranches(body);
      if (branches.length < 2) continue;
      const singles = branches.every((branch) => /^[^\\.[\]()|?*+{}^$]$/u.test(branch));
      if (!singles || new Set(branches.map((branch) => branch.toLowerCase())).size !== branches.length) return true;
    }
  }
  return false;
}

// Polynomial shapes: more than two wide quantified atoms (.*, \w+, [^x]*),
// or the same atom quantified twice in a row (a*a*).
// Inside a class a backslash always starts an escape ([^\]\\]): if it could
// also match alone, these two checks would backtrack exponentially themselves.
const WIDE_QUANTIFIED = /(?:\.|\\[wWdDS]|\[\^(?:\\[\s\S]|[^\]\\])*\])(?:[+*]|\{[0-9]+,\})/g;
const REPEATED_QUANTIFIED = /(\\.|\.|\[(?:\\[\s\S]|[^\]\\])*\]|[^\\()[\]|?*+{}^$])[+*]\1[+*]/u;
const hasPolynomialRun = (pattern) =>
  (pattern.match(WIDE_QUANTIFIED) || []).length > MAX_WIDE_QUANTIFIERS || REPEATED_QUANTIFIED.test(pattern);
const unboundedQuantifiers = (pattern) => (pattern.match(/[+*]|\{[0-9]+,\}/g) || []).length;

/** True when a pattern could backtrack badly; such entries are dropped. */
export const isPatternTooSlow = (pattern) =>
  hasNestedQuantifiers(pattern) || unboundedQuantifiers(pattern) > MAX_PATTERN_QUANTIFIERS ||
  hasOverlappingAlternation(pattern) || hasPolynomialRun(pattern);

// "\u1F595"-style escapes past the BMP become "\u{1F595}", which needs the u flag.
function braceAstralEscapes(pattern) {
  const braced = pattern.replace(/\\u\{?([0-9A-Fa-f]{5,8})\}?(?![0-9A-Fa-f])/g, "\\u{$1}");
  return { pattern: braced, astral: braced !== pattern };
}

/** A global, case-insensitive regex for a pattern, or null when it's invalid or too slow. */
export function compilePatternRegex(body, ownerFlags = "") {
  try {
    let flags = (ownerFlags || "").replace(/g/g, "");
    if (!flags.includes("i")) flags += "i";
    const { pattern, astral } = braceAstralEscapes(body);
    if (astral && !flags.includes("u")) flags += "u";
    if (isPatternTooSlow(pattern)) return null;
    return new RegExp(pattern, flags + "g");
  } catch {
    return null;
  }
}

/** "/body/flags" entries. */
export function compileRegexEntry(word) {
  const match = word.match(/^\/(.+)\/([a-z]*)$/);
  return match ? compilePatternRegex(match[1], match[2]) : null;
}

const escapeRegexUnit = (unit) => unit.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Glob entries: "*" is any run of non-space; "\*" is a literal star. */
export function compileGlobEntry(word) {
  if ((word.match(/\*/g) || []).length > MAX_GLOB_WILDCARDS) return null;
  let pattern = "";
  for (let i = 0; i < word.length; i++) {
    const unit = word.charAt(i);
    if (unit === "\\" && i + 1 < word.length) {
      pattern += escapeRegexUnit(word.charAt(i + 1));
      i += 1;
    } else {
      pattern += unit === "*" ? "\\S*" : escapeRegexUnit(unit);
    }
  }
  return compilePatternRegex(pattern, "");
}

// Building a pattern and trying it the first time takes about a millisecond,
// and the list has hundreds. Nearly all need some piece of plain text to be
// there, so a text without that piece never touches the pattern.

// Upper case last: it brings "ſ" and "s", or "ς" and "σ", to one letter, as
// the "i" flag does.
const caseless = (text) => text.toLowerCase().toUpperCase();

/** The longest plain text every match has to hold, or "" when it isn't clear. */
export function requiredText(pattern) {
  if (topLevelBranches(pattern).length > 1) return "";
  let best = "";
  let run = "";
  let depth = 0;
  const endRun = () => {
    if (run.length > best.length) best = run;
    run = "";
  };
  for (let i = 0; i < pattern.length; i++) {
    let unit = String.fromCodePoint(pattern.codePointAt(i));
    if (unit === "[") {
      endRun();
      i = classEnd(pattern, i);
      continue;
    }
    if (unit === "\\") {
      unit = pattern[i + 1] ?? "";
      i += 1;
      if (/[dDwWsSbB]/.test(unit)) {
        endRun();
        continue;
      }
      // Any other letter or number starts something longer, like \u0041.
      if (!/^[!-/:-@[-`{-~]$/.test(unit)) break;
    } else if ("()".includes(unit)) {
      endRun();
      depth += unit === "(" ? 1 : -1;
      continue;
    } else if (unit === "{") {
      endRun();
      const end = pattern.indexOf("}", i);
      if (end === -1) break;
      i = end;
      continue;
    } else if (".^$+*?|}]".includes(unit)) {
      endRun();
      continue;
    } else {
      i += unit.length - 1;
    }
    if (depth > 0) continue;
    const next = pattern[i + 1];
    if (next !== "?" && next !== "*" && next !== "{") run += unit;
    if (next === "?" || next === "*" || next === "{" || next === "+") endRun();
  }
  endRun();
  return best;
}

// "Any letter or number" is most of what building one of our patterns costs,
// because it takes in all of Unicode. In a plain ASCII text it can only be one of these.
const ANY_LETTER = "[\\p{L}\\p{N}]";
const ASCII_LETTER = "[a-z0-9]";
const isAscii = (text) => !/[^\0-\x7f]/.test(text);

/** The same pattern for texts that are all ASCII: same hits, ten times cheaper to build. */
export const asciiPattern = (source) => source.replaceAll(ANY_LETTER, ASCII_LETTER);

/** One pattern of the list: the text it needs, and the regex, built when it's first needed. */
export function lazyPattern(source, build, buildAscii = null) {
  let regex;
  let ascii;
  return {
    needs: caseless(requiredText(source)),
    regex: (forAscii) => (forAscii && buildAscii ? ascii ??= buildAscii() : regex ??= build()),
  };
}

/** The regexes that could match this text at all. */
export function patternsFor(text, patterns) {
  const folded = caseless(text);
  const ascii = isAscii(text);
  return patterns.filter(({ needs }) => folded.includes(needs)).map(({ regex }) => regex(ascii));
}
