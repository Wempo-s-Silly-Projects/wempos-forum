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
import { showsToken } from './html-text.js';
import {                            textOf } from './markup.js';
import { num,           str } from './common.js';

/** Hide/log-in add-ons for phpBB, XenForo, MyBB and Flarum. */
const HIDING_NAME = /^(?:hide|hidden|showto|login|loggedin|membersonly|registeredonly)|2see$|hide$/;
const HIDING = new Set(['REPLY', 'REPLYTHANKS', 'LIKE', 'LIKES', 'THANKS', 'POSTS', 'DAYS', 'CLUB', 'USERS', 'USERIDS', 'USERGROUP', 'USERGROUPS', 'GUEST', 'GUESTS', 'REG', 'REGISTERED', 'MEMBER', 'MEMBERS']);
const TOKEN = '\u0002';

                              
                
                                       
                
                                                                     
                     
 

/** Upper-case names are how the parsers store tags. */
const tagName = (name        )         => name.replace(/=.*$/s, '').trim().toUpperCase();

/** A box you click open is a spoiler: a visitor could read it. */
                                            
const RANK                        = { text: 0, spoiler: 1, nothing: 2 };
const CLICKABLE = /\son(?:click|toggle|focus|mouse\w+)\s*=|<(?:button|label)\b/i;
const HIDERS = /\s(?:style|class|hidden)(?:\s*=\s*(?:"[^"]*"|'[^']*'))?(?=[\s/>])/gi;

function howShown(html        , token        )        {
  if (showsToken(html, token)) return 'text';
  return CLICKABLE.test(html) && showsToken(html.replace(HIDERS, ''), token) ? 'spoiler' : 'nothing';
}

const worst = (all                  )        => all.reduce       ((a, b) => (RANK[b] > RANK[a] ? b : a), 'text');

export class CustomCodes {
  /** Code -> what a visitor saw of its text. */
                   codes = new Map               ();
  /** Hiding MyBB codes that aren't a plain [tag]text[/tag]. */
           patterns           = [];

          set(name        , shows       )       {
    const tag = tagName(name);
    // [note] and [note=x] are two rows: one that hides is enough.
    if (tag !== '') this.codes.set(tag, worst([shows, this.codes.get(tag) ?? 'text']));
  }

  isKnown(tag        )          {
    return this.codes.has(tag) || this.hides(tag);
  }

  hides(tag        )          {
    const own = this.codes.get(tag);
    if (own === 'nothing') return true;
    const plain = tag.replace(/[^A-Z0-9]/g, '').toLowerCase();
    if (HIDING_NAME.test(plain)) return true;
    // The forum's own [club] box, defined to show its text, is no add-on.
    return own === undefined && HIDING.has(tag);
  }

  isSpoiler(tag        )          {
    return this.codes.get(tag) === 'spoiler';
  }

  addPhpbb(row     )       {
    const html = str(row.bbcode_tpl);
    const match = str(row.bbcode_match);
    const inside = match.slice(match.indexOf(']') + 1).match(/\{[A-Z_]+\d*\}/g) ?? [];
    // A template that asks who is looking may show a visitor less.
    const asks = /<xsl:(?:if|when)\b[^<>]*\$|<!--\s*(?:ELSE)?IF\b/i.test(html);
    this.set(str(row.bbcode_tag), asks ? 'nothing' : worst(inside.map((token) => howShown(html, token))));
  }

  addXenforo(row     )       {
    if (row.active !== undefined && row.active !== null && num(row.active) === 0) return;
    const html = str(row.replace_html).replaceAll(/\{text\}/gi, TOKEN);
    // A code run by PHP can't be looked into.
    this.set(str(row.bb_code_id), str(row.bb_code_mode) === 'callback' ? 'nothing' : howShown(html, TOKEN));
  }

  addMybb(row     )       {
    if (num(row.active) === 0) return;
    const regex = str(row.regex);
    const name = PLAIN_MYCODE.exec(regex)?.[1];
    const shows = mycodeShows(regex, str(row.replacement));
    if (name !== undefined) this.set(name, shows);
    else if (shows === 'nothing') this.patterns.push(mycodePattern(regex, str(row.title)));
  }

  /** The text without what its patterns hide. */
  withoutPatterns(text        )                                     {
    const hidden           = [];
    let out = text;
    for (const pattern of this.patterns) out = out.replace(pattern, (m) => { hidden.push(m); return ''; });
    return { text: out, hidden };
  }
}

/** \[name(=...)\]...\[/name\] and nothing around it. */
const PLAIN_MYCODE = /^\\\[([A-Za-z0-9_-]+)(?:[=\s(\\](?:(?!\\?\]).)*)?\\?\](?:(?!\\\[).)*\\\[\\?\/\1\\?\]$/is;

/** What a visitor saw of the text this MyCode matched. Groups before the first "]"
 *  are options, not text. */
function mycodeShows(regex        , replacement        )        {
  const parts = [...regex.matchAll(/\\.|\[(?:\\.|[^\]\\])*\]|\]|\((?!\?)|\(\?(?:P?<[A-Za-z]|')/gs)];
  const groups = parts.filter((m) => m[0].startsWith('('));
  const ends = parts.filter((m) => m[0] === ']' || m[0] === '\\]');
  // [note:text] has one "]" and no end tag: all of it is text.
  const optionsEnd = ends.length > 1 ? ends[0]?.index ?? -1 : -1;
  const shown = (n        )        => {
    const html = replacement.replace(/\$\{(\d{1,2})\}|[$\\](\d{1,2})/g, (_m, a                    , b                    ) => {
      const ref = Number(a ?? b);
      return ref === n || ref === 0 ? TOKEN : '';
    });
    return howShown(html, TOKEN);
  };
  const inside = groups.map((m, i) => ({ n: i + 1, at: m.index })).filter((g) => g.at > optionsEnd);
  if (inside.length > 0) return worst(inside.map((g) => shown(g.n)));
  // Matches text up to an end tag without keeping it: only $0 shows it.
  return /\.[*+]/.test(regex) ? shown(0) : 'text';
}

/** A repeat of something that itself repeats or has a choice: (a+)+, (a|b)*.
 *  It can take forever on the wrong text. */
const RUNAWAY = /\((?:\\.|[^()\\])*(?:[*+|]|\{\d+,)(?:\\.|[^()\\])*\)(?:[*+]|\{\d+,)/s;

function mycodePattern(regex        , title        )         {
  // (.|\n)* is how people write "anything", and is fine written plainly.
  const plain = regex.replace(/\((\?:)?(?:\.\|(?:\\[rns]\|?)+|(?:\\[rns]\|)+\.)\)/g, (_m, bare                    ) => (bare ? '[\\s\\S]' : '([\\s\\S])'));
  try {
    if (RUNAWAY.test(plain)) throw new Error('runaway');
    return new RegExp(plain, 'gis');
  } catch {
    throw new Error(`This forum has a custom MyCode that hides text ("${title}") in a way we can't read, so its hidden text could come out. Nothing was imported.`);
  }
}

const FILE_TAGS = new Set(['ATTACH', 'ATTACHMENT', 'IMG', 'UPL_IMAGE_PREVIEW', 'UPL_IMAGE', 'UPL_FILE']);

function noteFiles(el          , files             )       {
  // A plain link to a file: only its address names it.
  if (el.tag === 'URL') for (const name of [el.attrs.url, el.value]) if (name) files.add(name);
  if (FILE_TAGS.has(el.tag)) {
    const { filename, url, src, uuid } = el.attrs;
    // phpBB's [attachment=0] is a place in a list, not an id: its text or
    // file name says which one.
    for (const name of [filename, url, src, uuid, textOf(el.children).trim(), filename === undefined ? el.value : undefined]) {
      if (name !== undefined && name !== '') files.add(name);
    }
  }
  for (const child of el.children) if (typeof child !== 'string') noteFiles(child, files);
}

/** The tree without the parts a visitor never saw. */
export function withoutHidden(nodes                  , codes             )              {
  const files = new Set        ();
  let count = 0;
  const walk = (list                  )          => list.flatMap((node)          => {
    if (typeof node === 'string') return [node];
    if (!codes.hides(node.tag)) return [{ ...node, tag: codes.isSpoiler(node.tag) ? 'SPOILER' : node.tag, children: walk(node.children) }];
    count += 1;
    noteFiles(node, files);
    return [];
  });
  return { tree: walk(nodes), count, files };
}
