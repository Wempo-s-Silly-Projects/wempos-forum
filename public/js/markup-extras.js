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

// Discourse-parity markup (docs/markup.md). Each piece is a default-off
// module named after its Discourse plugin, plus Discourse's
// enable_markdown_typographer setting. Ideas follow Discourse
// (GPL-2.0-or-later); no Discourse code is copied. Everything is built with
// createElement + textContent, and any failure leaves the text as typed
// (Discourse advisory CVE-2021-43827: bad footnote markup broke the page).
//
//   discourse-details      [details="summary"] ... [/details] (also: open)
//   footnote               ^[inline note], [^id] with a "[^id]: text" line
//   discourse-local-dates  [date=2026-12-24 time=18:00 timezone="Europe/Paris"]
//   checklist              [ ] / [x] / [X] as checkboxes; the author can tick
//                          [ ] and [x] (saved as a normal edit), [X] is final
import { siteModuleOptedIn } from "./site-modules.js";
import { siteSetting } from "./site-settings.js";
import { parseInline } from "./markdown.js";
import { t } from "./i18n.js";
import { api } from "./api.js";
                                           

export const MARKUP_MODULE_IDS = Object.freeze({
  details: "discourse-details", footnote: "footnote", localDates: "discourse-local-dates", checklist: "checklist",
});
export const TYPOGRAPHER_SETTING = "enable_markdown_typographer";
export const MAX_DETAILS_DEPTH = 4;
const MAX_SUMMARY = 200;
const MAX_FOOTNOTES = 50;

                           
                   
                    
                      
                     
                       
  
                           
                                  
                                                                                   
                            
             
                   
                   
              
 
                                
             
                 
               
 
                                                                              
                                   
                   
               
                          
 
                                            
                                                   
 
                      
                                    
                  
                               
                          
 
                                                                                                              

// What is switched on for this page (read once per body).
export function markupFlags(doc                       = globalThis.document)              {
  const opted = (id        )          => safely(() => siteModuleOptedIn(id, doc), false);
  return {
    details: opted(MARKUP_MODULE_IDS.details),
    footnote: opted(MARKUP_MODULE_IDS.footnote),
    localDates: opted(MARKUP_MODULE_IDS.localDates),
    checklist: opted(MARKUP_MODULE_IDS.checklist),
    typographer: safely(() => siteSetting(TYPOGRAPHER_SETTING, doc) === true, false),
  };
}

export const anyMarkup = (flags                                )          => Object.values(flags).some(Boolean);

function safely   (step         , fallback   )    {
  try {
    return step();
  } catch {
    return fallback;
  }
}

// ---------------------------------------------------------------- details

const DETAILS_OPEN = /^\s*\[details(?:=(?:"([^"\n]{0,200})"|([^\]"\s][^\]\n]{0,199}?)))?(\s+open)?\]\s*$/i;
const DETAILS_CLOSE = /^\s*\[\/details\]\s*$/i;
const isFence = (line        )          => line.trim().startsWith("```");

// Body -> [{kind:"text", body}, {kind:"details", summary, open, children}].
// Only matched pairs outside code fences count; an unmatched tag, or one
// nested deeper than MAX_DETAILS_DEPTH, stays text.
export function splitDetails(body         )                  {
  const lines = String(body ?? "").split("\n");
  const closer = new Map                ();
  const stack           = [];
  let fenced = false;
  lines.forEach((line, index) => {
    if (isFence(line)) fenced = !fenced;
    if (fenced) return;
    if (DETAILS_OPEN.test(line)) stack.push(index);
    else if (DETAILS_CLOSE.test(line) && stack.length) closer.set(stack.pop() ?? 0, index);
  });
  return segmentsOf(lines, 0, lines.length, 0, closer);
}

function segmentsOf(lines                   , from        , to        , depth        , closer                             )                  {
  const segments                  = [];
  let text           = [];
  const flush = () => {
    if (text.length) segments.push({ kind: "text", body: text.join("\n") });
    text = [];
  };
  for (let index = from; index < to; index += 1) {
    const end = closer.get(index);
    if (end === undefined || end >= to || depth >= MAX_DETAILS_DEPTH) {
      text.push(lines[index] ?? "");
      continue;
    }
    flush();
    const match = DETAILS_OPEN.exec(lines[index] ?? "");
    const summary = String(match?.[1] ?? match?.[2] ?? "").trim().slice(0, MAX_SUMMARY);
    segments.push({
      kind: "details", summary, open: Boolean(match?.[3]),
      children: segmentsOf(lines, index + 1, end, depth + 1, closer),
    });
    index = end;
  }
  flush();
  return segments;
}

export function createDetails(document          , segment                                      )                     {
  const details = document.createElement("details");
  details.className = "md-details";
  if (segment.open) details.open = true;
  const summary = document.createElement("summary");
  summary.className = "md-details-summary";
  summary.textContent = segment.summary || t("markup.detailsSummary");
  details.append(summary);
  return details;
}

// -------------------------------------------------------------- footnotes

const FOOTNOTE_DEF = /^\[\^([A-Za-z0-9_-]{1,32})\]:[ \t]+(\S.{0,499})$/;

// Pull "[^id]: text" lines (outside fences) out of the body.
export function extractFootnoteDefs(body         )                                              {
  const defs = new Map                ();
  let fenced = false;
  const kept           = [];
  for (const line of String(body ?? "").split("\n")) {
    if (isFence(line)) fenced = !fenced;
    const match = fenced ? null : FOOTNOTE_DEF.exec(line.trim());
    const id = match?.[1];
    if (id !== undefined && !defs.has(id)) {
      defs.set(id, (match?.[2] ?? "").trim());
      continue;
    }
    kept.push(line);
  }
  return { body: kept.join("\n"), defs };
}

// ------------------------------------------------------------ local dates

const DATE_ATTR = /([a-z]+)=(?:"([^"\n]{0,80})"|([^\s"\]]{1,80}))/g;

export function parseLocalDate(date        , attrText          = "")                   {
  const fields = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!fields) return null;
  const attrs                         = {};
  for (const match of String(attrText).matchAll(DATE_ATTR)) attrs[match[1] ?? ""] = match[2] ?? match[3] ?? "";
  const [year = 0, month = 0, day = 0] = fields.slice(1).map(Number);
  const time = attrs.time ? /^(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(attrs.time) : null;
  if (attrs.time && !time) return null;
  const [hour = 0, minute = 0, second = 0] = time ? time.slice(1).map((part) => Number(part ?? 0)) : [0, 0, 0];
  const probe = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day
    || probe.getUTCHours() !== hour || probe.getUTCMinutes() !== minute) return null;
  const timeZone = attrs.timezone || "UTC";
  if (!validTimeZone(timeZone)) return null;
  const at = time ? zonedToUtc([year, month, day, hour, minute, second], timeZone) : probe.getTime();
  return { at, hasTime: Boolean(time), timeZone, raw: `${date}${time ? " " + attrs.time : ""}` };
}

export function validTimeZone(timeZone        )          {
  if (!/^[A-Za-z0-9_+\-/]{1,64}$/.test(timeZone)) return false;
  return safely(() => Boolean(new Intl.DateTimeFormat("en-US", { timeZone })), false);
}

function zoneOffset(utcMs        , timeZone        )         {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", numberingSystem: "latn",
    year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(utcMs));
  const get = (type        )         => Number(parts.find((part) => part.type === type)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second")) - utcMs;
}

// A wall-clock time in timeZone -> epoch ms (two passes settle DST edges).
export function zonedToUtc([year, month, day, hour, minute, second]      , timeZone        )         {
  const guess = Date.UTC(year, month - 1, day, hour, minute, second);
  const first = guess - zoneOffset(guess, timeZone);
  return guess - zoneOffset(first, timeZone);
}

function readerLocale(document          )                     {
  return safely(() => document.documentElement?.lang || undefined, undefined);
}

function createLocalDate(document          , parsed           )                  {
  const node = document.createElement("time");
  node.className = "local-date";
  node.setAttribute("datetime", new Date(parsed.at).toISOString());
  const options                             = parsed.hasTime ? { dateStyle: "medium", timeStyle: "short" } : { dateStyle: "medium", timeZone: "UTC" };
  node.textContent = safely(() => new Intl.DateTimeFormat(readerLocale(document), options).format(new Date(parsed.at)),
    parsed.raw);
  node.title = t("markup.localDateTitle", { when: parsed.raw, zone: parsed.timeZone });
  return node;
}

// -------------------------------------------------------------- checklist

function createCheckbox(document          , mark        , ticking                 = null)                   {
  const box = document.createElement("input");
  box.type = "checkbox";
  box.className = mark === "X" ? "md-checkbox is-permanent" : "md-checkbox";
  box.checked = mark === "x" || mark === "X";
  box.disabled = true;
  box.setAttribute("aria-label", t(box.checked ? "markup.checkDone" : "markup.checkTodo"));
  if (ticking) ticking.boxes.push({ box, mark });
  return box;
}

// Where the checklist marks sit in the raw body, in reading order. Skips what
// the renderer never turns into a box: fences, inline code, links, [details]
// lines and footnote definition lines. The caller only allows ticking when
// this count equals the boxes actually rendered, so a mismatch (spoilers,
// unusual markup) leaves the list read-only instead of flipping the wrong box.
const CHECK_MARK = /\[([ xX]?)\](?!\()/g;

export function checklistMarks(body         )                  {
  const marks                  = [];
  let offset = 0;
  let fenced = false;
  for (const line of String(body ?? "").split("\n")) {
    const start = offset;
    offset += line.length + 1;
    if (isFence(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced || DETAILS_OPEN.test(line) || DETAILS_CLOSE.test(line) || FOOTNOTE_DEF.test(line.trim())) continue;
    const blanked = line.replace(/`[^`]*`/g, (code) => " ".repeat(code.length));
    for (const match of blanked.matchAll(CHECK_MARK)) {
      if (match.index > 0 && blanked[match.index - 1] === "^") continue;
      marks.push({ at: start + match.index, length: match[0].length, mark: (match[1] ?? "").trim() });
    }
  }
  return marks;
}

// Flip mark `index` (must still read `expected`) to done/open; null when the
// body no longer matches what was rendered.
export function toggleChecklistMark(body        , index        , expected        , done         )                {
  const mark = checklistMarks(body)[index];
  if (!mark || mark.mark === "X" || (mark.mark === "x") !== (expected === "x")) return null;
  return body.slice(0, mark.at) + (done ? "[x]" : "[ ]") + body.slice(mark.at + mark.length);
}

// Author-only ticking: each change saves the whole body through the normal
// edit route (PATCH /api/posts/:id), so the server's own author check, CSRF,
// word filter and edit history all apply. No new write path.
function enableTicking(ticking         )       {
  const marks = checklistMarks(ticking.body);
  if (marks.length !== ticking.boxes.length) return;
  const request                = ticking.request ?? api;
  ticking.boxes.forEach((entry, index) => {
    const { box, mark } = entry;
    if (mark === "X") return;
    box.disabled = false;
    box.addEventListener("change", async () => {
      const expected = box.checked ? "" : "x";
      const next = toggleChecklistMark(ticking.body, index, expected, box.checked);
      if (next === null) {
        box.checked = !box.checked;
        return;
      }
      for (const entry of ticking.boxes) entry.box.disabled = true;
      try {
        await request("/api/posts/" + Number(ticking.postId), { method: "PATCH", body: { body: next } });
        ticking.body = next;
        entry.mark = box.checked ? "x" : "";
        box.setAttribute("aria-label", t(box.checked ? "markup.checkDone" : "markup.checkTodo"));
      } catch {
        box.checked = !box.checked;
      } finally {
        for (const entry of ticking.boxes) entry.box.disabled = entry.mark === "X";
      }
    });
  });
}

// ------------------------------------------------------------ typographer

export function typographer(text         )         {
  return String(text)
    .replace(/---/g, "\u2014").replace(/--/g, "\u2013").replace(/\.\.\./g, "\u2026")
    .replace(/\(c\)/gi, "\u00a9").replace(/\(r\)/gi, "\u00ae").replace(/\(tm\)/gi, "\u2122")
    .replace(/(^|[\s([{\u2013\u2014])"/g, "$1\u201c").replace(/"/g, "\u201d")
    .replace(/(^|[\s([{\u2013\u2014])'/g, "$1\u2018").replace(/'/g, "\u2019");
}

// -------------------------------------------------------- text-node pass

const SKIP_TAGS = new Set(["CODE", "PRE", "A", "BUTTON", "KBD", "SAMP", "SCRIPT", "STYLE", "TEXTAREA", "TIME", "SUMMARY"]);
const SKIP_CLASS = /(^|\s)(spoiler|math|katex|footnote-inline|md-footnotes)/;
const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

function textNodesOf(root      , out         = [])         {
  for (const node of Array.from(root.childNodes ?? [])) {
    if (node.nodeType === TEXT_NODE) out.push(node);
    else if (node.nodeType === ELEMENT_NODE && !SKIP_TAGS.has(String(Reflect.get(node, "tagName")).toUpperCase())
      && !SKIP_CLASS.test(String(Reflect.get(node, "className") ?? ""))) textNodesOf(node, out);
  }
  return out;
}

function tokenPattern(flags                                )                {
  const parts           = [];
  if (flags.footnote) parts.push(String.raw`\^\[(?<inline>[^\]\n]{1,500})\]`, String.raw`\[\^(?<ref>[A-Za-z0-9_-]{1,32})\]`);
  if (flags.localDates) parts.push(String.raw`\[date=(?<date>\d{4}-\d{2}-\d{2})(?<attrs>(?:\s+[a-z]+=(?:"[^"\n]{0,80}"|[^\s"\]]{1,80}))*)\]`);
  if (flags.checklist) parts.push(String.raw`\[(?<check>[ xX]?)\](?!\()`);
  return parts.length ? new RegExp(parts.join("|"), "g") : null;
}

// Transform the rendered body in place. `notes` collects footnotes.
// `checklist` ({ postId, body, request? }) is passed only for the post's author.
export function applyInlineMarkup(
  document          ,
  root         ,
  flags                                ,
  defs                              = new Map(),
  checklist                          = null,
)       {
  const pattern = tokenPattern(flags);
  if (!pattern && !flags.typographer) return;
  const notes           = [];
  const numbers = new Map                ();
  const ticking                 = flags.checklist && checklist?.postId ? { ...checklist, boxes: [] } : null;
  const plain = (text        )       => document.createTextNode(flags.typographer ? typographer(text) : text);
  for (const node of textNodesOf(root)) {
    const text = node.textContent ?? "";
    const out         = [];
    let last = 0;
    for (const match of pattern ? text.matchAll(pattern) : []) {
      const built = buildToken(document, match.groups ?? {}, { defs, notes, numbers, ticking });
      if (!built) continue;
      if (match.index > last) out.push(plain(text.slice(last, match.index)));
      out.push(built);
      last = match.index + match[0].length;
    }
    if (!out.length && !flags.typographer) continue;
    if (last < text.length) out.push(plain(text.slice(last)));
    swapText(node, out);
  }
  if (notes.length) root.append(createFootnoteList(document, notes));
  if (ticking?.boxes.length) enableTicking(ticking);
}

// Text.replaceWith works too, but parent-based calls are the widest DOM.
function swapText(node      , nodes                 )       {
  const parent = node.parentNode;
  if (!parent) return;
  for (const next of nodes) parent.insertBefore(next, node);
  parent.removeChild(node);
}

function buildToken(document          , groups                                 , state            )                     {
  if (groups.inline !== undefined) return footnoteRef(document, state, null, groups.inline);
  if (groups.ref !== undefined) {
    if (!state.defs.has(groups.ref)) return null;
    return footnoteRef(document, state, groups.ref, state.defs.get(groups.ref) ?? "");
  }
  if (groups.date !== undefined) {
    const parsed = parseLocalDate(groups.date, groups.attrs);
    return parsed ? createLocalDate(document, parsed) : null;
  }
  if (groups.check !== undefined) return createCheckbox(document, groups.check.trim(), state.ticking);
  return null;
}

function footnoteRef(document          , state            , id               , text        )                     {
  let number = id === null ? undefined : state.numbers.get(id);
  if (number === undefined) {
    if (state.notes.length >= MAX_FOOTNOTES) return null;
    state.notes.push(text);
    number = state.notes.length;
    if (id !== null) state.numbers.set(id, number);
  }
  const sup = document.createElement("sup");
  sup.className = "footnote-ref";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "footnote-button";
  button.textContent = String(number);
  button.setAttribute("aria-label", t("markup.footnoteLabel", { n: number }));
  button.setAttribute("aria-expanded", "false");
  const inline = document.createElement("span");
  inline.className = "footnote-inline";
  inline.hidden = true;
  inline.append(...parseInline(document, text));
  button.addEventListener("click", () => {
    inline.hidden = !inline.hidden;
    button.setAttribute("aria-expanded", String(!inline.hidden));
  });
  sup.append(button, inline);
  return sup;
}

function createFootnoteList(document          , notes                   )                   {
  const section = document.createElement("ol");
  section.className = "md-footnotes";
  section.setAttribute("aria-label", t("markup.footnotes"));
  for (const note of notes) {
    const item = document.createElement("li");
    item.append(...parseInline(document, note));
    section.append(item);
  }
  return section;
}
