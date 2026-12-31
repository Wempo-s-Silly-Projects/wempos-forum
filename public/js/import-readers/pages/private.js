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

// What never leaves the owner's computer (pages/): email addresses, wherever
// and however they're written, and everything a signed-out visitor couldn't
// read. Both run before a single post is handed on.

export const EMAIL_GONE = "[email removed]";
export const NOT_SHOWN_DETAIL = "saved while signed in, and nothing shows a visitor could read it";
export const CLOSED_DETAIL = "visitors could not read this";

const MAX_NAME = 64;
const MAX_HOST = 253;
/** What can sit between the parts of an address: markup and letters nobody sees. */
const UNSEEN = "\\p{Default_Ignorable_Code_Point}";
const JUNK = `[\\s*_~|\`\\\\${UNSEEN}]*`;
const LOOSE = `(?:[*~|\`\\\\${UNSEEN}]|__){0,8}`;
/** "@" in words nobody uses for anything else, and "at" itself. */
const AT_NAME = "\\u00e4t|arroba|arobase|klammeraffe|chiocciola|chez|\\u0430\\u0442|\\u0441\\u043e\\u0431\\u0430\\u043a\\u0430";
/** Signs people put around "at" and "dot": *at*, |at|, "at". */
const DRESS = "[#|*'\"~]{1,2}";
/** "@", its look-alikes and codes, and the ways people spell it out. */
const AT = new RegExp([
  "@|\\uff20|\\ufe6b|\\u24d0|\\u24b6|%(?:25)*40|%EF%BC%A0|&#0*64;?|&#x0*40;?|&commat;",
  `[([{<]{1,2}${JUNK}(?:a|at|@|${AT_NAME})${JUNK}[)\\]}>]{1,2}`,
  `[ \\t]?${DRESS}(?:at|${AT_NAME})${DRESS}|[ \\t][-_]{1,2}(?:at|${AT_NAME})[-_]{1,2}(?=[ \\t])`,
  `(?<=[\\s_-])(?:at|AT|At|${AT_NAME})(?=[\\s_-])`,
].join("|"), "giu");
const NAME_END = new RegExp(`(?:(?:[*~|\`]|__){0,4}([\\p{L}\\p{N}!#$%'+^_{}~.${UNSEEN}-]{1,${MAX_NAME}})|"[^"\\n]{1,${MAX_NAME}}")${LOOSE}[ \\t]{0,2}${LOOSE}[ \\t]{0,2}$`, "u");
const LABEL = `[\\p{L}\\p{N}](?:[\\p{L}\\p{N}${UNSEEN}-]{0,61}[\\p{L}\\p{N}])?`;
const DOT_WORD = "(?:dot|DOT|Dot|punkt|PUNKT|Punkt|punto|point|\\u0442\\u043e\\u0447\\u043a\\u0430)";
const DOT_SIGN = "[.\\u3002\\uff0e\\uff61]";
const DOT = `(?:${LOOSE}${DOT_SIGN}${LOOSE}|[ \\t]?[([{<]{1,2}[ \\t]?(?:\\.|${DOT_WORD})[ \\t]?[)\\]}>]{1,2}[ \\t]?|[ \\t]?${DRESS}${DOT_WORD}${DRESS}[ \\t]?|[ \\t_-]{1,2}${DOT_WORD}[ \\t_-]{1,2}|[ \\t]\\.[ \\t]?|\\.[ \\t]|,)`;
const TIGHT_DOT = `${LOOSE}(?:${DOT_SIGN}|%(?:25)*2e)${LOOSE}`;
/** The forum may have made a link of the host. */
const LINKED = "(?:\\[|https?:\\/\\/)?";
const TIGHT_HOST = new RegExp(`^(?:${LINKED}|${LOOSE}[ \\t]{0,2})${LABEL}(?:${TIGHT_DOT}${LABEL}){1,8}`, "iu");
const NUMBER_HOST = /^\[?(?:\d{1,3}\.){3}\d{1,3}\]?/;
const LOOSE_HOST = new RegExp(`^${LOOSE}[ \\t_-]{0,2}(${LABEL})((?:${DOT}${LABEL}){1,4})`, "u");
const ENDINGS = new Set("com net org edu gov mil int info biz name eu de at ch fr es it nl be uk us ca au nz ie se no dk fi pl cz sk hu ro bg gr tr ru ua by br mx ar cl jp cn tw kr in id th vn il za pt lt lv ee si hr rs me tv cc io co ai app dev gg xyz online site example test invalid".split(" "));
/** "write me at gmail.com" has a bare "at", so the host has to be a mail one. */
const MAIL_HOST = /^(?:g(?:oogle)?mail|hotmail|yahoo|ymail|outlook|live|msn|aol|icloud|mac|me|gmx|web|t-online|freenet|mail|yandex|rambler|bk|list|inbox|proton(?:mail)?|pm|tutanota|zoho|comcast|verizon|btinternet|orange|wanadoo|free|laposte|libero|wp|o2|onet|interia|seznam|qq|163|126|naver|hanmail|daum)\./i;

const wordsIn = (text) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const endsRight = (host) => ENDINGS.has(wordsIn(host).at(-1) ?? "");
/** The sign itself, not a word for it. */
const SIGN = /^(?:@|\uff20|\ufe6b|&)/;
const HAS_DOT_WORD = new RegExp(DOT_WORD);

/** The host at the start of `after`, or "". `bare`: the sign was only the word "at". */
function hostIn(before, after, sign) {
  const bare = /^at$/i.test(sign);
  const number = NUMBER_HOST.exec(after);
  if (number && !bare) return number[0];
  const tight = TIGHT_HOST.exec(after)?.[0] ?? "";
  if (tight && !bare && /\p{L}/u.test(tight.split(/[.\u3002\uff0e\uff61]|%(?:25)*2e/i).at(-1))) return tight;
  if (tight && MAIL_HOST.test(tight.replace(/^[^\p{L}\p{N}]+/u, ""))) return tight;
  const loose = LOOSE_HOST.exec(after);
  // "me @ work. in the evening": a lone sign takes no dot with a gap on one side.
  const isSentence = loose && !bare && /\s$/.test(before) && /[^\s.]\.\s|\s\.[^\s.]/.test(loose[0]);
  if (loose && !isSentence && endsRight(loose[0]) && (!bare || HAS_DOT_WORD.test(loose[2]) || /[([{<]/.test(loose[2]))) return loose[0];
  // name (at) host, with no ending: still an address, if it was spelled out on purpose.
  return /^[([]/.test(sign) ? /^[ \t]{0,2}[\p{L}\p{N}-]{2,63}(?![\p{L}\p{N}])/u.exec(after)?.[0] ?? "" : "";
}

/** Finds the address around the sign at [from, to): [start, end], or null. */
function around(text, from, to, sign) {
  let before = text.slice(Math.max(0, from - MAX_NAME - 12), from);
  let after = text.slice(to, to + MAX_HOST);
  // A line break beside the sign: "me<br>@site.org". Only with an ending everybody knows: "@jo.hill" may be a member.
  const [gapBefore] = /[ \t]*\n[ \t]*$/.exec(before) ?? [""];
  const [gapAfter] = /^[ \t]*\n[ \t]*/.exec(after) ?? [""];
  const isBroken = gapBefore !== "" || gapAfter !== "";
  if (isBroken && !SIGN.test(sign)) return null;
  before = before.slice(0, before.length - gapBefore.length);
  after = after.slice(gapAfter.length);
  const name = NAME_END.exec(before);
  const host = name ? hostIn(before, after, sign) : "";
  if (host === "" || (isBroken && !endsRight(host))) return null;
  return [from - gapBefore.length - (before.length - name.index), to + gapAfter.length + host.length];
}

/** A name as people compare it: another case, look-alike letters and spaces
 *  nobody sees don't make it somebody else's. */
export const nameKey = (name) => String(name ?? "").normalize("NFKC").replace(/[\p{Default_Ignorable_Code_Point}\p{Cc}]/gu, (c) => (/\s/.test(c) && c !== "\ufeff" ? " " : "")).replace(/\s+/g, " ").trim().toLowerCase();

/** The text without email addresses, and how many there were. */
export function scrubEmails(text) {
  if (!text) return { text, count: 0 };
  let out = "";
  let at = 0;
  let count = 0;
  for (const m of text.matchAll(AT)) {
    if (m.index < at) continue;
    const found = around(text, m.index, m.index + m[0].length, m[0]);
    if (!found) continue;
    let [start, end] = found;
    start = Math.max(start, at);
    if (text.slice(Math.max(at, start - 7), start).toLowerCase() === "mailto:") start -= 7;
    out += text.slice(at, start) + EMAIL_GONE;
    at = end;
    count += 1;
  }
  return { text: out + text.slice(at), count };
}

/** Markdown links to an address (or to Cloudflare's scrambled copy of one)
 *  lose the link, bare ones go. Then every address in the words. */
export function scrubPost(text) {
  let count = 0;
  const withoutLinks = text
    .replace(/\[([^[\]\n]{0,300})\]\((?:mailto:|[^()\s]{0,200}\/cdn-cgi\/l\/email-protection)[^()\s]{0,2000}\)/gi, (_m, words) => { count += 1; return words; })
    .replace(/(?:mailto:|https?:\/\/[^\s/()]{1,253}\/cdn-cgi\/l\/email-protection)[^\s()<>[\]]{0,2000}/gi, () => { count += 1; return EMAIL_GONE; });
  const clean = scrubEmails(withoutLinks);
  return { text: clean.text, count: Math.max(count, clean.count) };
}

/**
 * Which boards and topics a signed-out visitor could read, from what the saved
 * pages show. A page saved signed out proves its own topic and board. A page
 * saved signed in proves nothing: its board needs a visitor's page beside it, or
 * the owner's word. "You can't read this", told to a visitor, closes. When the
 * pages disagree the newest visitor's page counts, and a tie closes.
 */
export class VisitorView {
  #boards = new Map(); // id -> { read, closed } newest save times
  #topics = new Map();
  #owner;

  /** `openBoards` and `closedBoards`: ids the owner ticked. */
  constructor(ticked) {
    this.decide(ticked);
  }

  decide({ openBoards = [], closedBoards = [] } = {}) {
    this.#owner = new Map([...[...openBoards].map((id) => [id, true]), ...[...closedBoards].map((id) => [id, false])]);
  }

  #mark(map, id, what, at) {
    if (!id) return;
    const known = map.get(id) ?? { read: null, closed: null };
    known[what] = Math.max(known[what] ?? 0, at ?? 0);
    map.set(id, known);
  }

  /** A topic page a visitor read. */
  read(boardId, topicId, at) {
    this.#mark(this.#boards, boardId, "read", at);
    this.#mark(this.#topics, topicId, "read", at);
  }

  refused(what, id, at) {
    if (what === "board") this.#mark(this.#boards, id, "closed", at);
    if (what === "topic") this.#mark(this.#topics, id, "closed", at);
  }

  static #open(known) {
    if (known?.closed === null || known?.closed === undefined) return known ? known.read !== null : null;
    return known.read !== null && known.read > known.closed;
  }

  /** true, false, or null: nothing shows it, so the owner is asked. */
  board(id) {
    if (this.#owner.has(id)) return this.#owner.get(id);
    return VisitorView.#open(this.#boards.get(id));
  }

  /** Did the owner say so in so many words? */
  isTicked(id) { return this.#owner.get(id) === true; }

  /** Did a page saved signed out show it? */
  wasRead(topicId) { return (this.#topics.get(topicId)?.read ?? null) !== null; }

  /** May this topic's posts come? A post saved signed out always may, unless
   *  its board or topic closed later. Moved on to a board that nothing shows was
   *  open: the owner is asked. */
  topic(id, boardId) {
    if (this.#owner.get(boardId) === false) return false;
    const own = VisitorView.#open(this.#topics.get(id));
    if (own === false) return false;
    if (own === true && !boardId) return true;
    return this.board(boardId);
  }
}
