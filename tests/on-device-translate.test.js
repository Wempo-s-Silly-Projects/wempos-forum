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

// Posts translated in the reader's own browser: the files the forum hands out
// for it, what goes to the model, and the background script. Firefox's real
// engine needs a browser and 25 MB of models, so a stand-in does its part here.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { beforeEach, mock, test } from "node:test";
import vm from "node:vm";
import { ATTACHMENTS, ENGINES_LIST, ENGINE_SHA256, MODELS_LIST, engineFile, forgetList, modelPairs } from "../api/translate-models.js";
import { deviceLanguage, modelsBetween } from "../public/js/read/on-device.js";
import { piecesOf } from "../public/js/shared/translate-pieces.js";
import { forum } from "./helpers/forum.js";

const read = (path) => readFileSync(new URL(`../public/${path}`, import.meta.url), "utf8");
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const proseIn = (body) => piecesOf(body, { onDevice: true }).filter(({ prose }) => prose).map(({ text }) => text);

const record = (fileType, version = "3.0", { from = "es", to = "en", text = `${from}${to}${fileType}${version}`, ...more } = {}) => ({
  sourceLanguage: from, targetLanguage: to, fileType, version, name: `${fileType}.bin`, filter_expression: "",
  attachment: { hash: sha256(text), size: text.length, location: `models/${from}${to}/${fileType}-${version}` }, ...more,
});
const ENGINE = { name: "bergamot-translator", attachment: { hash: ENGINE_SHA256, size: 9, location: "wasm/engine" } };

// ---- what goes to the model

test("the pieces are the post again, and a spoiler is the only part of its line left alone", () => {
  for (const body of ["", "  hola  ", "a ||b|| c ||d", "~~~\n||x||\n~~~", "# Título\n> cita ||no|| sí\n\n1. uno"]) {
    assert.equal(piecesOf(body, { onDevice: true }).map(({ text }) => text).join(""), body);
  }
  assert.deepEqual(proseIn("ojo: ||muere el jefe|| pero vale la pena"), ["ojo:", "pero vale la pena"]);
  assert.deepEqual(proseIn("antes ||secreto sin cerrar\ndespués"), ["antes", "después"]);
  assert.deepEqual(proseIn("mira `git log` @ann :tada: https://a.test/b [guía](https://x.test) $x^2$"), ["mira", "guía"]);
});

test("a wall of half links doesn't keep the splitter busy", () => {
  const body = "](".repeat(20_000);
  const start = performance.now();
  assert.equal(piecesOf(body).map(({ text }) => text).join(""), body);
  assert.ok(performance.now() - start < 500, "it used to take over a second");
});

test("languages go by Firefox's codes, straight there or through English", () => {
  assert.deepEqual(["es-MX", "zh-TW", "zh-Hant", "zh", "zh-Hans", "no", "fil"].map(deviceLanguage), ["es", "zh-Hant", "zh-Hant", "zh-Hans", "zh-Hans", "nb", "tl"]);
  const pairs = { "es-en": 1, "en-ja": 1, "de-fr": 1 };
  assert.deepEqual(modelsBetween("es", "en", pairs), ["es-en"]);
  assert.deepEqual(modelsBetween("de", "fr", pairs), ["de-fr"]);
  assert.deepEqual(modelsBetween("es", "ja", pairs), ["es-en", "en-ja"]);
  assert.equal(modelsBetween("ja", "es", pairs), null);
  assert.equal(modelsBetween("toString", "en", pairs), null);
});

// ---- the list

test("the newest finished and complete model of each pair is picked, and odd records are dropped", () => {
  const pairs = modelPairs([
    record("model", "3.0"), record("vocab", "3.0"), record("model", "3.10"), record("vocab", "3.10"), record("model", "3.9"), record("vocab", "3.9"),
    record("model", "4.0a1"), record("lex", "5.0", { filter_expression: "env.appinfo.OS == 'Android'" }),
    record("model", "1.0", { to: "fr" }), // no vocab
    record("model", "1.0", { from: "../x" }), record("vocab", "9.0", { name: "../../etc" }),
    record("model", "9.0", { attachment: { hash: sha256("x"), size: 1, location: "a/../b" } }), record("model", "9.0", { attachment: undefined }), null,
  ]);
  assert.deepEqual(Object.keys(pairs), ["es-en"]);
  assert.equal(pairs["es-en"].version, "3.10");
  assert.deepEqual(Object.keys(pairs["es-en"].files), ["model", "vocab"]);
  assert.equal(engineFile([ENGINE]).name, "bergamot-translator.wasm");
  assert.equal(engineFile([record("model")]), null, "another engine doesn't fit our script");
});

test("Firefox's script is the one the engine goes with", () => {
  assert.equal(sha256(read("translate/bergamot-translator.js")), "faff1ef6285b0d26f01787776fd49299dfb756ecb9688aa990c250e66797b47d");
});

// ---- the routes

let f;
let fetched;
const MODEL = "esenmodel3.0";
const modelPath = `translate-models/es-en/${sha256(MODEL)}/model.bin`;
beforeEach(async () => {
  f = await forum();
  f.env.AI = { run: async () => assert.fail("the forum's AI was asked") };
  forgetList();
  fetched = [];
  mock.method(globalThis, "fetch", async (address) => {
    fetched.push(String(address));
    if (address === MODELS_LIST) return Response.json({ data: [record("model"), record("vocab")] });
    if (address === ENGINES_LIST) return Response.json({ data: [ENGINE] });
    return address === `${ATTACHMENTS}models/esen/model-3.0` ? new Response(MODEL) : new Response("no", { status: 404 });
  });
  f.env.ASSETS = { fetch: async (request) => new Response(new URL(request.url).pathname) };
});

/** A bucket that checks sha256 like R2 does. */
function bucket() {
  const kept = new Map();
  return {
    kept,
    get: async (key) => (kept.has(key) ? { body: new Response(kept.get(key)).body, json: async () => JSON.parse(kept.get(key)) } : null),
    put: async (key, body, options) => {
      const text = await new Response(body).text();
      if (options.sha256 && options.sha256 !== sha256(text)) throw new Error("checksum");
      kept.set(key, text);
    },
  };
}

test("off by default: nothing is there, and Mozilla isn't asked", async () => {
  for (const path of ["translate-models/index", "translate-models/worker.js", modelPath]) assert.equal((await f.guest(path)).status, 404, path);
  f.setting("setting.translation_on_device", true);
  f.run("INSERT INTO instance_modules (id, enabled, updated_at) VALUES ('translate', 0, 1)");
  assert.equal((await f.guest("translate-models/index")).status, 404);
  assert.deepEqual(fetched, []);
});

test("without a bucket the files stream through, and only files on the list", async () => {
  f.setting("setting.translation_on_device", true);
  const { status, body } = await f.guest("translate-models/index");
  assert.equal(status, 200);
  assert.deepEqual(body.engine, { name: "bergamot-translator.wasm", hash: ENGINE_SHA256 });
  assert.deepEqual(body.pairs["es-en"].files.model, { name: "model.bin", hash: sha256(MODEL) });
  const file = await f.guest(modelPath);
  assert.equal(new TextDecoder().decode(file.body), MODEL);
  assert.match(file.headers.get("Cache-Control"), /immutable/);
  const count = fetched.length;
  for (const path of [modelPath.replace("model.bin", "other.bin"), modelPath.replace("es-en", "constructor"), `translate-models/engine/${sha256(MODEL)}/model.bin`]) {
    assert.equal((await f.guest(path)).status, 404, path);
  }
  assert.equal(fetched.length, count);
  assert.equal((await f.guest(`translate-models/es-en/${sha256("esenvocab3.0")}/vocab.bin`)).status, 502, "Mozilla doesn't have it");
});

test("with a bucket each file is fetched once, and a wrong one is never kept", async () => {
  f.setting("setting.translation_on_device", true);
  f.env.MEDIA = bucket();
  for (let time = 0; time < 2; time += 1) assert.equal(new TextDecoder().decode((await f.guest(modelPath)).body), MODEL);
  forgetList();
  await f.guest(modelPath);
  assert.equal(fetched.length, 3, "two lists and one file");
  f.env.MEDIA = bucket();
  forgetList();
  const real = globalThis.fetch;
  mock.method(globalThis, "fetch", async (address) => (String(address).startsWith(ATTACHMENTS) ? new Response("esenmodelBAD") : real(address)));
  mock.method(console, "error", () => {});
  assert.equal((await f.guest(modelPath)).status, 502);
  assert.deepEqual([...f.env.MEDIA.kept.keys()].filter((key) => key.includes("files/")), []);
});

test("only the background script may compile WebAssembly", async () => {
  f.setting("setting.translation_on_device", true);
  const script = await f.guest("translate-models/worker.js");
  assert.equal(new TextDecoder().decode(script.body), "/translate/worker.js");
  assert.match(script.headers.get("Content-Security-Policy"), /script-src 'self' 'wasm-unsafe-eval';/);
  assert.match(script.headers.get("Content-Type"), /^text\/javascript/);
  assert.doesNotMatch((await f.guest("translate-models/index")).headers.get("Content-Security-Policy"), /wasm/);
});

// ---- the background script

/** Runs it with a stand-in engine; `files` is what each address answers. */
function background(files) {
  const heard = [];
  const answers = [];
  const list = (items = []) => ({ push_back: (item) => items.push(item), size: () => items.length, get: (index) => items[index], delete: () => {}, items });
  const downloads = [];
  const self = { addEventListener: (_, listener) => heard.push(listener), postMessage: (message) => answers.push(message) };
  const context = vm.createContext({
    self, crypto, Uint8Array, Response, Blob,
    // The stand-in models aren't packed.
    DecompressionStream: function Stream() { return new TransformStream(); },
    caches: { open: async () => { throw new Error("private window"); } },
    fetch: async (url) => {
      downloads.push(url);
      return new Response(files[url]);
    },
    importScripts: () => {
      context.loadBergamot = (options) => {
        const engine = {
          BlockingService: class {
            translate(model, texts) { return list(texts.items.map((text) => ({ getTranslatedText: () => `${model.name}(${text})` }))); }
            translateViaPivoting(one, two, texts) { return list(texts.items.map((text) => ({ getTranslatedText: () => `${two.name}(${one.name}(${text}))` }))); }
          },
          AlignedMemory: class { constructor(size) { this.bytes = new Uint8Array(size); } getByteArrayView() { return this.bytes; } },
          AlignedMemoryList: list, VectorString: list, VectorResponseOptions: list,
          TranslationModel: class { constructor(src, trg) { this.name = `${src}-${trg}`; } delete() {} },
        };
        for (const name of ["AlignedMemoryList", "VectorString", "VectorResponseOptions"]) engine[name] = function List() { return list(); };
        options.onRuntimeInitialized();
        return engine;
      };
    },
  });
  vm.runInContext(read("translate/worker.js"), context);
  const say = (data) => heard.forEach((listener) => listener({ data }));
  const answer = async (kind) => {
    for (let tries = 0; tries < 200; tries += 1) {
      const index = answers.findIndex((message) => message.kind === kind);
      if (index >= 0) return answers.splice(index, 1)[0];
      await new Promise((done) => { setTimeout(done, 5); });
    }
    throw new Error(`no "${kind}": ${JSON.stringify(answers)}`);
  };
  return { say, answer, downloads };
}
const fileAt = (url, text) => ({ name: url, url, hash: sha256(text) });
const wanted = (src, trg) => ({ key: `${src}-${trg}`, src, trg, files: { model: fileAt("/model", "M"), vocab: fileAt("/vocab", "V") } });

test("the script checks its files, goes through English, and reuses a loaded model", async () => {
  const { say, answer, downloads } = background({ "/engine": "E", "/model": "M", "/vocab": "V" });
  const work = { engine: fileAt("/engine", "E") };
  say({ ...work, id: 1, models: [wanted("es", "en"), wanted("en", "ja")], texts: ["hola", "ya"] });
  assert.deepEqual([...(await answer("done")).texts], ["en-ja(es-en(hola))", "en-ja(es-en(ya))"]);
  assert.equal(downloads.length, 5);
  say({ ...work, id: 2, models: [wanted("es", "en")], texts: ["otra"] });
  assert.deepEqual([...(await answer("done")).texts], ["es-en(otra)"]);
  assert.equal(downloads.length, 5);
});

test("a file that isn't what the list says is never used, and a later try starts over", async () => {
  const files = { "/engine": "EVIL", "/model": "M", "/vocab": "V" };
  const { say, answer } = background(files);
  const work = { id: 1, engine: fileAt("/engine", "E"), models: [wanted("es", "en")], texts: ["hola"] };
  say(work);
  assert.match((await answer("failed")).message, /isn't the file/);
  files["/engine"] = "E";
  say({ ...work, id: 2 });
  assert.deepEqual([...(await answer("done")).texts], ["es-en(hola)"]);
});

test("Mozilla's list out of reach is a 502, also when nothing answers at all", async () => {
  f.setting("setting.translation_on_device", true);
  mock.method(globalThis, "fetch", async () => { throw new TypeError("no network"); });
  assert.equal((await f.guest("translate-models/index")).status, 502);
});
