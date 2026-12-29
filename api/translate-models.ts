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

// On-device translation files (owner OK 2026-12-26, off by default behind the
// translation_on_device site setting). The reader's browser runs Firefox's
// own translator (Bergamot, MPL-2.0) and needs its engine and language
// models; this module serves them same-origin, so no reader device ever
// contacts Mozilla:
//   GET /translate-models/index.json
//   GET /translate-models/engine/<sha256>/bergamot-translator.wasm
//   GET /translate-models/<src>-<trg>/<sha256>/<file name>
// The list comes from Firefox's Remote Settings registry
// (translations-models-v2 and translations-wasm collections), is cached in
// R2 for a UTC day, and only files that list names are ever served. A file
// R2 doesn't have yet is fetched from Mozilla's attachment CDN once and
// stored in the MEDIA bucket under translate-models/ (nothing else in the
// bucket is read or written). R2 itself checks the sha256 the registry
// gives (put's sha256 option) and refuses a mismatch, so a corrupted or
// swapped file never reaches a reader. Where there is no MEDIA binding (the
// live site has none), files stream straight from Mozilla's CDN without
// being stored, held to their exact registry size; the browser checks every
// file's sha256 (it is in the URL) before it uses or caches it, on both
// paths, so a bad file is never used. Bodies stream end to end: nothing is
// buffered or decompressed here (model files stay zstd; the browser
// unpacks them), which keeps every request inside the Free plan. URLs
// carry the content hash, so the files can be cached forever.
import { HttpError, rateLimit, securityHeaders } from "./core/http.ts";
import { moduleGate } from "./core/modules.ts";
import { getSetting } from "./core/site-settings.ts";

export const ON_DEVICE_SETTING = "translation_on_device";
export const MODELS_PATH_PREFIX = "/translate-models/";
export const MODELS_R2_PREFIX = "translate-models/";
export const REGISTRY_MODELS_URL =
  "https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-models-v2/records";
export const REGISTRY_WASM_URL =
  "https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/translations-wasm/records";
export const ATTACHMENTS_BASE = "https://firefox-settings-attachments.cdn.mozilla.net/";
// The engine must match the JavaScript glue the forum ships
// (public/translate/bergamot-translator.js, BERGAMOT_VERSION_FULL
// "v0.6.0+eea6e5a8"), so it is pinned by release AND by hash: a new engine
// from Mozilla is ignored until someone updates both together.
export const ENGINE_NAME = "bergamot-translator";
export const ENGINE_RELEASE = "v0.6.0";
export const ENGINE_SHA256 = "a3a89d9ad0a4ed8f27bf3e403701b23f5709816f6376438503f2fa5b0182c2dc";
export const ENGINE_FILE = "bergamot-translator.wasm";
// Records meant for every desktop and mobile browser; the Android-only and
// Nightly-only variants are skipped.
const ACCEPTED_FILTERS = new Set(["", "env.appinfo.OS != 'Android'"]);
const FILE_TYPES = new Set(["model", "lex", "vocab", "srcvocab", "trgvocab"]);
const LANGUAGE = /^[a-z]{2,3}(?:-[A-Z][a-z]{3})?$/;
const SHA256 = /^[0-9a-f]{64}$/;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const LOCATION = /^[A-Za-z0-9][A-Za-z0-9/._-]{0,255}$/;
const DAY_SECONDS = 86400;
export const IMMUTABLE_CACHE = "public, max-age=31536000, immutable";
const INDEX_CACHE = "public, max-age=3600";

export interface ModelFile {
  readonly name: string;
  readonly size: number;
  readonly hash: string;
  readonly location: string;
}
export interface ModelPair {
  readonly src: string;
  readonly trg: string;
  readonly version: string;
  readonly files: Readonly<Record<string, ModelFile>>;
}
export interface ModelIndex {
  readonly engine: ModelFile | null;
  readonly pairs: Readonly<Record<string, ModelPair>>;
}

const text = (value: unknown): string => (typeof value === "string" ? value : "");
const field = (value: unknown, key: string): unknown =>
  (value && typeof value === "object" ? Reflect.get(value, key) : undefined);

// "3.1" -> [3, 1]; an alpha ("3.0a1") is never picked.
const versionParts = (version: string): number[] | null =>
  (/^[0-9]{1,4}(?:\.[0-9]{1,4}){0,3}$/.test(version) ? version.split(".").map(Number) : null);
function newer(a: readonly number[], b: readonly number[]): boolean {
  for (let index = 0; index < Math.max(a.length, b.length); index += 1) {
    const diff = (a[index] ?? 0) - (b[index] ?? 0);
    if (diff) return diff > 0;
  }
  return false;
}

// One registry attachment -> a file we may serve, or null when any part of
// it looks wrong (the registry is outside data).
function readFile(record: unknown, name: string): ModelFile | null {
  const attachment = field(record, "attachment");
  const hash = text(field(attachment, "hash"));
  const size = field(attachment, "size");
  const location = text(field(attachment, "location"));
  if (!FILE_NAME.test(name) || !SHA256.test(hash) || !LOCATION.test(location) || location.includes("..")) return null;
  if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 1) return null;
  return { name, size, hash, location };
}

// The newest non-alpha version per language pair, with one file per type.
export function buildModelPairs(records: readonly unknown[]): Record<string, ModelPair> {
  const best = new Map<string, { src: string; trg: string; version: string; parts: number[]; files: Record<string, ModelFile> }>();
  for (const record of records) {
    const src = text(field(record, "sourceLanguage"));
    const trg = text(field(record, "targetLanguage"));
    const version = text(field(record, "version"));
    const type = text(field(record, "fileType"));
    const parts = versionParts(version);
    if (!LANGUAGE.test(src) || !LANGUAGE.test(trg) || src === trg || !parts || !FILE_TYPES.has(type)) continue;
    if (!ACCEPTED_FILTERS.has(text(field(record, "filter_expression")))) continue;
    const file = readFile(record, text(field(record, "name")));
    if (!file) continue;
    const key = src + "-" + trg;
    const current = best.get(key);
    if (!current || newer(parts, current.parts)) best.set(key, { src, trg, version, parts, files: { [type]: file } });
    else if (current.version === version && !current.files[type]) current.files[type] = file;
  }
  const pairs: Record<string, ModelPair> = {};
  for (const [key, { src, trg, version, files }] of best) {
    const vocabs = files.vocab || (files.srcvocab && files.trgvocab);
    if (!files.model || !vocabs) continue;
    pairs[key] = { src, trg, version, files };
  }
  return pairs;
}

// The engine record that matches the shipped glue, by release and hash.
export function pickEngine(records: readonly unknown[]): ModelFile | null {
  for (const record of records) {
    if (text(field(record, "name")) !== ENGINE_NAME || text(field(record, "release")) !== ENGINE_RELEASE) continue;
    const file = readFile(record, ENGINE_FILE);
    if (file && file.hash === ENGINE_SHA256) return file;
  }
  return null;
}

// What the browser sees: no CDN locations, just names, sizes and hashes.
export function publicIndex(index: ModelIndex): unknown {
  const strip = (file: ModelFile) => ({ name: file.name, size: file.size, hash: file.hash });
  return {
    engine: index.engine ? strip(index.engine) : null,
    pairs: Object.fromEntries(Object.entries(index.pairs).map(([key, pair]) => [key, {
      src: pair.src, trg: pair.trg, version: pair.version,
      files: Object.fromEntries(Object.entries(pair.files).map(([type, file]) => [type, strip(file)])),
    }])),
  };
}

type MediaEnv = Env & { MEDIA: R2Bucket };
const hasMedia = (env: Env): env is MediaEnv => Boolean(env.MEDIA && typeof env.MEDIA.get === "function");

async function registryRecords(url: string): Promise<unknown[]> {
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new HttpError(502, "the translation file list isn't reachable right now. try again later!");
  const data = field(await response.json(), "data");
  return Array.isArray(data) ? data : [];
}

// One index per UTC day: this isolate's copy, then R2's, then the registry.
// Each day gets a new R2 key, so no stored object is ever overwritten.
let memoryIndex: { day: number; index: ModelIndex } | null = null;
export function forgetModelIndex(): void {
  memoryIndex = null;
}

export async function modelIndex(env: Env, now: number = Date.now() / 1000): Promise<ModelIndex> {
  const day = Math.floor(now / DAY_SECONDS);
  if (memoryIndex?.day === day) return memoryIndex.index;
  const key = MODELS_R2_PREFIX + "index/" + day + ".json";
  const media = hasMedia(env) ? env.MEDIA : null;
  const stored = media ? await media.get(key) : null;
  let index: ModelIndex | null = null;
  if (stored) {
    try {
      index = await stored.json<ModelIndex>();
    } catch {
      index = null;
    }
  }
  if (!index) {
    const [models, wasm] = await Promise.all([registryRecords(REGISTRY_MODELS_URL), registryRecords(REGISTRY_WASM_URL)]);
    index = { engine: pickEngine(wasm), pairs: buildModelPairs(models) };
    await media?.put(key, JSON.stringify(index), { httpMetadata: { contentType: "application/json" } });
  }
  memoryIndex = { day, index };
  return index;
}

// The file a path names, or null. Every segment must match the index exactly.
export function fileForPath(index: ModelIndex, path: string): { file: ModelFile; type: string } | null {
  const parts = path.slice(MODELS_PATH_PREFIX.length).split("/");
  if (parts.length !== 3) return null;
  const [group = "", hash = "", name = ""] = parts;
  if (!SHA256.test(hash) || !FILE_NAME.test(name)) return null;
  if (group === "engine") {
    const engine = index.engine;
    return engine && engine.hash === hash && engine.name === name ? { file: engine, type: "application/wasm" } : null;
  }
  const pair = Object.hasOwn(index.pairs, group) ? index.pairs[group] : undefined;
  const file = pair ? Object.values(pair.files).find((entry) => entry.hash === hash && entry.name === name) : undefined;
  return file ? { file, type: "application/zstd" } : null;
}

function fileHeaders(type: string, size: number): Headers {
  const headers = securityHeaders();
  headers.set("Content-Type", type);
  headers.set("Content-Length", String(size));
  headers.set("Cache-Control", IMMUTABLE_CACHE);
  return headers;
}

// Mozilla's copy, streamed and held to exactly the registry's size
// (Workers' FixedLengthStream errors the stream on any other length).
async function upstreamBody(file: ModelFile): Promise<ReadableStream> {
  const upstream = await fetch(ATTACHMENTS_BASE + file.location);
  if (!upstream.ok || !upstream.body) {
    await upstream.body?.cancel();
    throw new HttpError(502, "that translation file isn't reachable right now. try again later!");
  }
  return typeof FixedLengthStream === "function"
    ? upstream.body.pipeThrough(new FixedLengthStream(file.size)) : upstream.body;
}

// R2 first; on a miss, Mozilla's CDN once, verified by R2 before it is kept.
async function storedFile(env: MediaEnv, file: ModelFile, type: string): Promise<ReadableStream> {
  const key = MODELS_R2_PREFIX + "files/" + file.hash;
  const hit = await env.MEDIA.get(key);
  if (hit) return hit.body;
  const body = await upstreamBody(file);
  try {
    await env.MEDIA.put(key, body, { sha256: file.hash, httpMetadata: { contentType: type } });
  } catch (error) {
    console.error("translate-models: refused a download that didn't match its hash", file.name, error);
    throw new HttpError(502, "that translation file didn't check out. try again later!");
  }
  const stored = await env.MEDIA.get(key);
  if (!stored) throw new HttpError(502, "that translation file isn't reachable right now. try again later!");
  return stored.body;
}

const notFound = () => new HttpError(404, "not found");

export async function handleTranslateModelRoutes(request: Request, env: Env, path: string): Promise<Response | null> {
  if (!path.startsWith(MODELS_PATH_PREFIX)) return null;
  if (request.method !== "GET") throw new HttpError(405, "that method isn't supported.");
  await moduleGate(env, "translate", request);
  if ((await getSetting(env, ON_DEVICE_SETTING, request)) !== true) throw notFound();
  await rateLimit(request, env, "read", "translate-models");
  const index = await modelIndex(env);
  if (path === MODELS_PATH_PREFIX + "index.json") {
    const headers = securityHeaders();
    headers.set("Content-Type", "application/json; charset=utf-8");
    headers.set("Cache-Control", INDEX_CACHE);
    return new Response(JSON.stringify(publicIndex(index)), { headers });
  }
  const found = fileForPath(index, path);
  if (!found) throw notFound();
  // No MEDIA binding (the live site): straight from Mozilla, not stored.
  const body = hasMedia(env) ? await storedFile(env, found.file, found.type) : await upstreamBody(found.file);
  return new Response(body, { headers: fileHeaders(found.type, found.file.size) });
}
