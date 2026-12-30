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

// The background script that translates posts in the reader's own browser
// (public/js/read/on-device.js starts it). Not a module on purpose: Firefox's
// script for its engine (bergamot-translator.js, unchanged) only loads with
// importScripts. It's served as /api/translate-models/worker.js, where it may
// compile WebAssembly; here on its own it can't.
//
// Every file is checked against its sha256 before it's used, and kept in this
// browser, so each one is downloaded once.
/* global loadBergamot */
"use strict";
(() => {
  const KEPT_FILES = "forum-translate-models";
  const ENGINE_SCRIPT = "/translate/bergamot-translator.js";
  const MEMORY_AT_START = 41_943_040;
  // How the engine wants each file placed in its memory.
  const ALIGNED_TO = { model: 256, lex: 64, vocab: 64, srcvocab: 64, trgvocab: 64 };
  // Like Firefox: a few stay loaded, and the one unused for longest goes.
  const MOST_MODELS = 4;

  // ---- Files

  async function sha256(bytes) {
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  // Private windows may have no storage; then it's downloaded every time.
  const openKept = () => caches.open(KEPT_FILES).catch(() => null);

  /** What's kept in this browser, if it's still the right file. */
  async function keptBytes(kept, { url, hash }) {
    try {
      const found = await kept.match(url);
      const bytes = found && new Uint8Array(await found.arrayBuffer());
      return bytes && await sha256(bytes) === hash ? bytes : null;
    } catch {
      return null;
    }
  }

  async function bytesOf(file) {
    const kept = await openKept();
    const known = kept && await keptBytes(kept, file);
    if (known) return known;
    const reply = await fetch(file.url);
    if (!reply.ok) throw new Error(`${file.name} answered ${reply.status}`);
    const bytes = new Uint8Array(await reply.arrayBuffer());
    if (await sha256(bytes) !== file.hash) throw new Error(`${file.name} isn't the file it should be`);
    // A full disk only means downloading it again next time.
    await kept?.put(file.url, new Response(bytes)).catch(() => {});
    return bytes;
  }

  // ---- Unpacking (zstd), with a library in browsers that can't do it by themselves

  function zstdStream() {
    try {
      return new DecompressionStream("zstd");
    } catch {
      return null;
    }
  }

  async function unpacked(bytes, unpacker) {
    const stream = zstdStream();
    if (!stream) return (await import(unpacker)).decompress(bytes);
    return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  }

  // ---- The engine and its models

  let engineStart = null;

  async function startEngine(file) {
    const wasmBinary = await bytesOf(file);
    if (typeof loadBergamot !== "function") importScripts(ENGINE_SCRIPT);
    const engine = await new Promise((resolve, reject) => {
      const started = loadBergamot({
        INITIAL_MEMORY: MEMORY_AT_START,
        print: () => {},
        printErr: () => {},
        wasmBinary,
        onAbort: () => reject(new Error("the engine didn't start")),
        // `started` has to be there first, even when this is called right away.
        onRuntimeInitialized: () => Promise.resolve().then(() => resolve(started)),
      });
    });
    return { engine, service: new engine.BlockingService({ cacheSize: 0 }) };
  }

  function engineReady(file) {
    engineStart ??= startEngine(file).catch((error) => {
      engineStart = null;
      throw error;
    });
    return engineStart;
  }

  // The options Firefox gives its models.
  const optionsFor = (modelName) => Object.entries({
    "beam-size": 1, normalize: "1.0", "word-penalty": 0, "max-length-break": 128, "mini-batch-words": 1024,
    workspace: 128, "max-length-factor": "2.0", "skip-cost": true, "cpu-threads": 0, quiet: true, "quiet-translation": true,
    "gemm-precision": modelName.endsWith("intgemm8.bin") ? "int8shiftAll" : "int8shiftAlphaAll", alignment: "soft",
  }).map(([name, value]) => `${name}: ${value}\n`).join("");

  const loaded = new Map();

  async function loadModel(engine, { src, trg, files }, unpacker) {
    const memory = new Map();
    for (const [type, file] of Object.entries(files)) {
      const bytes = await unpacked(await bytesOf(file), unpacker);
      const place = new engine.AlignedMemory(bytes.byteLength, ALIGNED_TO[type]);
      place.getByteArrayView().set(bytes);
      memory.set(type, place);
    }
    const vocabs = new engine.AlignedMemoryList();
    for (const vocab of memory.has("vocab") ? [memory.get("vocab")] : [memory.get("srcvocab"), memory.get("trgvocab")]) vocabs.push_back(vocab);
    return new engine.TranslationModel(src, trg, optionsFor(files.model.name), memory.get("model"), memory.get("lex") ?? null, vocabs, null);
  }

  async function modelFor(engine, wanted, unpacker) {
    const model = loaded.get(wanted.key) ?? await loadModel(engine, wanted, unpacker);
    // Back to the end of the line: the first one is the one to drop.
    loaded.delete(wanted.key);
    loaded.set(wanted.key, model);
    if (loaded.size > MOST_MODELS) {
      const [[oldest, old]] = loaded;
      loaded.delete(oldest);
      old.delete();
    }
    return model;
  }

  function translated({ engine, service }, models, texts) {
    const messages = new engine.VectorString();
    const options = new engine.VectorResponseOptions();
    for (const text of texts) {
      messages.push_back(text);
      options.push_back({ qualityScores: false, alignment: false, html: false });
    }
    const answers = models.length > 1 ? service.translateViaPivoting(...models, messages, options) : service.translate(...models, messages, options);
    const out = Array.from({ length: answers.size() }, (_, index) => answers.get(index).getTranslatedText());
    for (const used of [messages, options, answers]) used.delete();
    return out;
  }

  // ---- One post at a time

  async function work({ id, engine: file, models: wanted, unpacker, texts }) {
    try {
      const started = await engineReady(file);
      const models = [];
      for (const one of wanted) models.push(await modelFor(started.engine, one, unpacker));
      self.postMessage({ kind: "done", id, texts: translated(started, models, texts) });
    } catch (error) {
      self.postMessage({ kind: "failed", id, message: String(error?.message ?? error) });
    }
  }

  let line = Promise.resolve();
  self.addEventListener("message", ({ data }) => {
    line = line.then(() => work(data));
  });
})();
