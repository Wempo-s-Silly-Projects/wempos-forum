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

// Where the word filter's list comes from, and the admin routes that edit it.
// The owner's desk list lives in site_settings ("filtered_words") once it's
// been saved; until then the FILTERED_WORDS secret is the source. The
// bad-words-next lists are always added on top, compiled to entries that
// mask whole words only.
import { db, nowSeconds, saveSettingRow } from "./core/db.js";
import { assertNotBanned, requireStaff } from "./core/auth.js";
import { HttpError } from "./core/errors.js";
import { json, parseJsonSafely, rateLimit, readLimitedBody } from "./core/http.js";
import { splitFilterEntries, useBuiltinEntries } from "./filter.js";
import badWordsCh from "bad-words-next/lib/ch";
import badWordsDe from "bad-words-next/lib/de";
import badWordsEn from "bad-words-next/lib/en";
import badWordsEs from "bad-words-next/lib/es";
import badWordsFr from "bad-words-next/lib/fr";
import badWordsPl from "bad-words-next/lib/pl";
import badWordsRu from "bad-words-next/lib/ru";
import badWordsRuLat from "bad-words-next/lib/ru_lat";
import badWordsUa from "bad-words-next/lib/ua";

const FILTER_KEY = "filtered_words";
export const FILTER_MAX_BYTES = 256 * 1024;
const ENTRIES_MAX_BYTES = 512 * 1024;
const CACHE_TTL_MS = 30_000;

// Per isolate: a save here updates it at once; other isolates catch up
// within the TTL.
const cache = { loaded: false, raw: "", at: -Infinity, none: null };

/** Loads the desk list into the cache. A missing table keeps the secret as the source. */
export async function ensureFilterWords(env) {
  if ((cache.loaded || cache.none === env.FORUM_DB) && Date.now() - cache.at < CACHE_TTL_MS) return;
  try {
    const row = await db(env).prepare("SELECT value, updated_at FROM site_settings WHERE key = ? LIMIT 1").bind(FILTER_KEY).first();
    // Without a saved list, that answer is kept too: this runs before every API call.
    Object.assign(cache, row
      ? { raw: String(row.value ?? ""), loaded: true, at: Date.now(), none: null }
      : { at: Date.now(), none: cache.loaded ? null : env.FORUM_DB });
  } catch {
    // no site_settings yet
  }
}

// bad-words-next syntax: "*" = any letters, "+" = the letter before may
// repeat, "_" = whitespace. Plain entries go in as exact words; the rest
// become /u regexes bounded by non-letters. Chinese has no spaces between
// words, so its entries match anywhere.
const BUILTIN_LISTS = [badWordsEn, badWordsEs, badWordsFr, badWordsDe, badWordsPl, badWordsRu, badWordsRuLat, badWordsUa, badWordsCh];
const SPACELESS_LISTS = new Set(["ch"]);
const WORD_CHAR = "[\\p{L}\\p{N}]";

// "幹" is a swear on its own or aimed at someone, and plain "to do" in words
// such as 幹什麼 and 幹部, so only the insult shapes mask.
const INSULT_GAN = "/幹(?=[你妳您他她恁])|(?<!\\p{Script=Han})幹(?!\\p{Script=Han})/u";

function builtinEntry(word, spaceless) {
  let entry = String(word ?? "").trim().toLowerCase();
  if (!entry) return null;
  if (entry === "*幹*") return INSULT_GAN;
  if (!spaceless && !entry.includes("*") && /^[a-z0-9 _+'.-]+$/.test(entry)) return entry.replace(/\+/g, "").replace(/_/g, " ");
  if (spaceless) entry = entry.replace(/^\*+|\*+$/g, "");
  let body = "";
  for (const unit of entry) {
    if (unit === "*") body += WORD_CHAR + "*";
    else if (unit === "+") body += body && !body.endsWith("*") && !body.endsWith("+") ? "+" : "";
    else if (unit === "_") body += "\\s+";
    else body += unit.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  }
  if (!body) return null;
  return spaceless ? `/${body}/u` : `/(?<!${WORD_CHAR})${body}(?!${WORD_CHAR})/u`;
}

// The lists carry these two only as "*" wildcards, which become patterns and
// so miss "fuuuck" and "f u c k". As plain words they get the hardening.
export const BUILTIN_EXTRA_WORDS = ["fuck", "bitch"];

// The English list has a slur only as its stem, so the plural got through. The
// full forms are made from the stem, so the word isn't written here. Not done
// for every word: a plain "add an s" would mask "chores" and "shores".
const fullForms = (list) => list.words.filter((word) => /^[a-z+]+gg\+$/.test(word))
  .map((stem) => `/(?<!${WORD_CHAR})${stem}a+[hsz]*(?!${WORD_CHAR})/u`);

export const BUILTIN_FILTER_WORDS = [...new Set([...BUILTIN_LISTS.flatMap((list) =>
  (Array.isArray(list?.words) ? list.words : []).map((word) => builtinEntry(word, SPACELESS_LISTS.has(list.id)))).filter(Boolean),
...fullForms(badWordsEn), ...BUILTIN_EXTRA_WORDS])].join("\n");
useBuiltinEntries(BUILTIN_FILTER_WORDS);

/** The owner's own list: the saved one, else the secret. */
export const deskFilterWords = (env) => (cache.loaded ? cache.raw : env.FILTERED_WORDS ?? "");

/** Everything the filter applies: the desk list plus the built-in lists. */
export function filterWords(env) {
  const desk = deskFilterWords(env).trimEnd();
  return desk ? desk + "\n" + BUILTIN_FILTER_WORDS : BUILTIN_FILTER_WORDS;
}

export const filterWordsSource = (env) => (cache.loaded ? "database" : env.FILTERED_WORDS ? "secret" : "none");

async function saveFilterWords(env, raw) {
  await saveSettingRow(db(env), FILTER_KEY, raw, nowSeconds()).run();
  Object.assign(cache, { raw, loaded: true, at: Date.now() });
}

const entryCount = (raw) => splitFilterEntries(raw).filter((entry) => entry.trim()).length;

// The body is JSON, or the raw pasted list when it isn't.
async function readFilterBody(request, maximum) {
  const raw = new TextDecoder().decode(await readLimitedBody(request, maximum));
  try {
    const parsed = parseJsonSafely(raw);
    return parsed && typeof parsed === "object" ? parsed : { words: raw, entries: raw };
  } catch {
    return { words: raw, entries: raw };
  }
}

async function readFilter(request, env) {
  await requireStaff(request, env, false);
  await rateLimit(request, env, "read");
  const row = await db(env).prepare("SELECT value, updated_at FROM site_settings WHERE key = ? LIMIT 1").bind(FILTER_KEY).first();
  const updatedAt = row && Number.isFinite(Number(row.updated_at)) ? new Date(Number(row.updated_at) * 1000).toISOString() : null;
  return json({ words: deskFilterWords(env), source: filterWordsSource(env), totalEntries: entryCount(deskFilterWords(env)), updatedAt });
}

// Adds pasted entries, skipping any already listed (case-insensitive).
async function addEntries(request, env) {
  const { user } = await requireStaff(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write");
  const body = await readFilterBody(request, ENTRIES_MAX_BYTES);
  const incoming = splitFilterEntries(String(body.entries ?? "")).map((entry) => entry.trim()).filter(Boolean);
  if (!incoming.length) throw new HttpError(400, "paste at least one entry to add.");
  const current = deskFilterWords(env);
  const existing = new Set(splitFilterEntries(current).map((entry) => entry.trim().toLowerCase()).filter(Boolean));
  const additions = [];
  for (const entry of incoming) {
    const key = entry.toLowerCase();
    if (existing.has(key)) continue;
    existing.add(key);
    additions.push(entry);
  }
  if (additions.length) {
    const base = current.trimEnd();
    const next = base ? base + "\n" + additions.join("\n") : additions.join("\n");
    if (next.length > FILTER_MAX_BYTES) throw new HttpError(413, "the filter list is full (256 KiB cap). remove some entries first.");
    await saveFilterWords(env, next);
  }
  return json({ added: additions.length, skipped: incoming.length - additions.length, totalEntries: entryCount(deskFilterWords(env)) });
}

async function replaceList(request, env) {
  const { user } = await requireStaff(request, env);
  await assertNotBanned(env, user.id);
  await rateLimit(request, env, "write");
  const body = await readFilterBody(request, FILTER_MAX_BYTES * 2);
  const clean = (typeof body.words === "string" ? body.words : "").replace(/\r\n?/g, "\n").trimEnd();
  if (clean.length > FILTER_MAX_BYTES) throw new HttpError(413, "the filter list has to be 256 KiB or smaller.");
  await saveFilterWords(env, clean);
  return json({ saved: true, totalEntries: entryCount(deskFilterWords(env)) });
}

/** GET/PUT /api/admin/filter and POST /api/admin/filter/entries (admins). */
export async function handleFilterAdminRoutes(request, env, url, path, method) {
  if (method === "GET" && path === "/api/admin/filter") return readFilter(request, env);
  if (method === "POST" && path === "/api/admin/filter/entries") return addEntries(request, env);
  if (method === "PUT" && path === "/api/admin/filter") return replaceList(request, env);
  return null;
}
