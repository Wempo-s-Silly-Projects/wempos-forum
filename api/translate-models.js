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

// What a reader's browser needs to translate posts by itself, while the
// translation_on_device setting is on. It's Firefox's own translator
// (Bergamot, MPL-2.0), and everything comes from here, so no reader's device
// ever talks to Mozilla:
//   GET /api/translate-models/index
//   GET /api/translate-models/worker.js
//   GET /api/translate-models/engine/<sha256>/<name>
//   GET /api/translate-models/<from>-<to>/<sha256>/<name>
// The list is Firefox's own, read once a day; only files on it are served.
// With a MEDIA bucket each file is fetched from Mozilla once and kept, and R2
// refuses one that doesn't match its sha256. Without it (the live site) files
// stream through. The browser checks every sha256 again. Files stay packed
// (zstd) and are never held in memory here.
import { nowSeconds } from "./core/db.js";
import { HttpError, json, rateLimit, securityHeaders } from "./core/http.js";
import { moduleGate } from "./core/modules.js";
import { routesFrom } from "./core/routes.js";
import { getSetting } from "./core/settings.js";

const COLLECTIONS = "https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/";
export const MODELS_LIST = `${COLLECTIONS}translations-models-v2/records`;
export const ENGINES_LIST = `${COLLECTIONS}translations-wasm/records`;
export const ATTACHMENTS = "https://firefox-settings-attachments.cdn.mozilla.net/";
const KEPT_UNDER = "translate-models/";
// The engine and public/translate/bergamot-translator.js only work as a pair:
// update both, and this hash, together.
export const ENGINE_SHA256 = "a3a89d9ad0a4ed8f27bf3e403701b23f5709816f6376438503f2fa5b0182c2dc";
const ENGINE_FILE = "bergamot-translator.wasm";
const WORKER_FILE = "/translate/worker.js";

const DAY_SECONDS = 86400;
const FOR_GOOD = "public, max-age=31536000, immutable";
const FOR_AN_HOUR = "public, max-age=3600";

// ---- the list ------------------------------------------------------------------------

// Mozilla also lists files for Android or for test versions of Firefox only.
const FOR_EVERYONE = new Set(["", "env.appinfo.OS != 'Android'"]);
const FILE_TYPES = new Set(["model", "lex", "vocab", "srcvocab", "trgvocab"]);
const LANGUAGE = /^[a-z]{2,3}(?:-[A-Z][a-z]{3})?$/;
const SHA256 = /^[0-9a-f]{64}$/;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const LOCATION = /^[A-Za-z0-9][A-Za-z0-9/._-]{0,255}$/;
// Only finished versions: "3.1", not "3.0a1".
const VERSION = /^\d{1,4}(?:\.\d{1,4}){0,3}$/;

const byVersion = new Intl.Collator("en", { numeric: true });

/** One file of the list, or null when anything about it looks off. */
function fileOf(record, name) {
  const { hash, size, location } = record.attachment ?? {};
  const isText = [name, hash, location].every((text) => typeof text === "string");
  const fits = isText && FILE_NAME.test(name) && SHA256.test(hash) && LOCATION.test(location) && !location.includes("..");
  return fits && Number.isSafeInteger(size) && size > 0 ? { name, size, hash, location } : null;
}

const isComplete = ({ files }) => files.model && (files.vocab || (files.srcvocab && files.trgvocab));

/** The newest finished model for every pair of languages: { "es-en": { src, trg, version, files: { model, lex, vocab } } }. */
export function modelPairs(records) {
  const pairs = new Map();
  for (const record of records) {
    const { sourceLanguage: src, targetLanguage: trg, version, fileType: type, name, filter_expression: audience } = record ?? {};
    if (!LANGUAGE.test(src) || !LANGUAGE.test(trg) || !VERSION.test(version) || !FILE_TYPES.has(type) || !FOR_EVERYONE.has(audience ?? "")) continue;
    const file = fileOf(record, name);
    if (!file) continue;
    const key = `${src}-${trg}`;
    const known = pairs.get(key);
    const order = known ? byVersion.compare(version, known.version) : 1;
    if (order > 0) pairs.set(key, { src, trg, version, files: { [type]: file } });
    else if (order === 0) known.files[type] ??= file;
  }
  return Object.fromEntries([...pairs].filter(([, pair]) => isComplete(pair)));
}

/** The engine our copy of its script goes with, or null when Mozilla no longer lists it. */
export function engineFile(records) {
  const record = records.find((one) => one?.attachment?.hash === ENGINE_SHA256);
  return record ? fileOf(record, ENGINE_FILE) : null;
}

const unreachable = () => new HttpError(502, "the translation files can't be reached right now. try again later!");

async function recordsAt(url) {
  const reply = await fetch(url, { headers: { Accept: "application/json" } }).catch(() => null);
  if (!reply?.ok) throw unreachable();
  const found = await reply.json().catch(() => null);
  if (!Array.isArray(found?.data)) throw unreachable();
  return found.data;
}

let today = null;
export const forgetList = () => { today = null; };

/** This Worker's copy of today's list, else the bucket's, else Mozilla's. */
async function listOf(env) {
  const day = Math.floor(nowSeconds() / DAY_SECONDS);
  if (today?.day === day) return today.list;
  const key = `${KEPT_UNDER}index/${day}.json`;
  const stored = await env.MEDIA?.get(key);
  const list = stored ? await stored.json() : await freshList();
  if (!stored) await env.MEDIA?.put(key, JSON.stringify(list), { httpMetadata: { contentType: "application/json" } });
  today = { day, list };
  return list;
}

async function freshList() {
  const [models, engines] = await Promise.all([MODELS_LIST, ENGINES_LIST].map(recordsAt));
  return { engine: engineFile(engines), pairs: modelPairs(models) };
}

// ---- the files -----------------------------------------------------------------------

/** Mozilla's copy, cut off with an error when it isn't exactly as long as listed. */
async function fromMozilla({ location, size }) {
  const reply = await fetch(ATTACHMENTS + location);
  if (!reply.ok || !reply.body) {
    await reply.body?.cancel();
    throw unreachable();
  }
  return globalThis.FixedLengthStream ? reply.body.pipeThrough(new globalThis.FixedLengthStream(size)) : reply.body;
}

async function fromBucket(bucket, file, type) {
  const key = `${KEPT_UNDER}files/${file.hash}`;
  const kept = await bucket.get(key);
  if (kept) return kept.body;
  const body = await fromMozilla(file);
  try {
    await bucket.put(key, body, { sha256: file.hash, httpMetadata: { contentType: type } });
  } catch (error) {
    console.error(`translate models: ${file.name} wasn't kept:`, error?.message ?? error);
    throw unreachable();
  }
  const stored = await bucket.get(key);
  if (!stored) throw unreachable();
  return stored.body;
}

// ---- the routes ----------------------------------------------------------------------

async function allowed(request, env) {
  await moduleGate(env, "translate", request);
  if (await getSetting(env, "translation_on_device", request) !== true) throw new HttpError(404, "not found");
  await rateLimit(request, env, "read", "translate-models");
}

const forBrowser = ({ name, hash }) => ({ name, hash });

async function index(request, env) {
  await allowed(request, env);
  const { engine, pairs } = await listOf(env);
  const shown = Object.entries(pairs).map(([key, { src, trg, files }]) =>
    [key, { src, trg, files: Object.fromEntries(Object.entries(files).map(([type, file]) => [type, forBrowser(file)])) }]);
  return json({ engine: engine && forBrowser(engine), pairs: Object.fromEntries(shown) }, 200, { "Cache-Control": FOR_AN_HOUR });
}

/** The background script. A worker goes by its own policy, so only this one file may compile WebAssembly and no page has to. */
async function workerScript(request, env) {
  await allowed(request, env);
  const script = await env.ASSETS.fetch(new Request(new URL(WORKER_FILE, request.url)));
  if (!script.ok) throw new HttpError(404, "not found");
  const headers = securityHeaders({ "Content-Type": "text/javascript; charset=utf-8", "Cache-Control": FOR_AN_HOUR });
  headers.set("Content-Security-Policy", headers.get("Content-Security-Policy").replace("script-src 'self'", "script-src 'self' 'wasm-unsafe-eval'"));
  return new Response(script.body, { headers });
}

async function file(request, env, ctx, group, hash, name) {
  await allowed(request, env);
  const { engine, pairs } = await listOf(env);
  const listed = group === "engine" ? [engine] : Object.values(Object.hasOwn(pairs, group) ? pairs[group].files : {});
  const found = listed.find((one) => one?.hash === hash && one.name === name);
  if (!found) throw new HttpError(404, "not found");
  const type = group === "engine" ? "application/wasm" : "application/zstd";
  const body = env.MEDIA ? await fromBucket(env.MEDIA, found, type) : await fromMozilla(found);
  return new Response(body, { headers: securityHeaders({ "Content-Type": type, "Content-Length": String(found.size), "Cache-Control": FOR_GOOD }) });
}

export const handleTranslateModelRoutes = routesFrom([
  { path: /^\/api\/translate-models\/index$/, strict: true, GET: index },
  { path: /^\/api\/translate-models\/worker\.js$/, strict: true, GET: workerScript },
  { path: /^\/api\/translate-models\/([A-Za-z-]{2,20})\/([0-9a-f]{64})\/([A-Za-z0-9._-]{1,128})$/, strict: true, GET: file },
]);
