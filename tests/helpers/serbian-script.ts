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

// Serbian script helpers for the sr (Cyrillic) and sr-Latn bundles. The
// mapping is the standard 1:1 Serbian one (lj/nj/dž are single letters).
// Text that is not Serbian stays Latin in both bundles: {placeholders}, URLs,
// domains, paths, code identifiers, tokens with digits, words that use
// q/w/x/y, and the brand and technical names listed in LATIN_WORDS.

const LATIN_TO_CYRILLIC: Readonly<Record<string, string>> = Object.freeze({
  a: "а", b: "б", c: "ц", č: "ч", ć: "ћ", d: "д", đ: "ђ", e: "е", f: "ф", g: "г", h: "х", i: "и",
  j: "ј", k: "к", l: "л", m: "м", n: "н", o: "о", p: "п", r: "р", s: "с", š: "ш", t: "т", u: "у",
  v: "в", z: "з", ž: "ж",
});
const DIGRAPHS: Readonly<Record<string, string>> = Object.freeze({ lj: "љ", nj: "њ", dž: "џ" });
const CYRILLIC_TO_LATIN = Object.freeze(Object.fromEntries([
  ...Object.entries(LATIN_TO_CYRILLIC), ...Object.entries(DIGRAPHS),
].map(([latin, cyrillic]) => [cyrillic, latin])));

// Kept Latin wherever they appear: brands, file formats, units, keyboard keys.
export const LATIN_WORDS = Object.freeze(new Set([
  "Accounts", "Aegis", "NCMEC", "Authenticator", "AutoMod", "Claude", "Cursor", "MCP", "Bitwarden", "CSS", "Ctrl", "End", "Enter", "Esc",
  "GIF", "Google", "HTML", "Home", "IP", "iPad", "iPhone", "JPEG", "JSON", "KB", "Konami", "Mac", "Mastodon",
  "MiB", "PNG", "Polytoria", "QR", "Resend", "SHA", "Tab", "Twemoji", "URI", "URL", "ZIP", "glob", "graphviz",
  "API", "KiB", "DMCA", "FTC", "otpauth", "https", "http", "GPS", "CAPTCHA", "Discord", "Anubis", "UTC", "phpBB", "NodeBB", "Discourse", "MB", "CSV", "RSS",
]));
// Multi-word names and code snippets kept verbatim.
const LATIN_PHRASES = ["sudo forumctl setup-key", "Do Not Track", "Wempo Chat", "Global Privacy Control", "Cloudflare Workers AI", "Cloudflare", "Variables and Secrets", "body { font-family: serif; }", "a–z", "CC-BY 4.0", "twemoji-flags", "twemoji-constituent-flags", "(ISC)", "Comic Neue", "Comic Sans", "tweemoji-brazil-state-flags", "MOREmoji", "```graphviz", "```dot", "Clef-flash", "::tag", "Claude Code", "Gemma 4", "/c/general", "https://",
  "wempo's forum", "proof-of-work", "Settings → Connectors → Add custom connector", "type:id", "(http, https", "Discord Developer Portal", "disabled:", "optional:", "required:", "staff:", "members:", "latest (", "new (", "bookmarks (", "posted (", "RSS-", "Gark", "Application ID",
  // Button names quoted from other apps (Discord, Claude).
  "„custom connector“", "„MCP server“", "„New Application“", "„Create“", "„Installation“", "„User Install“", "„Install Link“", "„None“", "„Save Changes“", "„Bot“", "„Reset Token“", "„Copy“", "„Public Bot“", "„Message Content Intent“", "„General Information“", "„Application ID“", "„bot“", "„View Channels“", "„Read Message History“", "„URL Generator“", "„OAuth2“", "„Continue“", "„Authorize“"].sort((a, b) => b.length - a.length);
// Single-letter key names, only on the keyboard-shortcut strings.
const SHORTCUT_KEY = /^(shortcuts|ux\.keys|newcomer\.tipPostKeys|post\.keysHint)/;
const SHORTCUT_LETTERS = new Set(["C", "G", "H", "J", "K"]);

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const PROTECTED = new RegExp([
  ...LATIN_PHRASES.map(escape),
  String.raw`\{\w+\}`,
  // Post markup such as [date=… timezone="Europe/Paris"] or [details="title"]
  // is syntax members type, so it stays Latin in both scripts.
  String.raw`\[[^\]\n]{0,120}\]`,
  String.raw`https?://\S+`,
  String.raw`[A-Za-z][\w-]*(?:\.[A-Za-z][\w-]*)+`,
  String.raw`(?<![\p{L}\p{N}])/[A-Za-z]+/?`,
  String.raw`#[0-9A-Fa-f]{3,8}\b`,
  String.raw`\b\w*_\w*\b`,
  String.raw`\b[A-Za-z]*\d\w*`,
].join("|"), "gu");
const LATIN_WORD = /[A-Za-zČčĆćĐđŠšŽž]+/g;

function keepsLatin(word: string, key: string): boolean {
  if (/[qwxyQWXY]/.test(word) || LATIN_WORDS.has(word)) return true;
  return SHORTCUT_KEY.test(key) && SHORTCUT_LETTERS.has(word);
}

// Calls convert(segment) on the parts of text outside protected spans.
function mapUnprotected(text: string, convert: (segment: string) => string): string {
  let out = "";
  let last = 0;
  for (const match of text.matchAll(PROTECTED)) {
    out += convert(text.slice(last, match.index)) + match[0];
    last = match.index + match[0].length;
  }
  return out + convert(text.slice(last));
}

const withCase = (source: string, cyrillic: string): string => (source.charAt(0) === source.charAt(0).toLowerCase() ? cyrillic : cyrillic.toUpperCase());

function wordToCyrillic(word: string): string {
  let out = "";
  for (let index = 0; index < word.length;) {
    const pair = word.slice(index, index + 2);
    const digraph = DIGRAPHS[pair.toLowerCase()];
    if (digraph) {
      out += withCase(pair, digraph);
      index += 2;
    } else {
      const char = word.charAt(index);
      out += withCase(char, LATIN_TO_CYRILLIC[char.toLowerCase()] ?? char);
      index += 1;
    }
  }
  return out;
}

export function toCyrillic(text: string, key = ""): string {
  return mapUnprotected(text, (segment) => segment.replace(LATIN_WORD,
    (word) => (keepsLatin(word, key) ? word : wordToCyrillic(word))));
}

export function toLatin(text: string): string {
  const chars = [...text];
  return chars.map((char, index) => {
    const latin = CYRILLIC_TO_LATIN[char.toLowerCase()];
    if (!latin) return char;
    if (char === char.toLowerCase()) return latin;
    const next = chars[index + 1] ?? "";
    const nextIsUpper = next !== next.toLowerCase();
    return nextIsUpper ? latin.toUpperCase() : latin.charAt(0).toUpperCase() + latin.slice(1);
  }).join("");
}

// Latin letters left after removing everything allowed to stay Latin.
export function strayLatin(text: string, key = ""): string[] {
  const stray: string[] = [];
  mapUnprotected(text, (segment) => {
    for (const [word] of segment.matchAll(LATIN_WORD)) if (!keepsLatin(word, key)) stray.push(word);
    return segment;
  });
  return stray;
}
