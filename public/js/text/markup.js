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

// The extra markup an owner can switch on (docs/markup.md): [details],
// footnotes, dates in the reader's own time, checklists, and nicer quotes and
// dashes. The parts here only read text; inline.js and index.js draw them.
import { moduleOptedIn, setting } from "../core/site.js";

const MAX_DEPTH = 4;
const MAX_SUMMARY = 200;

export const markupOn = () => ({
  details: moduleOptedIn("discourse-details"),
  footnotes: moduleOptedIn("footnote"),
  dates: moduleOptedIn("discourse-local-dates"),
  checklist: moduleOptedIn("checklist"),
  typographer: setting("enable_markdown_typographer"),
});

const DETAILS = /^\s*\[details(?:=(?:"([^"\n]{0,200})"|([^\]"\s][^\]\n]{0,199}?)))?(\s+open)?\]\s*$/i;
const DETAILS_END = /^\s*\[\/details\]\s*$/i;
const FOOTNOTE = /^\[\^([A-Za-z0-9_-]{1,32})\]:[ \t]+(\S.{0,499})$/;

/** Every line, where it starts, and whether it belongs to a ``` block. */
function readLines(body) {
  let at = 0;
  let inCode = false;
  return body.split("\n").map((line) => {
    const start = at;
    at += line.length + 1;
    const fence = line.trim().startsWith("```");
    if (fence) inCode = !inCode;
    return { line, start, code: fence || inCode };
  });
}

/**
 * A text and its [details] boxes: ["before", { summary, open, parts: [...] }, "after"].
 * A tag without its other half, or in a box four boxes deep, stays text.
 */
export function splitDetails(body) {
  const lines = readLines(body);
  const ends = new Map();
  const waiting = [];
  lines.forEach(({ line, code }, index) => {
    if (code) return;
    if (DETAILS.test(line)) waiting.push(index);
    else if (DETAILS_END.test(line) && waiting.length) ends.set(waiting.pop(), index);
  });
  const read = (from, to, depth) => {
    const parts = [];
    let text = [];
    const flush = () => {
      if (text.length) parts.push(text.join("\n"));
      text = [];
    };
    for (let index = from; index < to; index += 1) {
      const { line } = lines[index];
      const end = depth < MAX_DEPTH ? ends.get(index) : undefined;
      if (end === undefined) {
        text.push(line);
        continue;
      }
      flush();
      const [, quoted, bare, open] = DETAILS.exec(line);
      parts.push({ summary: (quoted ?? bare ?? "").trim().slice(0, MAX_SUMMARY), open: Boolean(open), parts: read(index + 1, end, depth + 1) });
      index = end;
    }
    flush();
    return parts;
  };
  return read(0, lines.length, 0);
}

/** Takes the "[^id]: text" lines out. The first one with an id counts; another one stays text. */
export function takeFootnotes(body) {
  const footnotes = new Map();
  const kept = readLines(body).filter(({ line, code }) => {
    const [, id, text] = (!code && FOOTNOTE.exec(line.trim())) || [];
    if (id === undefined || footnotes.has(id)) return true;
    footnotes.set(id, text.trim());
    return false;
  });
  return { body: kept.map(({ line }) => line).join("\n"), footnotes };
}

const TOKENS = Object.freeze({
  footnotes: String.raw`\^\[(?<note>[^\]\n]{1,500})\]|\[\^(?<ref>[A-Za-z0-9_-]{1,32})\]`,
  dates: String.raw`\[date=(?<date>\d{4}-\d{2}-\d{2})(?<attributes>(?:\s+[a-z]+=(?:"[^"\n]{0,80}"|[^\s"\]]{1,80}))*)\]`,
  checklist: String.raw`\[(?<check>[ xX]?)\](?!\()`,
});

/** What to look for between ordinary words, or null when it's all off. */
export function tokenPattern(on) {
  const wanted = Object.entries(TOKENS).filter(([name]) => on[name]).map(([, pattern]) => pattern);
  return wanted.length ? new RegExp(wanted.join("|"), "g") : null;
}

// --- dates

export function isTimeZone(name) {
  if (!/^[A-Za-z0-9_+\-/]{1,64}$/.test(name)) return false;
  try {
    return Boolean(new Intl.DateTimeFormat("en-US", { timeZone: name }));
  } catch {
    return false;
  }
}

// How far a zone's clocks are ahead at a moment.
function zoneOffset(at, timeZone) {
  const clock = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", numberingSystem: "latn",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(at);
  const read = (type) => Number(clock.find((part) => part.type === type).value);
  return Date.UTC(read("year"), read("month") - 1, read("day"), read("hour") % 24, read("minute"), read("second")) - at;
}

/** [date=2026-12-24 time=18:00 timezone="Europe/Paris"] -> { at, hasTime, timeZone, raw }, or null when it isn't a real one. */
export function readDate(date, attributes = "") {
  const named = new Map(Array.from(attributes.matchAll(/([a-z]+)=(?:"([^"\n]{0,80})"|([^\s"\]]{1,80}))/g), ([, name, quoted, bare]) => [name, quoted ?? bare]));
  const time = named.get("time") || "";
  const [, hour = "00", minute = "00", second = "00"] = /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(time) ?? [];
  const stamp = `${date}T${hour}:${minute}:${second}`;
  const typed = Date.parse(`${stamp}Z`);
  // February 30 and 25 o'clock aren't there; the reader sees what was typed.
  if (Number.isNaN(typed) || !new Date(typed).toISOString().startsWith(stamp)) return null;
  if (time && !/^\d{2}:\d{2}(?::\d{2})?$/.test(time)) return null;
  const timeZone = named.get("timezone") || "UTC";
  if (!isTimeZone(timeZone)) return null;
  // Twice, for the hours around a clock change.
  const nearly = time ? typed - zoneOffset(typed, timeZone) : typed;
  return { at: time ? typed - zoneOffset(nearly, timeZone) : typed, hasTime: time !== "", timeZone, raw: time ? `${date} ${time}` : date };
}

// --- checklists

/**
 * Where the boxes stand in the text, in reading order. It skips what never
 * becomes a box: code, links, [details] lines and footnotes. When it doesn't
 * count as many as were drawn, nobody can tick (checklist.js).
 */
export const checklistMarks = (body) => readLines(body).flatMap(({ line, start, code }) => {
  if (code || DETAILS.test(line) || DETAILS_END.test(line) || FOOTNOTE.test(line.trim())) return [];
  const text = line.replace(/`[^`]*`/g, (inline) => " ".repeat(inline.length));
  return Array.from(text.matchAll(/(?<!\^)\[([ xX]?)\](?!\()/g), (match) => ({ at: start + match.index, length: match[0].length, mark: match[1].trim() }));
});

/** The text with box number `index` ticked or not, or null when that box isn't what the reader saw. [X] stays. */
export function tick(body, index, done) {
  const box = checklistMarks(body)[index];
  if (!box || box.mark === "X" || (box.mark === "x") === done) return null;
  return body.slice(0, box.at) + (done ? "[x]" : "[ ]") + body.slice(box.at + box.length);
}

// --- quotes and dashes

const NICER = Object.freeze([
  [/---/g, "\u2014"], [/--/g, "\u2013"], [/\.\.\./g, "\u2026"],
  [/\(c\)/gi, "\u00a9"], [/\(r\)/gi, "\u00ae"], [/\(tm\)/gi, "\u2122"],
  [/(^|[\s([{\u2013\u2014])"/g, "$1\u201c"], [/"/g, "\u201d"],
  [/(^|[\s([{\u2013\u2014])'/g, "$1\u2018"], [/'/g, "\u2019"],
]);
export const nicer = (text) => NICER.reduce((so, [typed, better]) => so.replace(typed, better), text);
