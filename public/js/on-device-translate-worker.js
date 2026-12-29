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

// The on-device translation worker (on-device-translate.ts starts it). A
// classic worker script on purpose: Firefox's Bergamot glue
// (/translate/bergamot-translator.js, MPL-2.0, kept verbatim) is a classic
// script loaded with importScripts. Everything sits inside one function so
// nothing leaks into the shared global scope TypeScript checks it in.
//
// Files come from this site (/translate-models/, content-addressed by hash)
// and are kept in the Cache API, so a reader downloads each one once; a
// browser without the Cache API (or with it full) simply downloads again.
// Model files are zstd: the browser's own DecompressionStream("zstd") unpacks
// them where it exists, otherwise the page does it with fzstd and hands the
// bytes back. Nothing here sends post text anywhere.
(() => {
                                                                                          
                                                                                                                                           
                                                                                                                                                                                           
  // Bergamot's embind surface: only what this file calls.
                                                                                                          
                                                            
                                    
                                                  
                                                                                         
                     
                                                                                                        
                                                                                                                                  
   
                    
                                                                          
                                                       
                                           
                                                             
                                                                                          
                                                                                        
                                                                     
   
                         
                                           
                                                                   
                                                      
                                                               
   

  const scope = globalThis                          ;
  const CACHE_NAME = "wempo-translate-models-v1";
  const ALIGN                                   = { model: 256, lex: 64, vocab: 64, srcvocab: 64, trgvocab: 64 };
  const INITIAL_MEMORY = 41943040;
  // Firefox keeps a few pairs loaded; so do we, dropping the oldest.
  const MAX_MODELS = 4;

  let engineReady                                                       = null;
  const models = new Map               ();
  const inflateWaits = new Map                                            ();
  let nextToken = 0;
  let queue                = Promise.resolve();

  async function openCache()                        {
    try {
      return await caches.open(CACHE_NAME);
    } catch {
      return null;
    }
  }

  async function sha256Hex(bytes                         )                  {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  // Only bytes whose sha256 matches the index are used or cached.
  async function cachedBytes(url        , hash        )                                   {
    const cache = await openCache();
    try {
      const hit = await cache?.match(url);
      if (hit) {
        const bytes = new Uint8Array(await hit.arrayBuffer());
        if ((await sha256Hex(bytes)) === hash) return bytes;
        // A stale or corrupted cache entry must never bypass the registry hash.
        await cache?.delete(url);
      }
    } catch {
      // A broken cache entry: discard it and download it again.
      try { await cache?.delete(url); } catch { /* cache is optional */ }
    }
    const response = await fetch(url, { credentials: "same-origin" });
    if (!response.ok) throw new Error("download");
    const bytes = new Uint8Array(await response.arrayBuffer());
    if ((await sha256Hex(bytes)) !== hash) throw new Error("hash");
    try {
      await cache?.put(url, new Response(bytes.slice()));
    } catch {
      // Full or blocked storage: it just downloads again next time.
    }
    return bytes;
  }

  // The page unpacks it (fzstd) when this browser has no zstd stream.
  function askPage(bytes                         )                      {
    return new Promise            ((resolve, reject) => {
      const token = ++nextToken;
      inflateWaits.set(token, (out) => (out ? resolve(out) : reject(new Error("inflate"))));
      const copy = bytes.slice();
      scope.postMessage({ kind: "inflate", token, bytes: copy.buffer }, [copy.buffer]);
    });
  }

  async function inflate(bytes                         )                      {
    let stream                            ;
    try {
      stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("zstd"                     ));
    } catch {
      return askPage(bytes);
    }
    try {
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch {
      return askPage(bytes);
    }
  }

  function startEngine(glue        , url        , hash        )                                                {
    engineReady ??= (async () => {
      const wasmBinary = await cachedBytes(url, hash);
      scope.importScripts(glue);
      const load = scope.loadBergamot;
      if (typeof load !== "function") throw new Error("engine");
      const engine = await new Promise        ((resolve, reject) => {
        const module = load({
          INITIAL_MEMORY,
          print: () => undefined,
          printErr: () => undefined,
          wasmBinary,
          onAbort: () => reject(new Error("engine")),
          // `module` is assigned by the time this runs one microtask later.
          onRuntimeInitialized: () => { void Promise.resolve().then(() => resolve(module)); },
        });
      });
      return { engine, service: new engine.BlockingService({ cacheSize: 0 }) };
    })();
    engineReady.catch(() => { engineReady = null; });
    return engineReady;
  }

  // Bergamot's model options, as Firefox passes them.
  function modelConfig(modelName        )         {
    const options                                  = {
      "beam-size": 1, normalize: "1.0", "word-penalty": 0, "max-length-break": 128, "mini-batch-words": 1024,
      workspace: 128, "max-length-factor": "2.0", "skip-cost": "true", "cpu-threads": 0, quiet: "true",
      "quiet-translation": "true", "gemm-precision": modelName.endsWith("intgemm8.bin") ? "int8shiftAll" : "int8shiftAlphaAll",
      alignment: "soft",
    };
    return "\n" + Object.entries(options).map(([key, value]) => "            " + key + ": " + value + "\n").join("") + "            ";
  }

  async function loadPair(engine        , pair         )                 {
    const loaded = models.get(pair.key);
    if (loaded) {
      models.delete(pair.key);
      models.set(pair.key, loaded);
      return loaded;
    }
    const memory                                = {};
    for (const [type, file] of Object.entries(pair.files)) {
      const bytes = await inflate(await cachedBytes(file.url, file.hash));
      const aligned = new engine.AlignedMemory(bytes.byteLength, ALIGN[type] ?? 64);
      aligned.getByteArrayView().set(bytes);
      memory[type] = aligned;
    }
    const vocabs = new engine.AlignedMemoryList();
    if (memory.vocab) vocabs.push_back(memory.vocab);
    else if (memory.srcvocab && memory.trgvocab) {
      vocabs.push_back(memory.srcvocab);
      vocabs.push_back(memory.trgvocab);
    }
    const modelFile = pair.files.model;
    if (!memory.model || !modelFile || vocabs.size() === 0) throw new Error("model");
    const model = new engine.TranslationModel(pair.src, pair.trg, modelConfig(modelFile.name), memory.model, memory.lex ?? null, vocabs, null);
    models.set(pair.key, model);
    while (models.size > MAX_MODELS) {
      const [oldest, old] = models.entries().next().value                   ;
      models.delete(oldest);
      old.delete();
    }
    return model;
  }

  function translateTexts(engine        , service         , chain                  , texts                   )           {
    const messages = new engine.VectorString();
    const options = new engine.VectorResponseOptions();
    for (const text of texts) {
      messages.push_back(text);
      options.push_back({ qualityScores: false, alignment: false, html: false });
    }
    const [first, second] = chain;
    if (!first) return [];
    const results = second
      ? service.translateViaPivoting(first, second, messages, options)
      : service.translate(first, messages, options);
    const out           = [];
    for (let index = 0; index < results.size(); index += 1) out.push(results.get(index).getTranslatedText());
    messages.delete();
    options.delete();
    results.delete();
    return out;
  }

  async function handle(job     )                {
    try {
      const { engine, service } = await startEngine(job.glue, job.engine, job.engineHash);
      const chain          = [];
      for (const pair of job.pairs) chain.push(await loadPair(engine, pair));
      scope.postMessage({ kind: "done", id: job.id, out: translateTexts(engine, service, chain, job.texts) });
    } catch (error) {
      scope.postMessage({ kind: "error", id: job.id, code: error instanceof Error ? error.message : "failed" });
    }
  }

  scope.onmessage = (event              ) => {
    const data = (event.data ?? {})                                                        ;
    if (data.kind === "inflated" && typeof data.token === "number") {
      const done = inflateWaits.get(data.token);
      inflateWaits.delete(data.token);
      done?.(data.bytes instanceof ArrayBuffer ? new Uint8Array(data.bytes) : null);
      return;
    }
    if (data.kind !== "translate") return;
    const job = event.data       ;
    // One job at a time: the engine is single-threaded anyway.
    queue = queue.then(() => handle(job));
  };
})();
