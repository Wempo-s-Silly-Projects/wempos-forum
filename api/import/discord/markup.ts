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

// Discord message markup -> forum markup (public/js/markdown.js).
//
// The forum shares most of Discord's syntax (**bold**, *italic*, ~~strike~~,
// ||spoiler||, `code`, ``` fences, "# " headings 1-3, "- " lists, "> "
// quotes, [text](url)), so most text passes through. What changes:
//   __underline__      -> text (the forum has no underline)
//   _italic_           -> *italic* (the forum only knows "*")
//   "* item"           -> "- item"
//   -# subtext         -> plain line
//   >>> rest           -> "> " on every following line
//   <@id> / <@!id>     -> @forumname (from the name map, else the mention's
//                         Discord username squeezed to [A-Za-z0-9_])
//   <@&role>           -> @rolename (plain text)
//   <#channel>         -> #channel-name
//   <:name:id>         -> :name:
//   </cmd:id>          -> /cmd
//   <t:unix:style>     -> "2026-12-24 18:00 UTC" style text
//   <https://...>      -> the bare URL
//   a discord.com/channels/<this guild>/<c>/<m> link
//                      -> {{discord-msg:<m>|<the original link>}}
//
// The {{discord-msg:<id>|<url>}} token: the job runner (api/import/links.ts)
// replaces it with the address of the forum post imported from Discord
// message <id>, or, when that message didn't come, with the original link.
// Links to other servers are left untouched.
//
// Nothing inside inline code or code fences is changed, as on Discord.

export interface MarkupNames {
  guildId: string;
  /** Discord user id -> forum handle. */
  users: ReadonlyMap<string, string>;
  /** Fallback usernames from the message's own mentions[]. */
  mentionUsernames: ReadonlyMap<string, string>;
  roles: ReadonlyMap<string, string>;
  channels: ReadonlyMap<string, string>;
}

const MS_PER_SECOND = 1000;
const HANDLE_MAX = 32;

/** A Discord username squeezed to the forum's mention shape. */
export function forumHandle(name: string): string {
  const squeezed = name.replace(/[^A-Za-z0-9_]/g, '').slice(0, HANDLE_MAX);
  return squeezed === '' ? 'former_member' : squeezed;
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** <t:unix:style> -> readable UTC text. Bad numbers stay as typed. */
export function discordTimestampText(unix: string, style: string | undefined): string | null {
  const seconds = Number(unix);
  if (!Number.isFinite(seconds)) return null;
  const d = new Date(seconds * MS_PER_SECOND);
  if (Number.isNaN(d.getTime())) return null;
  const date = `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
  if (style === 'd' || style === 'D') return date;
  const time = `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
  if (style === 't' || style === 'T') return `${time} UTC`;
  return `${date} ${time} UTC`;
}

type Segment = { code: boolean; text: string };

/** Split into code (fences, inline) and plain text runs. */
export function splitCode(content: string): Segment[] {
  const out: Segment[] = [];
  const pattern = /```[\s\S]*?```|``[^`][\s\S]*?``|`[^`\n]+`/g;
  let last = 0;
  for (const m of content.matchAll(pattern)) {
    const at = m.index;
    if (at > last) out.push({ code: false, text: content.slice(last, at) });
    out.push({ code: true, text: m[0] });
    last = at + m[0].length;
  }
  if (last < content.length) out.push({ code: false, text: content.slice(last) });
  return out;
}

const MSG_LINK = /https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/channels\/(\d+)\/(\d+)\/(\d+)/g;

function convertTokens(text: string, names: MarkupNames): string {
  return text
    .replace(/<@!?(\d+)>/g, (_m, id: string) => `@${names.users.get(id) ?? forumHandle(names.mentionUsernames.get(id) ?? '')}`)
    .replace(/<@&(\d+)>/g, (_m, id: string) => `@${names.roles.get(id) ?? 'deleted-role'}`)
    .replace(/<#(\d+)>/g, (_m, id: string) => `#${names.channels.get(id) ?? 'deleted-channel'}`)
    .replace(/<a?:([A-Za-z0-9_~]+):\d+>/g, (_m, name: string) => `:${name}:`)
    .replace(/<\/([^:<>\n]+):\d+>/g, (_m, cmd: string) => `/${cmd}`)
    .replace(/<t:(-?\d+)(?::([tTdDfFR]))?>/g, (m, unix: string, style: string | undefined) => discordTimestampText(unix, style) ?? m)
    .replace(/<(https?:\/\/[^\s<>]+)>/g, (_m, url: string) => url)
    .replace(MSG_LINK, (m, guild: string, _c: string, msg: string) => (guild === names.guildId ? `{{discord-msg:${msg}|${m}}}` : m));
}

function convertInlineRun(text: string): string {
  return text
    // __underline__ -> text (not inside a ___triple___ run's stars).
    .replace(/__(?=\S)([^_\n]*?\S)__/g, '$1')
    // _italic_ at word edges -> *italic*; snake_case stays.
    .replace(/(^|[^A-Za-z0-9_\\])_(?=\S)([^_\n]*?\S)_(?![A-Za-z0-9_])/g, '$1*$2*');
}

/** Inline rewrites everywhere except inside bare URLs. */
function convertInline(text: string): string {
  const out: string[] = [];
  let last = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>()]+/g)) {
    out.push(convertInlineRun(text.slice(last, m.index)), m[0]);
    last = m.index + m[0].length;
  }
  out.push(convertInlineRun(text.slice(last)));
  return out.join('');
}

/** Line-level rewrites on a plain-text run. `quoteRest` carries a ">>>" on. */
function convertLines(text: string, state: { quoteRest: boolean }, startsLine: boolean): string {
  return text.split('\n').map((line, i) => {
    if (i === 0 && !startsLine) return line;
    let out = line;
    if (state.quoteRest) out = `> ${out}`;
    else if (/^>>> ?/.test(out)) {
      state.quoteRest = true;
      out = `> ${out.replace(/^>>> ?/, '')}`;
    }
    out = out
      .replace(/^(> )?-# +/, '$1')
      .replace(/^(> )?(\s*)\* (?=\S)/, '$1$2- ');
    return out;
  }).join('\n');
}

/** Convert one Discord message body to forum markup. */
export function convertMarkup(content: string, names: MarkupNames): string {
  const state = { quoteRest: false };
  let startsLine = true;
  return splitCode(content).map((seg) => {
    const wasStart = startsLine;
    startsLine = seg.text.endsWith('\n');
    if (seg.code) return seg.text;
    return convertLines(convertInline(convertTokens(seg.text, names)), state, wasStart);
  }).join('');
}
