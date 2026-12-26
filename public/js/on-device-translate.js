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

// On-device post translation (translation_on_device, off by default; owner
// OK 2026-12-26, development only). The reader's own browser translates a
// post with Firefox's translator (Bergamot, MPL-2.0) in a background worker
// (on-device-translate-worker.ts), so the post never leaves the device and
// there is no daily cap. The engine and models come from this site
// (/translate-models/, api/translate-models.ts) and the worker checks each
// file's sha256 from the index before it uses or caches it; most pairs go
// through English. post-translate.ts asks canTranslate() first and keeps the server
// translator for any pair that has no on-device model.
//
// What goes to the model is decided here, like the server's
// translationPieces (api/post-translations.ts): fenced code, inline code,
// link targets, bare URLs, @mentions, :shortcodes: and math stay byte for
// byte, and so do markdown line markers. One difference: a spoiler keeps
// only its own ||span|| (an unclosed || keeps the rest of its line) and the
// rest of that line is translated, because on the device nothing is sent
// anywhere (owner ask 2026-12-26). The server keeps the whole line.
import { api } from "./api.js";
import { siteSetting } from "./site-settings.js";

export const ON_DEVICE_WORKER_PATH = "/js/on-device-translate-worker.js";
export const BERGAMOT_GLUE_PATH = "/translate/bergamot-translator.js";
export const MODELS_BASE = "/translate-models/";
export const MODELS_INDEX_PATH = MODELS_BASE + "index.json";
// A phone shouldn't spend minutes on one post: past this many characters of
// prose the rest stays as written.
export const ON_DEVICE_MAX_CHARS = 20000;
const PIVOT = "en";

// ---- what goes to the model ------------------------------------------------

                                                                 

// Mirrors KEEP_INLINE in api/post-translations.ts (pinned by
// tests/on-device-translate.test.ts), with spoiler spans in front.
const KEEP_INLINE = new RegExp([
  "\\|\\|.*?\\|\\|", // a closed spoiler: only the span is kept
  "\\|\\|.*$", // an unclosed spoiler keeps the rest of the line
  "`[^`\\n]*`", // inline code
  "\\]\\([^)\\s]*\\)", // a link's target (its text is translated)
  "<?\\bhttps?:\\/\\/[^\\s<>]+>?", // bare URLs
  "@[A-Za-z0-9_]+", // @mentions
  ":[a-z0-9_+-]+:", // :shortcodes:
  "\\$\\$[^$]*\\$\\$|\\$[^$\\n]+\\$", // math
  "!?\\[", // the opening of a link or image
].join("|"), "g");
const LINE_MARKER = /^(\s*(?:>\s?)*(?:#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|\d{1,9}[.)]\s+)?)/;
const FENCE = /^\s*(```|~~~)/;
const HAS_LETTER = /\p{L}/u;

function pushProse(pieces               , text        )       {
  if (!text) return;
  const lead = text.match(/^\s*/)?.[0] ?? "";
  const trail = text.slice(lead.length).match(/\s*$/)?.[0] ?? "";
  const core = text.slice(lead.length, text.length - trail.length);
  if (lead) pieces.push({ text: lead, translate: false });
  if (core) pieces.push({ text: core, translate: HAS_LETTER.test(core) });
  if (trail) pieces.push({ text: trail, translate: false });
}

/** Splits a body into pieces; joining every piece's text gives the body back exactly. */
export function onDevicePieces(body         )                {
  const pieces                = [];
  const keep = (text        )       => { if (text) pieces.push({ text, translate: false }); };
  let fenced = false;
  String(body ?? "").split("\n").forEach((line, index) => {
    if (index > 0) keep("\n");
    if (FENCE.test(line)) {
      fenced = !fenced;
      keep(line);
      return;
    }
    if (fenced) {
      keep(line);
      return;
    }
    const marker = line.match(LINE_MARKER)?.[1] ?? "";
    keep(marker);
    const rest = line.slice(marker.length);
    let cursor = 0;
    for (const match of rest.matchAll(KEEP_INLINE)) {
      pushProse(pieces, rest.slice(cursor, match.index));
      keep(match[0]);
      cursor = match.index + match[0].length;
    }
    pushProse(pieces, rest.slice(cursor));
  });
  return pieces;
}

/** The pieces that go to the model, inside the per-post budget. */
export function piecesToTranslate(pieces                        , budget         = ON_DEVICE_MAX_CHARS)                {
  const out                = [];
  let left = budget;
  for (const piece of pieces) {
    if (!piece.translate) continue;
    if (piece.text.length > left) break;
    left -= piece.text.length;
    out.push(piece);
  }
  return out;
}

/** Puts the model's answers back in place; an empty answer keeps the original. */
export function joinPieces(pieces                        , sent                        , answers                   )         {
  const answerFor = new Map                     ();
  sent.forEach((piece, index) => {
    const answer = answers[index]?.trim();
    if (answer) answerFor.set(piece, answer);
  });
  return pieces.map((piece) => answerFor.get(piece) ?? piece.text).join("");
}

// ---- languages and pairs ---------------------------------------------------

const DEVICE_ALIASES                                   = Object.freeze({ no: "nb", iw: "he", fil: "tl", in: "id" });
const TRADITIONAL_CHINESE = /^zh[-_](?:hant|tw|hk|mo)\b/i;

/** A BCP 47 tag (pt-BR, zh-Hant, nb) -> Firefox's model code, or null. */
export function deviceLanguage(tag         )                {
  const raw = String(tag ?? "").trim();
  const base = raw.toLowerCase().split(/[-_]/)[0] ?? "";
  if (!/^[a-z]{2,3}$/.test(base)) return null;
  if (base === "zh") return TRADITIONAL_CHINESE.test(raw) ? "zh-Hant" : "zh-Hans";
  return DEVICE_ALIASES[base] ?? base;
}

                                                                                                  
                            
                       
                       
                                                      
 
                             
                                    
                                                      
 

/** The pair keys to run, in order: [] for the same language, one direct pair, two through English, or null. */
export function pairChain(from        , to        , pairs                                   )                  {
  if (from === to) return [];
  const has = (key        )          => Object.hasOwn(pairs, key);
  if (has(from + "-" + to)) return [from + "-" + to];
  if (from !== PIVOT && to !== PIVOT && has(from + "-" + PIVOT) && has(PIVOT + "-" + to)) {
    return [from + "-" + PIVOT, PIVOT + "-" + to];
  }
  return null;
}

const SHA256 = /^[0-9a-f]{64}$/;
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const isFile = (value         )                     => {
  const file = value                             ;
  return Boolean(file && typeof file.name === "string" && FILE_NAME.test(file.name)
    && typeof file.hash === "string" && SHA256.test(file.hash) && typeof file.size === "number");
};

/** Only well-formed pairs survive; the answer is outside data. */
export function readModelIndex(value         )                    {
  const data = value                                                ;
  if (!data || !isFile(data.engine) || !data.pairs || typeof data.pairs !== "object") return null;
  const pairs                            = {};
  for (const [key, pair] of Object.entries(data.pairs                           )) {
    const entry = pair                                                            ;
    if (!entry || typeof entry.src !== "string" || typeof entry.trg !== "string" || key !== entry.src + "-" + entry.trg) continue;
    const files = Object.entries((entry.files ?? {})                           ).filter(([, file]) => isFile(file));
    if (!files.some(([type]) => type === "model")) continue;
    pairs[key] = { src: entry.src, trg: entry.trg, files: Object.fromEntries(files)                              };
  }
  return { engine: data.engine, pairs };
}

export const engineUrl = (engine           )         => MODELS_BASE + "engine/" + engine.hash + "/" + engine.name;
export const modelFileUrl = (pair        , file           )         => MODELS_BASE + pair + "/" + file.hash + "/" + file.name;

/** Is on-device translation switched on for this forum? */
export const onDeviceSettingOn = (doc           )          => siteSetting("translation_on_device", doc) === true;

// ---- the worker ------------------------------------------------------------

/** The part of a Worker this module uses (tests pass a fake). */
                             
                                                                 
                                                    
                                                
 

                                     
                                                                  
                                                           
                                                                       
                                                                            
 

                                  
                                               
                                
                            
                                                                                    
                                                       
 

const defaultWorker = ()             => new Worker(ON_DEVICE_WORKER_PATH);
const defaultInflate = async (bytes            )                      =>
  (await import("./vendor/fzstd.mjs")).decompress(bytes);

                                                                                      

export function createOnDeviceTranslator({
  request = api, makeWorker = defaultWorker, settingOn = () => onDeviceSettingOn(), inflate = defaultInflate,
}                  = {})                     {
  let index                                    = null;
  let worker                    = null;
  let nextId = 0;
  const pending = new Map                 ();

  const loadIndex = ()                             => {
    index ??= request(MODELS_INDEX_PATH).then(readModelIndex, () => null);
    return index;
  };

  const failAll = (error       )       => {
    for (const job of pending.values()) job.reject(error);
    pending.clear();
    worker = null;
  };

  const onMessage = (event              )       => {
    const data = (event.data ?? {})                                                                                                     ;
    if (data.kind === "inflate" && data.bytes instanceof ArrayBuffer) {
      const token = data.token;
      void inflate(new Uint8Array(data.bytes)).then(
        (bytes) => worker?.postMessage({ kind: "inflated", token, bytes: bytes.buffer }, [bytes.buffer               ]),
        () => worker?.postMessage({ kind: "inflated", token }),
      );
      return;
    }
    const job = typeof data.id === "number" ? pending.get(data.id) : undefined;
    if (!job) return;
    pending.delete(data.id          );
    if (data.kind === "done" && Array.isArray(data.out)) job.resolve(data.out.map((text) => String(text ?? "")));
    else job.reject(new Error("on-device:" + String(data.code ?? "failed")));
  };

  const ensureWorker = ()             => {
    if (worker) return worker;
    const created = makeWorker();
    created.onmessage = onMessage;
    created.onerror = () => failAll(new Error("on-device:worker"));
    worker = created;
    return created;
  };

  const run = (job                         )                    => new Promise          ((resolve, reject) => {
    const id = ++nextId;
    pending.set(id, { resolve, reject });
    try {
      ensureWorker().postMessage({ ...job, kind: "translate", id });
    } catch (error) {
      pending.delete(id);
      reject(error instanceof Error ? error : new Error("on-device:worker"));
    }
  });

  return {
    async canTranslate(from, to) {
      try {
        if (!settingOn() || (typeof Worker === "undefined" && makeWorker === defaultWorker)) return false;
        const found = await loadIndex();
        const chain = found ? pairChain(from, to, found.pairs) : null;
        return Boolean(chain && chain.length);
      } catch {
        return false;
      }
    },
    async translate(body, from, to) {
      const found = await loadIndex();
      const chain = found ? pairChain(from, to, found.pairs) : null;
      if (!found?.engine || !chain?.length) return null;
      const pieces = onDevicePieces(body);
      const sent = piecesToTranslate(pieces);
      if (!sent.length) return null;
      const pairs = chain.map((key) => {
        const pair = found.pairs[key]             ;
        return {
          key,
          src: pair.src,
          trg: pair.trg,
          files: Object.fromEntries(Object.entries(pair.files).map(([type, file]) => [type, { url: modelFileUrl(key, file), name: file.name, hash: file.hash }])),
        };
      });
      const out = await run({ glue: BERGAMOT_GLUE_PATH, engine: engineUrl(found.engine), engineHash: found.engine.hash, pairs, texts: sent.map((piece) => piece.text) });
      return joinPieces(pieces, sent, out);
    },
  };
}

/** The page's one translator (one worker, models kept loaded between posts). */
export const onDeviceTranslator                     = createOnDeviceTranslator();
