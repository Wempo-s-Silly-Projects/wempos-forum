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

// Text inside a public post that the old forum never showed a visitor:
// "log in to see this" boxes and custom codes that swallow their text
// (staff notes). It must not turn public by moving house.
//
// Which codes hide is read from the backup's own code table (phpBB
// bbcodes, XenForo bb_code, MyBB mycode): the code's HTML is looked at, and
// text that wouldn't show there is hidden. Codes from add-ons are not in a
// table, so the ones known for hiding are named here.
import { showsToken } from "./html-text.js";
import { decodeEntities, textOf } from "./markup.js";
import { num, str } from "./common.js";

/** Hide/log-in add-ons for phpBB, XenForo, MyBB and Flarum. */
const HIDING_NAME = /^(?:hide|hidden|showto|login|loggedin|membersonly|registeredonly)|2see$|hide$/;
/** The names add-ons use; [oldhide] only sounds like one. */
const ADDON_NAME = /^(?:hide|hidden|showto|login|loggedin|membersonly|registeredonly)|2see$/;
const HIDING = new Set(["REPLY", "REPLYTHANKS", "LIKE", "LIKES", "THANKS", "POSTS", "DAYS", "CLUB", "USERS", "USERIDS", "USERGROUP", "USERGROUPS", "GUEST", "GUESTS", "REG", "REGISTERED", "MEMBER", "MEMBERS"]);
// Who may read it, in the languages most old forums spoke. These words say it alone...
const FOR_SOME = /(?<!\p{L})(?:log(?:ged)?[ -]?(?:in|on)|sign(?:ed)?[ -]?in|registered (?:users?|members?|people)|members[ -]?only|guests?|private|g[aä]st(?:e|en)?|invit[ée]e?s?|connect[ée]e?s?|membres?|leden|гост(?:ь|я|и|ей|ям|ю|ями))(?!\p{L})|registrier|angemeldet|eingeloggt|enregistr|registrad|conectad|logad|registrat|identificad|ingelogd|geregistreerd|zalogowan|zarejestrowan|зарегистр|авториз/iu;
// ...and these only next to a word that sets a limit: "for members", not "mention a member".
const PEOPLE = /(?<!\p{L})(?:members?|users?|visitors?|staff|mods?|moderators?|admins?|administrators?|vips?|repl(?:y|ied|ying)|posted|leden|utenti|membri)(?!\p{L})|mitglied|benutzer|nutzer|utilisateur|miembro|membro|usuari|usuári|użytkownik|участник|пользовател/iu;
const LIMIT = /(?<!\p{L})(?:only|for|visible|shown|must|unless|until|after|nur|für|sichtbar|seulement|uniquement|pour|solo|sólo|solamente|para|per|somente|só|apenas|tylko|dla|alleen|voor|только|для)(?!\p{L})/iu;
/** What the forum's own words about a code say: not everybody may read its text. */
const forSome = (words) => FOR_SOME.test(words) || (PEOPLE.test(words) && LIMIT.test(words));
const TOKEN = "\u0002";

/** Upper-case names are how the parsers store tags. */
const tagName = (name) => name.replace(/=.*$/s, "").trim().toUpperCase();

const RANK = { text: 0, spoiler: 1, nothing: 2 };
const CLICKABLE = /\son(?:click|toggle|focus|mouse\w+)\s*=|<(?:button|label)\b|\sdata-(?:show|hide|toggle|bs-toggle)\s*=|\sclass\s*=\s*["'][^"']*(?:spoil|btn|button|toggle|collaps|accordion)/i;
const HIDERS = /\s(?:style|class|hidden)(?:\s*=\s*(?:"[^"]*"|'[^']*'))?(?=[\s/>])/gi;

function howShown(html, token) {
  if (showsToken(html, token)) return "text";
  return CLICKABLE.test(html) && showsToken(html.replace(HIDERS, ""), token) ? "spoiler" : "nothing";
}

const worst = (all) => all.reduce((a, b) => (RANK[b] > RANK[a] ? b : a), "text");

export class CustomCodes {
  /** Code -> what a visitor saw of its text. */
  codes = new Map();
  /** Codes known to hide nothing: switched off, or read by their own rule. */
  plain = new Set();
  /** MyBB's MGW Hide add-on: its tags, exactly as typed. */
  boxes = [];
  /** Hiding MyBB codes that aren't a plain [tag]text[/tag]. */
  patterns = [];

  set(name, shows) {
    const tag = tagName(name);
    // [note] and [note=x] are two rows: one that hides is enough.
    if (tag !== "") this.codes.set(tag, worst([shows, this.codes.get(tag) ?? "text"]));
  }

  isKnown(tag) {
    return this.codes.has(tag) || this.hides(tag);
  }

  hides(tag) {
    const own = this.codes.get(tag);
    if (own === "nothing") return true;
    if (this.plain.has(tag)) return false;
    const plain = tag.replace(/[^A-Z0-9]/g, "").toLowerCase();
    if (HIDING_NAME.test(plain)) return true;
    // The forum's own [club] box, defined to show its text, is no add-on.
    return own === undefined && HIDING.has(tag);
  }

  isSpoiler(tag) {
    return this.codes.get(tag) === "spoiler";
  }

  /** A code that is switched off shows as typed. One with an add-on's name
   *  may be off because the add-on took over, so that one still hides. */
  switchedOff(name) {
    const tag = tagName(name);
    if (tag !== "" && !ADDON_NAME.test(tag.replace(/[^A-Z0-9]/g, "").toLowerCase())) this.plain.add(tag);
  }

  /** The caller knows these tags show their text. */
  showAlways(tags) {
    for (const tag of tags) this.plain.add(tagName(tag));
  }

  /** A row of mgw_hide_tags. The add-on cuts [tag]...[/tag] before anything
   *  else is read, code blocks too, and nothing but that exact form. */
  addMgwHide(row) {
    const tag = str(row.tag_name);
    if (tag === "") return;
    this.plain.add(tagName(tag));
    if (num(row.is_active) === 1) this.boxes.push(tag.toLowerCase());
  }

  /** The add-on's own switch: off means its tags show as typed. */
  mgwHideOff() {
    this.boxes.length = 0;
  }

  /** The text without what MGW Hide cuts, in the add-on's order. */
  withoutBoxes(text) {
    return [...this.boxes].sort().reduce((so, tag) => {
      const next = cutBoxes(so.text, tag);
      return { text: next.text, hidden: [...so.hidden, ...next.hidden] };
    }, { text, hidden: [] });
  }

  addPhpbb(row) {
    const html = forVisitor(str(row.bbcode_tpl));
    const match = str(row.bbcode_match);
    const inside = match.slice(match.indexOf("]") + 1).match(/\{[A-Z_]+\d*\}/g) ?? [];
    // A question we can't answer may show a visitor less.
    const asks = /<xsl:(?:if|when)\b[^<>]*\$|<!--\s*(?:ELSE)?IF\b/i.test(html);
    // An add-on hides in PHP, where a backup can't show it. The words for the posting page may say so.
    const tells = forSome(`${str(row.bbcode_tag)} ${str(row.bbcode_helpline)}`);
    this.set(str(row.bbcode_tag), asks || tells ? "nothing" : worst(inside.map((token) => howShown(html, token))));
  }

  addXenforo(row) {
    if (row.active !== undefined && row.active !== null && num(row.active) === 0) return this.switchedOff(str(row.bb_code_id));
    const html = str(row.replace_html).replaceAll(/\{text\}/gi, TOKEN);
    // A code run by PHP can't be looked into.
    this.set(str(row.bb_code_id), str(row.bb_code_mode) === "callback" ? "nothing" : howShown(html, TOKEN));
  }

  addMybb(row) {
    const regex = str(row.regex);
    const name = PLAIN_MYCODE.exec(regex)?.[1];
    if (num(row.active) === 0) return name === undefined ? undefined : this.switchedOff(name);
    const shows = forSome(`${name ?? ""} ${str(row.title)} ${str(row.description)}`) ? "nothing" : mycodeShows(regex, str(row.replacement));
    if (name !== undefined) this.set(name, shows);
    else if (shows === "nothing") this.patterns.push(mycodePattern(regex, str(row.title)));
  }

  /** The text without what its patterns hide. */
  withoutPatterns(text) {
    const hidden = [];
    let out = text;
    for (const pattern of this.patterns) out = out.replace(pattern, (m) => { hidden.push(m); return ""; });
    return { text: out, hidden };
  }
}

/** phpBB's template questions, as a visitor's page answers them (s9e
 *  renderer.php): not signed in, not a bot. null: anything else. */
function visitorAnswer(test) {
  const words = decodeEntities(test).match(/\$\w+|not(?=\s*\()|and\b|or\b|[()]|[^\s()$]+/g) ?? [];
  let i = 0;
  const one = () => {
    const word = words[i++];
    if (word === "not") {
      const inner = one();
      return inner === null ? null : !inner;
    }
    if (word === "(") {
      const inner = any();
      return words[i++] === ")" ? inner : null;
    }
    return word === "$S_USER_LOGGED_IN" || word === "$S_IS_BOT" ? false : null;
  };
  const joined = (next, by, wins) => {
    const parts = [next()];
    while (words[i] === by) {
      i += 1;
      parts.push(next());
    }
    // One unknown part makes the whole answer unknown.
    return parts.includes(null) ? null : parts.includes(wins) ? wins : !wins;
  };
  const all = () => joined(one, "and", false);
  const any = () => joined(all, "or", true);
  const answer = words.length > MAX_TEST_WORDS ? null : any();
  return i === words.length ? answer : null;
}

const MAX_TEST_WORDS = 40;
const MAX_QUESTIONS = 50;
const INNER = "((?:(?!<xsl:(?:if|choose)\\b)[\\s\\S])*?)";
const XSL_QUESTION = new RegExp(`<xsl:if\\s+test="([^"]*)"\\s*>${INNER}</xsl:if>|<xsl:choose\\s*>${INNER}</xsl:choose>`);
const BRANCH = "((?:(?!<xsl:(?:when|otherwise)\\b)[\\s\\S])*?)";
const XSL_ANSWER = new RegExp(`<xsl:when\\s+test="([^"]*)"\\s*>${BRANCH}</xsl:when>|<xsl:otherwise\\s*>${BRANCH}</xsl:otherwise>`, "g");

/** The template with the questions we can answer worked out, inside first. */
function forVisitor(html) {
  let out = html;
  for (let n = 0; n < MAX_QUESTIONS; n += 1) {
    const m = XSL_QUESTION.exec(out);
    if (!m) return out;
    let shown = "";
    if (m[1] !== undefined) {
      const answer = visitorAnswer(m[1]);
      if (answer === null) return out;
      shown = answer ? m[2] ?? "" : "";
    } else {
      for (const branch of (m[3] ?? "").matchAll(XSL_ANSWER)) {
        const answer = branch[1] === undefined ? true : visitorAnswer(branch[1]);
        if (answer === null) return out;
        if (!answer) continue;
        shown = branch[2] ?? branch[3] ?? "";
        break;
      }
    }
    out = out.slice(0, m.index) + shown + out.slice(m.index + m[0].length);
  }
  return out;
}

/** Every [tag]...[/tag], shortest first; a scan, so a wall of open tags
 *  costs no more than its length. */
function cutBoxes(text, tag) {
  const open = `[${tag}]`;
  const close = `[/${tag}]`;
  const plain = asciiLower(text);
  const hidden = [];
  let out = "";
  let at = 0;
  for (;;) {
    const from = plain.indexOf(open, at);
    const end = from < 0 ? -1 : plain.indexOf(close, from + open.length);
    if (end < 0) return { text: out + text.slice(at), hidden };
    out += text.slice(at, from);
    at = end + close.length;
    hidden.push(text.slice(from, at));
  }
}

/** Lower case that never changes the length ("İ" would). */
const asciiLower = (s) => s.replace(/[A-Z]+/g, (m) => m.toLowerCase());

/** \[name(=...)\]...\[/name\] and nothing around it. */
const PLAIN_MYCODE = /^\\\[([A-Za-z0-9_-]+)(?:[=\s(\\](?:(?!\\?\]).)*)?\\?\](?:(?!\\\[).)*\\\[\\?\/\1\\?\]$/is;

/** What a visitor saw of the text this MyCode matched. Groups before the first "]"
 *  are options, not text. */
function mycodeShows(regex, replacement) {
  const parts = [...regex.matchAll(/\\.|\[(?:\\.|[^\]\\])*\]|\]|\((?!\?)|\(\?(?:P?<[A-Za-z]|')/gs)];
  const groups = parts.filter((m) => m[0].startsWith("("));
  const ends = parts.filter((m) => m[0] === "]" || m[0] === "\\]");
  // [note:text] has one "]" and no end tag: all of it is text.
  const optionsEnd = ends.length > 1 ? ends[0]?.index ?? -1 : -1;
  const shown = (n) => {
    const html = replacement.replace(/\$\{(\d{1,2})\}|[$\\](\d{1,2})/g, (_m, a, b) => {
      const ref = Number(a ?? b);
      return ref === n || ref === 0 ? TOKEN : "";
    });
    return howShown(html, TOKEN);
  };
  const inside = groups.map((m, i) => ({ n: i + 1, at: m.index })).filter((g) => g.at > optionsEnd);
  if (inside.length > 0) return worst(inside.map((g) => shown(g.n)));
  // Matches text up to an end tag without keeping it: only $0 shows it.
  return /\.[*+]/.test(regex) ? shown(0) : "text";
}

/** A repeat of something that itself repeats or has a choice: (a+)+, (a|b)*.
 *  It can take forever on the wrong text. */
const RUNAWAY = /\((?:\\.|[^()\\])*(?:[*+|]|\{\d+,)(?:\\.|[^()\\])*\)(?:[*+]|\{\d+,)/s;

function mycodePattern(regex, title) {
  // (.|\n)* is how people write "anything", and is fine written plainly.
  const plain = regex.replace(/\((\?:)?(?:\.\|(?:\\[rns]\|?)+|(?:\\[rns]\|)+\.)\)/g, (_m, bare) => (bare ? "[\\s\\S]" : "([\\s\\S])"));
  try {
    if (RUNAWAY.test(plain)) throw new Error("runaway");
    return new RegExp(plain, "gis");
  } catch {
    throw new Error(`This forum has a custom MyCode that hides text ("${title}") in a way we can't read, so its hidden text could come out. Nothing was imported.`);
  }
}

const FILE_TAGS = new Set(["ATTACH", "ATTACHMENT", "IMG", "UPL_IMAGE_PREVIEW", "UPL_IMAGE", "UPL_FILE"]);

export function noteFiles(el, files) {
  // A plain link to a file: only its address names it.
  if (el.tag === "URL") for (const name of [el.attrs.url, el.value]) if (name) files.add(name);
  if (FILE_TAGS.has(el.tag)) {
    const { filename, url, src, uuid } = el.attrs;
    // phpBB's [attachment=0] is a place in a list, not an id: its text or
    // file name says which one.
    for (const name of [filename, url, src, uuid, textOf(el.children).trim(), filename === undefined ? el.value : undefined]) {
      if (name !== undefined && name !== "") files.add(name);
    }
  }
  for (const child of el.children) if (typeof child !== "string") noteFiles(child, files);
}

const NONE = new Set();

/** The tree without the parts a visitor never saw. `cut`: codes this board
 *  keeps from visitors. */
export function withoutHidden(nodes, codes, cut = NONE) {
  const files = new Set();
  let count = 0;
  const walk = (list) => list.flatMap((node) => {
    if (typeof node === "string") return [node];
    if (!codes.hides(node.tag) && !cut.has(node.tag)) return [{ ...node, tag: codes.isSpoiler(node.tag) ? "SPOILER" : node.tag, children: walk(node.children) }];
    count += 1;
    noteFiles(node, files);
    return [];
  });
  return { tree: walk(nodes), count, files };
}
