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

// Filter store (v4.3): the word-filter list lives in D1 (site_settings key
// "filtered_words") and is edited from the admin desk — a full-list editor and
// a bulk-add box. The FILTERED_WORDS secret keeps serving as the fallback
// until the first desk save writes the D1 row, after which the D1 value (even
// an emptied one) is the single source of truth.
//
// applyWordFilter stays synchronous and pure (api/filter.ts), so the list is
// primed once per isolate with a short TTL cache: worker.ts awaits
// ensureFilterWords(env) at the top of every API request, and the topic
// modules read the effective value through filterWords(env) where they used
// to read env.FILTERED_WORDS. A failed or missing site_settings read (older
// database, pre-migration) silently keeps the secret as the source.
import { forumDb } from "./core/forum-db.ts";
import { requireStaff } from "./core/auth.ts";
import { nowSeconds } from "./core/crypto.ts";
import { HttpError, json, parseJsonSafely, rateLimit, readLimitedBody } from "./core/http.ts";
import { BUILTIN_LIST_MARKER, prepareWordFilter, splitFilterEntries } from "./filter.ts";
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
// The desk-stored list gets a generous ceiling (the owner's imported list is
// large; 256 KiB covers ~100k words) — far above the read-body limit.
export const FILTER_MAX_BYTES = 256 * 1024;
const CACHE_TTL_MS = 30_000;

// Isolate-level cache: { loaded, raw, at }. The three states matter: before
// any successful read the secret wins; after a read (row present, even an
// empty one) the D1 value wins.
const cache = { loaded: false, raw: "", at: 0 };

export async function ensureFilterWords(env: Env) {
  if (cache.loaded && Date.now() - cache.at < CACHE_TTL_MS) return;
  try {
    const row = await forumDb(env).prepare(
      "SELECT value, updated_at FROM site_settings WHERE key = ? LIMIT 1",
    ).bind(FILTER_KEY).first();
    if (row) {
      cache.raw = String(row.value ?? "");
      cache.loaded = true;
      cache.at = Date.now();
    }
  } catch {
    /* no site_settings yet: keep the secret as the source */
  }
}

// Built-in strong-language list (Dec 2026): the nine bad-words-next lists
// (MIT) that used to drive the per-reader "Hide strong language" blur now sit
// in the word filter for everyone, masked with "#" like every other entry.
// They are always on and never stored in D1, so the desk editor keeps showing
// (and saving) only the owner's own list.
//
// Each list word becomes one filter entry:
// - plain ASCII words ("+" = repeat dropped, "_" = space) stay plain, so they
//   get the filter's full exact + skeleton hardening (leet, elongation,
//   stitching);
// - anything with a "*" wildcard or non-ASCII letters becomes a /regex/u that
//   must match a WHOLE word ("*" = any letters, "+" = repeat), the same rule
//   the old blur used — the exact pass treats every non-ASCII letter as a
//   word boundary, so a plain Cyrillic entry would mask inside longer words;
// - Chinese has no spaces between words, so its patterns match inside a run.
const BUILTIN_LISTS = [badWordsEn, badWordsEs, badWordsFr, badWordsDe, badWordsPl, badWordsRu, badWordsRuLat, badWordsUa, badWordsCh];
const SPACELESS_LISTS = new Set(["ch"]);
const WORD_CHAR = "[\\p{L}\\p{N}]";

// "幹" is a swear on its own or aimed at someone, and plain "to do" in words
// such as 幹什麼 and 幹部, so only the insult shapes mask.
const INSULT_GAN = "/幹(?=[你妳您他她恁])|(?<!\\p{Script=Han})幹(?!\\p{Script=Han})/u";

function builtinEntry(word: unknown, spaceless: boolean): string | null {
  let entry = String(word ?? "").trim().toLowerCase();
  if (!entry) return null;
  if (entry === "*幹*") return INSULT_GAN;
  if (!spaceless && !entry.includes("*") && /^[a-z0-9 _+'.-]+$/.test(entry)) {
    return entry.replace(/\+/g, "").replace(/_/g, " ");
  }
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

// The lists carry these two only as "*" wildcards, which compile to patterns
// and so miss "fuuuck" and "f u c k". As plain words they get the hardening.
export const BUILTIN_EXTRA_WORDS = ["fuck", "bitch"];

// The marker tells the filter that api/filter-safe-words.ts applies to these.
export const BUILTIN_FILTER_WORDS = [BUILTIN_LIST_MARKER, ...new Set([...BUILTIN_LISTS.flatMap((list) =>
  (Array.isArray(list?.words) ? list.words : []).map((word: unknown) => builtinEntry(word, SPACELESS_LISTS.has(list.id))),
).filter(Boolean), ...BUILTIN_EXTRA_WORDS])].join("\n");
prepareWordFilter(BUILTIN_FILTER_WORDS);

// The owner's own list: the desk's D1 row once it exists, otherwise the
// secret. This is what the desk editor shows and saves, and what usernames'
// stricter substring check runs (the built-in list's short words would
// otherwise refuse names like "Cassandra").
export function deskFilterWords(env: Env) {
  return cache.loaded ? cache.raw : (env.FILTERED_WORDS ?? "");
}

// The effective list every masking call uses: the owner's list plus the
// built-in strong-language list. The joined string is stable per desk list,
// so the filter's compile cache still hits.
export function filterWords(env: Env) {
  const desk = deskFilterWords(env).trimEnd();
  return desk ? desk + "\n" + BUILTIN_FILTER_WORDS : BUILTIN_FILTER_WORDS;
}

export function filterWordsSource(env: Env) {
  return cache.loaded ? "database" : (env.FILTERED_WORDS ? "secret" : "none");
}

async function saveFilterWords(env: Env, raw: string): Promise<void> {
  await forumDb(env).prepare(
    "INSERT INTO site_settings (key, value, updated_at) VALUES (?, ?, ?) " +
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
  ).bind(FILTER_KEY, raw, nowSeconds()).run();
  cache.raw = raw;
  cache.loaded = true;
  cache.at = Date.now();
}

function filterUpdatedAt(row: Readonly<Record<string, unknown>> | null | undefined): string | null {
  return row && Number.isFinite(Number(row.updated_at))
    ? new Date(Number(row.updated_at) * 1000).toISOString()
    : null;
}

export async function handleFilterAdminRoutes(request: Request, env: Env, url: URL, path: string, method: string) {
  if (path !== "/api/admin/filter" && path !== "/api/admin/filter/entries") return null;

  if (method === "GET" && path === "/api/admin/filter") {
    // Read-only: mutating=false skips the same-origin/CSRF gates (fetch GETs
    // carry no Origin header — the desk section loads via a plain read).
    await requireStaff(request, env, false);
    await rateLimit(request, env, "read");
    const row = await forumDb(env).prepare(
      "SELECT value, updated_at FROM site_settings WHERE key = ? LIMIT 1",
    ).bind(FILTER_KEY).first();
    return json({
      // The editor prefills with the CURRENT effective list — the D1 row when
      // it exists, otherwise the secret — so a first save migrates in place.
      words: deskFilterWords(env),
      source: filterWordsSource(env),
      totalEntries: splitFilterEntries(deskFilterWords(env)).filter((entry) => entry.trim()).length,
      updatedAt: row ? filterUpdatedAt(row) : null,
    });
  }

  if (method === "POST" && path === "/api/admin/filter/entries") {
    // Bulk add: paste lines (or comma-separated batches); every new entry
    // appends to the stored list. Reuses the filter's own entry-splitting so
    // a parsed line that is really one regex pattern (commas inside a char
    // class) stays whole, exactly like the filter will read it.
    await requireStaff(request, env);
    await rateLimit(request, env, "write");
    const body = await readJsonBody(request, 512 * 1024);
    const incoming = splitFilterEntries(String(body.entries ?? ""))
      .map((entry) => entry.trim())
      .filter(Boolean);
    if (!incoming.length) throw new HttpError(400, "paste at least one entry to add.");
    const current = deskFilterWords(env);
    const existing = new Set(
      splitFilterEntries(current).map((entry) => entry.trim().toLowerCase()).filter(Boolean),
    );
    const additions = [];
    for (const entry of incoming) {
      const key = entry.toLowerCase();
      if (existing.has(key)) continue;
      existing.add(key);
      additions.push(entry);
    }
    if (additions.length) {
      const base = current.trimEnd();
      const joined = additions.join("\n");
      const next = base ? base + "\n" + joined : joined;
      if (next.length > FILTER_MAX_BYTES) {
        throw new HttpError(413, "the filter list is full (256 KiB cap). remove some entries first.");
      }
      await saveFilterWords(env, next);
    }
    return json({
      added: additions.length,
      skipped: incoming.length - additions.length,
      totalEntries: splitFilterWordsCount(deskFilterWords(env)),
    });
  }

  if (method === "PUT" && path === "/api/admin/filter") {
    // Full-list replace: the editor's textarea is the new truth.
    await requireStaff(request, env);
    await rateLimit(request, env, "write");
    const body = await readJsonBody(request, FILTER_MAX_BYTES * 2);
    const words = typeof body.words === "string" ? body.words : "";
    // Normalizing once (line ends, trailing whitespace) keeps round-trips
    // stable: the desk re-prefills with exactly what the filter will read.
    // Saving an EMPTY list is allowed and deliberate — it turns the filter off
    // (the D1 row, once present, overrides the secret even when empty).
    const clean = words.replace(/\r\n?/g, "\n").trimEnd();
    if (clean.length > FILTER_MAX_BYTES) {
      throw new HttpError(413, "the filter list has to be 256 KiB or smaller.");
    }
    await saveFilterWords(env, clean);
    return json({
      saved: true,
      totalEntries: splitFilterWordsCount(deskFilterWords(env)),
    });
  }

  return null;
}

// Body decoding shared by the two write routes: JSON object payloads carry the
// fields; a bare string body is treated as { words } / { entries } directly.
type FilterBody = { readonly words?: unknown; readonly entries?: unknown };

async function readJsonBody(request: Request, maximum: number): Promise<FilterBody> {
  const raw = new TextDecoder().decode(await readLimitedBody(request, maximum));
  try {
    const parsed = parseJsonSafely(raw);
    return parsed && typeof parsed === "object" ? (parsed) : { words: raw, entries: raw };
  } catch {
    return { words: raw, entries: raw };
  }
}

function splitFilterWordsCount(raw: string): number {
  return splitFilterEntries(raw).filter((entry) => entry.trim()).length;
}
