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

// Watched words (Discourse-parity F6, module watched-words; Discourse's
// watched words rebuilt for this forum, no Discourse code). Admins keep
// word lists, each tied to one action:
//
//   block             the post or edit is refused, naming the word
//   require_approval  the post waits in the held-posts queue (F1, module
//                     approve-post-count); with that module off, or on an
//                     edit, it falls back to flag
//   flag              AutoMod files a report for staff (automod_actions)
//   replace           the word is swapped for the admin's text
//   link              the word becomes a link to the admin's https URL
//
// Admins and the owner skip block / require_approval / flag; replace and
// link apply to everyone. Matching is whole-word, case-insensitive and
// literal: words are escaped into one alternation per action, never a
// user-written regex (Discourse CVE-2024-38360 was a watched-word regex
// that could cost the server dearly). No migration: one site_settings row
// per word, "watched_word.<action>.<word>", read by a key range.
//
//   GET    /api/admin/watched-words            -> { words: [{ action, word, replacement }] }
//   PUT    /api/admin/watched-words            { action, word, replacement? }
//   DELETE /api/admin/watched-words?action=&word=
import { forumDb, type ForumDb } from "./core/forum-db.ts";
import { assertNotBanned, requireStaff } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { ERROR_CODES } from "./core/error-codes.ts";
import { HttpError, json, rateLimit, readJson } from "./core/http.ts";
import { isModuleOn } from "./core/modules.ts";
import { isAdminOrOwner } from "./core/roles.ts";
import { POST_APPROVAL_MODULE } from "./post-approvals.ts";
import { wroteRow } from "./core/write-result.ts";

export const WATCHED_WORDS_MODULE = "watched-words";
export const WATCHED_WORDS_ROUTE = "/api/admin/watched-words";
export const WATCHED_WORD_PREFIX = "watched_word.";
export const MAX_WATCHED_WORDS = 2000;
export const MAX_WORD_CHARS = 50;
export const MAX_REPLACEMENT_CHARS = 100;
export const MAX_LINK_CHARS = 500;
export const WATCHED_ACTIONS = Object.freeze(["block", "require_approval", "flag", "replace", "link"] as const);
export type WatchedAction = (typeof WATCHED_ACTIONS)[number];
export interface WatchedWord { action: WatchedAction; word: string; replacement: string }
export interface WatchedUser { readonly id: unknown; readonly role: unknown }
export interface WatchedResult { body: string; hold: boolean; flagged: string[] }

const RANGE_END = "\uffff";
const WORD_PATTERN = /^[\p{L}\p{N}](?:[\p{L}\p{N}' -]*[\p{L}\p{N}])?$/u;
// eslint-disable-next-line no-control-regex
const CONTROL_PATTERN = /[\u0000-\u001F\u007F]/;
const BOUNDARY_BEFORE = "(?<![\\p{L}\\p{N}_])";
const BOUNDARY_AFTER = "(?![\\p{L}\\p{N}_])";
const NO_STORE = { "Cache-Control": "no-store" };

export const isWatchedAction = (value: unknown): value is WatchedAction =>
  typeof value === "string" && (WATCHED_ACTIONS as readonly string[]).includes(value);

export function parseWatchedWord(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const word = raw.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  return word.length <= MAX_WORD_CHARS && WORD_PATTERN.test(word) ? word : null;
}

// replace: 0-100 plain characters (empty deletes the word); link: an https URL
// that can't break out of a markdown link.
export function parseReplacement(action: WatchedAction, raw: unknown): string | null {
  if (action === "replace") {
    const value = typeof raw === "string" ? raw.trim() : "";
    return value.length <= MAX_REPLACEMENT_CHARS && !CONTROL_PATTERN.test(value) ? value : null;
  }
  if (action === "link") {
    const value = typeof raw === "string" ? raw.trim() : "";
    if (!value || value.length > MAX_LINK_CHARS || /[\s()<>[\]"'`\\]/.test(value)) return null;
    try {
      const url = new URL(value);
      return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
    } catch {
      return null;
    }
  }
  return "";
}

// "-" stays as it is: outside [] it means nothing, and a "u" pattern refuses "\-".
const escapeRegExp = (value: string): string => value.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

// One literal alternation per action, longest words first so phrases win.
export function watchedPattern(words: readonly string[]): RegExp | null {
  if (!words.length) return null;
  const alternation = [...words].sort((a, b) => b.length - a.length).map(escapeRegExp).join("|");
  return new RegExp(BOUNDARY_BEFORE + "(?:" + alternation + ")" + BOUNDARY_AFTER, "giu");
}

// What block / require_approval / flag match against: NFC (like the saved
// words) with zero-width characters and soft hyphens taken out, so "z\u200Bap"
// can't slip a watched "zap" past the list. Only used for matching; the
// stored body keeps whatever the member typed.
const INVISIBLE_PATTERN = /[\u00AD\u200B-\u200D\u2060\uFEFF]/g;
export const matchableText = (text: string): string => text.normalize("NFC").replace(INVISIBLE_PATTERN, "");

export function findWatched(text: string, words: readonly string[]): string[] {
  const pattern = watchedPattern(words);
  if (!pattern) return [];
  return [...new Set([...matchableText(text).matchAll(pattern)].map((match) => match[0].toLowerCase()))];
}

// Markdown the swaps must never touch: fenced code (an unclosed fence runs to
// the end), inline code, link destinations, autolinks and bare URLs.
const PROTECTED_PATTERN = /```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`|\]\([^)\n]*\)?|<[^>\s]+>|(?:https?:\/\/|www\.)\S+/gi;

// splitProtected("a `b` c") -> [{ text: "a ", swap: true }, { text: "`b`", swap: false }, { text: " c", swap: true }]
export function splitProtected(text: string): { text: string; swap: boolean }[] {
  const parts: { text: string; swap: boolean }[] = [];
  let last = 0;
  for (const match of text.matchAll(PROTECTED_PATTERN)) {
    const start = match.index ?? 0;
    if (start > last) parts.push({ text: text.slice(last, start), swap: true });
    parts.push({ text: match[0], swap: false });
    last = start + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), swap: true });
  return parts;
}

// A link swap never lands inside a URL or an existing markdown link.
function insideLink(text: string, offset: number): boolean {
  const before = text.slice(0, offset);
  const start = Math.max(before.lastIndexOf(" "), before.lastIndexOf("\n"), before.lastIndexOf("\t")) + 1;
  const rest = text.slice(offset);
  const endMatch = rest.search(/\s/);
  const token = text.slice(start, endMatch === -1 ? text.length : offset + endMatch);
  return /:\/\/|\]\(|^\[|www\.|^</i.test(token);
}

function swapPlain(text: string, entries: readonly WatchedWord[]): string {
  let out = text;
  for (const action of ["replace", "link"] as const) {
    const table = new Map(entries.filter((entry) => entry.action === action).map((entry) => [entry.word, entry.replacement]));
    const pattern = watchedPattern([...table.keys()]);
    if (!pattern) continue;
    out = out.replace(pattern, (match: string, offset: number, whole: string) => {
      const target = table.get(match.toLowerCase());
      if (target === undefined) return match;
      if (action === "replace") return target;
      return insideLink(whole, offset) ? match : "[" + match + "](" + target + ")";
    });
  }
  return out;
}

// replace / link run only on the plain-text parts (see splitProtected), so a
// swap can't break a URL, a link target or a code sample.
export function swapWatched(text: string, entries: readonly WatchedWord[]): string {
  if (!entries.some((entry) => entry.action === "replace" || entry.action === "link")) return text;
  return splitProtected(text).map((part) => (part.swap ? swapPlain(part.text, entries) : part.text)).join("");
}

export async function listWatchedWords(db: ForumDb): Promise<WatchedWord[]> {
  const { results = [] } = await db.prepare(
    "SELECT key, value FROM site_settings WHERE key >= ? AND key < ? ORDER BY key LIMIT ?",
  ).bind(WATCHED_WORD_PREFIX, WATCHED_WORD_PREFIX + RANGE_END, MAX_WATCHED_WORDS).all<{ key: string; value: string }>();
  const words: WatchedWord[] = [];
  for (const row of results) {
    const rest = String(row.key).slice(WATCHED_WORD_PREFIX.length);
    const dot = rest.indexOf(".");
    const action = rest.slice(0, dot);
    const word = rest.slice(dot + 1);
    if (dot > 0 && isWatchedAction(action) && parseWatchedWord(word) === word) {
      words.push({ action, word, replacement: String(row.value ?? "") });
    }
  }
  return words;
}

// The gate every post, reply and edit runs through. Throws 422 on a blocked
// word; returns the swapped body plus whether to hold and what to flag.
export async function applyWatchedWords(
  env: Env, request: Request | null, user: WatchedUser, body: string, options: { canHold: boolean; maxChars: number },
): Promise<WatchedResult> {
  const none: WatchedResult = { body, hold: false, flagged: [] };
  if (!(await isModuleOn(env, WATCHED_WORDS_MODULE, request))) return none;
  const entries = await listWatchedWords(forumDb(env));
  if (!entries.length) return none;
  const wordsFor = (action: WatchedAction): string[] => entries.filter((entry) => entry.action === action).map((entry) => entry.word);
  const staff = isAdminOrOwner(user.role);
  if (!staff) {
    const blocked = findWatched(body, wordsFor("block"));
    if (blocked.length) {
      // Coded for translated clients; the English text also names the word.
      throw new HttpError(422, ERROR_CODES.watched_word_blocked, {}, {
        error: `that has a word this forum doesn't allow ("${blocked[0]}"). take it out and try again.`,
        code: "watched_word_blocked",
      });
    }
  }
  const swapped = swapWatched(body, entries);
  if (swapped.length > options.maxChars) throw new HttpError(400, ERROR_CODES.watched_word_too_long);
  if (staff) return { body: swapped, hold: false, flagged: [] };
  const approval = findWatched(body, wordsFor("require_approval"));
  const hold = approval.length > 0 && options.canHold && await isModuleOn(env, POST_APPROVAL_MODULE, request);
  const flagged = [...new Set([...findWatched(body, wordsFor("flag")), ...(hold ? [] : approval)])];
  return { body: swapped, hold, flagged };
}

const REPORT_SQL =
  "INSERT INTO automod_actions (actor, action, target_type, target_id, target_user_id, reason, created_at) " +
  "SELECT 'AutoMod', 'report', 'post', ?, ?, ?, ? WHERE NOT EXISTS (" +
  "SELECT 1 FROM automod_actions WHERE action = 'report' AND target_type = 'post' AND target_id = ?)";

// Best-effort: a failed flag never fails the write it rides on.
export async function flagWatchedPost(env: Env, postId: number, authorId: unknown, words: readonly string[]): Promise<boolean> {
  if (!words.length) return false;
  try {
    const reason = ("Watched words: " + words.join(", ")).slice(0, 480);
    const result = await forumDb(env).prepare(REPORT_SQL)
      .bind(postId, Number(authorId), reason, nowSeconds(), postId).run();
    return wroteRow(result);
  } catch (error) {
    console.error("Watched-word flag failed:", error);
    return false;
  }
}

const SAVE_SQL =
  "INSERT INTO site_settings (key, value, updated_at) SELECT ?, ?, ? WHERE " +
  "(SELECT COUNT(*) FROM site_settings WHERE key >= ? AND key < ?) < ? OR " +
  "EXISTS (SELECT 1 FROM site_settings WHERE key = ?) " +
  "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at";

async function staffWriter(request: Request, env: Env): Promise<number> {
  const session = await requireStaff(request, env, true);
  const id = Number(session.user.id);
  await assertNotBanned(env, id);
  await rateLimit(request, env, "write", "watched-words:" + id);
  return id;
}

async function saveWord(request: Request, env: Env): Promise<Response> {
  await staffWriter(request, env);
  const body = (await readJson(request)) as { action?: unknown; word?: unknown; replacement?: unknown } | null;
  const action = body?.action;
  const word = parseWatchedWord(body?.word);
  if (!isWatchedAction(action) || !word) {
    throw new HttpError(400, `a watched word is 1 to ${MAX_WORD_CHARS} letters, numbers, spaces, ' or -, with an action.`);
  }
  const replacement = parseReplacement(action, body?.replacement);
  if (replacement === null) {
    throw new HttpError(400, action === "link"
      ? "the link needs to be a plain https:// address."
      : `the replacement can be up to ${MAX_REPLACEMENT_CHARS} characters of plain text.`);
  }
  const rowKey = WATCHED_WORD_PREFIX + action + "." + word;
  const result = await forumDb(env).prepare(SAVE_SQL).bind(
    rowKey, replacement, nowSeconds(), WATCHED_WORD_PREFIX, WATCHED_WORD_PREFIX + RANGE_END, MAX_WATCHED_WORDS, rowKey,
  ).run();
  if (!wroteRow(result)) {
    throw new HttpError(409, `the list is full (${MAX_WATCHED_WORDS} words). remove some first.`);
  }
  return json({ action, word, replacement });
}

async function removeWord(request: Request, env: Env, url: URL): Promise<Response> {
  await staffWriter(request, env);
  const action = url.searchParams.get("action");
  const word = parseWatchedWord(url.searchParams.get("word"));
  if (!isWatchedAction(action) || !word) throw new HttpError(400, "that watched word doesn't look right.");
  const result = await forumDb(env).prepare("DELETE FROM site_settings WHERE key = ?")
    .bind(WATCHED_WORD_PREFIX + action + "." + word).run();
  if (!wroteRow(result)) throw new HttpError(404, ERROR_CODES.not_found);
  return json({ ok: true });
}

export async function handleWatchedWordRoutes(
  request: Request, env: Env, url: URL, path: string, method: string,
): Promise<Response | null> {
  if (path !== WATCHED_WORDS_ROUTE) return null;
  if (method === "GET") {
    await requireStaff(request, env, false);
    await rateLimit(request, env, "read");
    return json({ words: await listWatchedWords(forumDb(env)) }, 200, NO_STORE);
  }
  if (method === "PUT") return saveWord(request, env);
  if (method === "DELETE") return removeWord(request, env, url);
  throw new HttpError(405, ERROR_CODES.method_not_supported);
}
