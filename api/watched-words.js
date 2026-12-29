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

// Watched words (module watched-words): word lists staff keep, one per action.
//
//   block             the post is refused, naming the word
//   require_approval  the post waits for staff (only reported on an edit, or
//                     while post approval is off)
//   flag              staff get a report
//   replace           the word becomes the text staff picked
//   link              the word becomes a link
//
// The first three don't touch staff. Only whole words count, in any case, and
// a listed word is never treated as a pattern: a pattern can freeze the server.
//
//   GET    /api/admin/watched-words                { words: [{ action, word, replacement }] }
//   PUT    /api/admin/watched-words                { action, word, replacement? }
//   DELETE /api/admin/watched-words?action=&word=
import { assertNotBanned, requireStaff } from "./core/auth.js";
import { db, nowSeconds, rows, wroteRow } from "./core/db.js";
import { ERROR_MESSAGES } from "./core/errors.js";
import { HttpError, fail, json, rateLimit, readJson } from "./core/http.js";
import { isModuleOn } from "./core/modules.js";
import { isAdminOrOwner } from "./core/roles.js";

const POST_APPROVAL_MODULE = "approve-post-count";
const ACTIONS = Object.freeze(["block", "require_approval", "flag", "replace", "link"]);
// One site_settings row per word: "watched_word.<action>.<word>".
const PREFIX = "watched_word.";
const PREFIX_END = `${PREFIX}\uffff`;
const MAX_WORDS = 2000;
const MAX_WORD_CHARS = 50;
const MAX_REPLACEMENT_CHARS = 100;
const MAX_LINK_CHARS = 500;
const WORD = /^[\p{L}\p{N}](?:[\p{L}\p{N}' -]*[\p{L}\p{N}])?$/u;

function cleanWord(raw) {
  if (typeof raw !== "string") return null;
  const word = raw.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
  return word.length <= MAX_WORD_CHARS && WORD.test(word) ? word : null;
}

// ---- finding and swapping -----------------------------------------------------

/** Matches any of these words, longest first so a phrase beats a word in it. Null for no words. */
function anyOf(words) {
  if (!words.length) return null;
  // cleanWord() lets no pattern characters through, so nothing needs escaping.
  const longestFirst = [...words].sort((a, b) => b.length - a.length);
  return new RegExp(`(?<![\\p{L}\\p{N}_])(?:${longestFirst.join("|")})(?![\\p{L}\\p{N}_])`, "giu");
}

// Characters nobody sees, which would hide a word from the list.
const INVISIBLE = /[\u00AD\u200B-\u200D\u2060\uFEFF]/g;

export function watchedIn(text, words) {
  const pattern = anyOf(words);
  if (!pattern) return [];
  const found = text.normalize("NFC").replace(INVISIBLE, "").match(pattern) ?? [];
  return [...new Set(found.map((word) => word.toLowerCase()))];
}

// Code, link targets and addresses stay as typed.
const LEAVE_ALONE = /(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`|\]\([^)\n]*\)?|<[^<>\s]+>|(?:https?:\/\/|www\.)\S+)/gi;
const PART_OF_A_LINK = /:\/\/|\]\(|^\[|www\.|^</i;

function insideLink(text, offset) {
  const start = Math.max(...[" ", "\n", "\t"].map((space) => text.lastIndexOf(space, offset - 1))) + 1;
  return PART_OF_A_LINK.test(text.slice(offset === 0 ? 0 : start).split(/\s/, 1)[0]);
}

/** A function that swaps the words of one action in a text. */
function swapper(entries, action, make) {
  const swaps = new Map(entries.filter((entry) => entry.action === action).map(({ word, replacement }) => [word, replacement]));
  const pattern = anyOf([...swaps.keys()]);
  if (!pattern) return (text) => text;
  return (text) => text.replace(pattern, (word, offset, whole) => {
    const to = swaps.get(word.toLowerCase());
    return to === undefined ? word : make(word, to, offset, whole);
  });
}

/** The text with its "replace" and "link" words swapped. */
export function swapWatched(text, entries) {
  // Made once: a post can split into thousands of parts.
  const replace = swapper(entries, "replace", (word, to) => to);
  const link = swapper(entries, "link", (word, to, offset, whole) => (insideLink(whole, offset) ? word : `[${word}](${to})`));
  // split() with one group puts what matched at the odd places.
  return text.split(LEAVE_ALONE).map((part, index) => (index % 2 ? part : link(replace(part)))).join("");
}

// ---- the check every post, reply and edit goes through --------------------------

async function listWords(env) {
  const found = await rows(db(env).prepare(
    `SELECT key, value FROM site_settings WHERE key >= ? AND key < ? ORDER BY key LIMIT ${MAX_WORDS}`,
  ).bind(PREFIX, PREFIX_END));
  return found.map(({ key, value }) => {
    const [action, ...word] = key.slice(PREFIX.length).split(".");
    return { action, word: word.join("."), replacement: String(value ?? "") };
  }).filter(({ action, word }) => ACTIONS.includes(action) && cleanWord(word) === word);
}

/** { body, hold, flagged } for a text; a blocked word is refused with a 422. */
export async function applyWatchedWords(env, request, user, body, { canHold, maximum }) {
  const entries = await isModuleOn(env, "watched-words", request) ? await listWords(env) : [];
  if (!entries.length) return { body, hold: false, flagged: [] };
  const staff = isAdminOrOwner(user.role);
  const hits = (action) => (staff ? [] : watchedIn(body, entries.filter((entry) => entry.action === action).map(({ word }) => word)));
  const [blocked] = hits("block");
  if (blocked) {
    throw new HttpError(422, ERROR_MESSAGES.watched_word_blocked, {
      payload: { error: `that has a word this forum doesn't allow ("${blocked}"). take it out and try again.`, code: "watched_word_blocked" },
    });
  }
  const swapped = swapWatched(body, entries);
  if (swapped.length > maximum) fail(400, "watched_word_too_long");
  const waiting = hits("require_approval");
  const hold = waiting.length > 0 && canHold && await isModuleOn(env, POST_APPROVAL_MODULE, request);
  return { body: swapped, hold, flagged: [...new Set([...hits("flag"), ...(hold ? [] : waiting)])] };
}

// ---- the lists --------------------------------------------------------------------

// Nothing that could end a Markdown link early.
const NEVER_IN_A_LINK = /[\s()<>[\]"'`\\]/;

// eslint-disable-next-line no-control-regex -- control characters are what it looks for
const CONTROL = /[\u0000-\u001F\u007F]/;

function cleanReplacement(action, raw) {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (action === "replace") {
    if (text.length <= MAX_REPLACEMENT_CHARS && !CONTROL.test(text)) return text;
    throw new HttpError(400, `the replacement can be up to ${MAX_REPLACEMENT_CHARS} characters of plain text.`);
  }
  if (action !== "link") return "";
  const url = text && text.length <= MAX_LINK_CHARS && !NEVER_IN_A_LINK.test(text) && URL.canParse(text) ? new URL(text) : null;
  if (url?.protocol !== "https:" || url.username || url.password) throw new HttpError(400, "the link needs to be a plain https:// address.");
  return url.href;
}

async function requireStaffWriter(request, env) {
  const { user } = await requireStaff(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write", `watched-words:${user.id}`);
}

async function saveWord(request, env) {
  await requireStaffWriter(request, env);
  const body = await readJson(request);
  const word = cleanWord(body.word);
  if (!ACTIONS.includes(body.action) || !word) {
    throw new HttpError(400, `a watched word is 1 to ${MAX_WORD_CHARS} letters, numbers, spaces, ' or -, with an action.`);
  }
  const { action } = body;
  const replacement = cleanReplacement(action, body.replacement);
  const key = `${PREFIX}${action}.${word}`;
  const saved = await db(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) SELECT ?1, ?2, ?3 WHERE EXISTS (SELECT 1 FROM site_settings WHERE key = ?1) " +
      `OR (SELECT COUNT(*) FROM site_settings WHERE key >= ?4 AND key < ?5) < ${MAX_WORDS} ` +
      "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ).bind(key, replacement, nowSeconds(), PREFIX, PREFIX_END).run();
  if (!wroteRow(saved)) throw new HttpError(409, `the list is full (${MAX_WORDS} words). remove some first.`);
  return json({ action, word, replacement });
}

async function removeWord(request, env, url) {
  await requireStaffWriter(request, env);
  const action = url.searchParams.get("action");
  const word = cleanWord(url.searchParams.get("word"));
  if (!ACTIONS.includes(action) || !word) throw new HttpError(400, "that watched word doesn't look right.");
  const gone = await db(env).prepare("DELETE FROM site_settings WHERE key = ?").bind(`${PREFIX}${action}.${word}`).run();
  if (!wroteRow(gone)) fail(404, "not_found");
  return json({ ok: true });
}

export async function handleWatchedWordRoutes(request, env, url, path, method) {
  if (path !== "/api/admin/watched-words") return null;
  if (method === "PUT") return saveWord(request, env);
  if (method === "DELETE") return removeWord(request, env, url);
  if (method !== "GET") fail(405, "method_not_supported");
  await requireStaff(request, env, false);
  await rateLimit(request, env, "read");
  return json({ words: await listWords(env) });
}
