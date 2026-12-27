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

// Discord's message markup -> the forum's (public/js/markdown.js). Most of it
// is the same, so most text stays as it is. What changes:
//   __underline__ -> text      _italic_ -> *italic*      "* item" -> "- item"
//   -# small print -> a plain line      >>> the rest -> "> " on every line
//   <@id> -> @name      <@&role> -> @role      <#channel> -> #channel
//   <:name:id> -> :name:      </command:id> -> /command
//   <t:unix:style> -> "2026-12-24 18:00 UTC"      <https://...> -> the address
//   a link to a message in this server -> {{discord-msg:<id>|<the link>}},
//   which links.js turns into the post it became
// Code stays exactly as typed.

const HANDLE_MAX = 32;
const CODE = /```[\s\S]*?```|``[^`][\s\S]*?``|`[^`\n]+`/g;
const ADDRESS = /https?:\/\/[^\s<>()]+/g;
const MESSAGE_LINK = /https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/channels\/(\d+)\/(\d+)\/(\d+)/g;

/** A Discord name in the shape a mention here can have. */
export const forumHandle = (name) => name.replace(/[^A-Za-z0-9_]/g, "").slice(0, HANDLE_MAX) || "former_member";

/** <t:unix:style> as text in UTC, or null when it isn't a real time. */
export function timeText(unix, style = "f") {
  const date = new Date(Number(unix) * 1000);
  if (Number.isNaN(date.getTime())) return null;
  const pad = (number) => String(number).padStart(2, "0");
  const day = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
  const time = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())} UTC`;
  if ("dD".includes(style)) return day;
  return "tT".includes(style) ? time : `${day} ${time}`;
}

/** Cuts `text` at every match: `inside` changes the matches, `outside` the rest. */
function around(text, pattern, outside, inside = (match) => match) {
  const out = [];
  let from = 0;
  for (const match of text.matchAll(pattern)) {
    if (match.index > from) out.push(outside(text.slice(from, match.index)));
    out.push(inside(match[0]));
    from = match.index + match[0].length;
  }
  if (from < text.length) out.push(outside(text.slice(from)));
  return out.join("");
}

const tokens = (text, { guildId, users, mentioned, roles, channels }) => text
  .replace(/<@!?(\d+)>/g, (_, id) => `@${users.get(id) ?? forumHandle(mentioned.get(id) ?? "")}`)
  .replace(/<@&(\d+)>/g, (_, id) => `@${roles[id] ?? "deleted-role"}`)
  .replace(/<#(\d+)>/g, (_, id) => `#${channels[id] ?? "deleted-channel"}`)
  .replace(/<a?:([A-Za-z0-9_~]+):\d+>/g, (_, name) => `:${name}:`)
  .replace(/<\/([^:<>\n]+):\d+>/g, (_, command) => `/${command}`)
  .replace(/<t:(-?\d+)(?::([tTdDfFR]))?>/g, (whole, unix, style) => timeText(unix, style) ?? whole)
  .replace(/<(https?:\/\/[^\s<>]+)>/g, (_, address) => address)
  .replace(MESSAGE_LINK, (link, guild, _channel, message) => (guild === guildId ? `{{discord-msg:${message}|${link}}}` : link));

const emphasis = (text) => text
  .replace(/__(?=\S)([^_\n]*?\S)__/g, "$1")
  // At the edges of a word only: snake_case stays.
  .replace(/(^|[^A-Za-z0-9_\\])_(?=\S)([^_\n]*?\S)_(?![A-Za-z0-9_])/g, "$1*$2*");

/** One message's text as forum markup. */
export function convertMarkup(content, names) {
  let quoting = false; // after ">>>", to the end of the message
  let atLineStart = true;
  const lines = (text) => text.split("\n").map((line, index) => {
    if (index === 0 && !atLineStart) return line;
    const opensQuote = !quoting && line.startsWith(">>>");
    quoting ||= opensQuote;
    const words = opensQuote ? line.replace(/^>>> ?/, "") : line;
    return (quoting ? `> ${words}` : words).replace(/^(> )?-# +/, "$1").replace(/^(> )?(\s*)\* (?=\S)/, "$1$2- ");
  }).join("\n");
  const outside = (text) => {
    const converted = lines(around(tokens(text, names), ADDRESS, emphasis));
    atLineStart = text.endsWith("\n");
    return converted;
  };
  return around(content, CODE, outside, (code) => {
    atLineStart = code.endsWith("\n");
    return code;
  });
}
