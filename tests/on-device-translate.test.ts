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

// On-device post translation (translation_on_device, off by default; owner OK
// 2026-12-26, development only): the keep-spans splitter, pair and pivot
// choice, the worker protocol (with a fake worker), the post-translate
// branch, the same-origin model route (fake R2, stubbed registry) and the
// CSP switch.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { makeAssets, makeEnv } from "./helpers/d1.ts";
import { call } from "./helpers/seed.ts";
import { makeFakeDocument, findByClass, toDom, type FakeNode } from "./helpers/fake-dom.ts";
import {
  BERGAMOT_GLUE_PATH, ON_DEVICE_WORKER_PATH, createOnDeviceTranslator, deviceLanguage, joinPieces, onDevicePieces,
  pairChain, piecesToTranslate, readModelIndex, type OnDeviceTranslator, type WorkerLike,
} from "#client/on-device-translate.js";
import { applyTranslation, attachAutoTranslate, translatePost } from "#client/post-translate.js";
import { t } from "#client/i18n.js";
import { PUBLIC_SETTING_DEFAULTS } from "#client/site-settings.js";
import { translationPieces } from "../api/post-translations.ts";
import { ON_DEVICE_WORKER_PATH as SERVER_WORKER_PATH, forumDocumentSecurityHeaders, withWasmCompile } from "../api/core/http.ts";
import { settingByKey } from "../api/core/site-settings.ts";
import {
  ATTACHMENTS_BASE, ENGINE_SHA256, IMMUTABLE_CACHE, REGISTRY_MODELS_URL, REGISTRY_WASM_URL, buildModelPairs,
  fileForPath, forgetModelIndex, pickEngine, type ModelIndex,
} from "../api/translate-models.ts";

const need = <T>(value: T | null | undefined, what = "value"): T => value ?? assert.fail(what);
const tick = () => new Promise((resolve) => setTimeout(resolve, 5));
const sha256 = (bytes: Uint8Array | string) => createHash("sha256").update(bytes).digest("hex");
const CSP = "Content-Security-Policy";

// ---- the splitter ----------------------------------------------------------

const said = (body: string) => onDevicePieces(body).filter((piece) => piece.translate).map((piece) => piece.text);
const kept = (body: string) => onDevicePieces(body).filter((piece) => !piece.translate).map((piece) => piece.text);

test("splitter: joining the pieces gives the body back exactly", () => {
  for (const body of [
    "", "Hola", "  leading and trailing  ", "# Title\n\n- one\n- [x] two\n> quote **bold**",
    "```js\nconst x = 1; // hola\n```\nafter", "a ||b|| c ||d", "~~~\n||x||\n~~~", "1. uno\n2) dos\n\n\n",
  ]) {
    assert.equal(onDevicePieces(body).map((piece) => piece.text).join(""), body);
  }
});

test("splitter: code, links, URLs, mentions, shortcodes and math never go to the model", () => {
  const body = "Mira `git log` y [la guía](https://x.dev/a) o https://wempos-forum.com/b @Wempo :tada: $x^2$ $$y$$";
  const out = said(body).join(" ");
  for (const span of ["`git log`", "](https://x.dev/a)", "https://wempos-forum.com/b", "@Wempo", ":tada:", "$x^2$", "$$y$$"]) {
    assert.ok(kept(body).includes(span), span + " is kept");
    assert.ok(!out.includes(span), span + " is not sent");
  }
  assert.ok(said(body).includes("la guía"), "a link's text is translated");
  assert.deepEqual(said("```\nhola mundo\n```"), [], "fenced code stays");
  assert.deepEqual(said("## Hola\n- [ ] tarea"), ["Hola", "tarea"], "markers stay, the text after them goes");
});

test("splitter: only the ||spoiler|| span is kept, the rest of its line is translated", () => {
  const body = "Ojo, spoiler: ||el jefe tiene una segunda fase|| pero vale la pena";
  assert.deepEqual(said(body), ["Ojo, spoiler:", "pero vale la pena"]);
  assert.ok(kept(body).includes("||el jefe tiene una segunda fase||"));
  assert.ok(!said(body).join(" ").includes("jefe"), "the spoiler never reaches the model");
});

test("splitter: an unclosed || keeps the rest of its line, and the next line is normal again", () => {
  const body = "Antes ||secreto sin cerrar y más\nDespués de todo";
  assert.deepEqual(said(body), ["Antes", "Después de todo"]);
  assert.ok(kept(body).includes("||secreto sin cerrar y más"));
  assert.deepEqual(said("a ||uno|| b ||dos|| c ||tres"), ["a", "b", "c"]);
});

test("splitter: lines without a spoiler split exactly like the server's translationPieces", () => {
  for (const body of [
    "Hola @Wempo, mira https://a.b/c y `code` :tada:",
    "# Título\n> cita con [enlace](https://x.y) y ![img](https://i.png)\n- lista $a+b$",
    "```\nfenced\n```\n1. uno  \n   dos",
  ]) {
    assert.deepEqual(onDevicePieces(body), translationPieces(body));
  }
});

test("splitter: the budget stops sending past it, and an empty answer keeps the original", () => {
  const pieces = onDevicePieces("uno dos\n\ntres cuatro\n\ncinco");
  const sent = piecesToTranslate(pieces, 18);
  assert.deepEqual(sent.map((piece) => piece.text), ["uno dos", "tres cuatro"]);
  assert.equal(joinPieces(pieces, sent, ["one two", "  "]), "one two\n\ntres cuatro\n\ncinco");
});

// ---- languages, pairs and the index ------------------------------------------

test("pairs: direct first, then through English, otherwise none", () => {
  const pairs = { "es-en": 1, "en-es": 1, "en-ja": 1, "ja-en": 1, "de-fr": 1 };
  assert.deepEqual(pairChain("es", "es", pairs), []);
  assert.deepEqual(pairChain("es", "en", pairs), ["es-en"]);
  assert.deepEqual(pairChain("de", "fr", pairs), ["de-fr"]);
  assert.deepEqual(pairChain("es", "ja", pairs), ["es-en", "en-ja"]);
  assert.equal(pairChain("es", "ko", pairs), null);
  assert.equal(pairChain("ko", "en", pairs), null);
  assert.equal(pairChain("toString", "en", pairs), null, "no prototype keys");
});

test("languages: locale tags map to Firefox's model codes", () => {
  assert.equal(deviceLanguage("es-MX"), "es");
  assert.equal(deviceLanguage("zh-Hant"), "zh-Hant");
  assert.equal(deviceLanguage("zh-TW"), "zh-Hant");
  assert.equal(deviceLanguage("zh-Hans"), "zh-Hans");
  assert.equal(deviceLanguage("zh"), "zh-Hans");
  assert.equal(deviceLanguage("no"), "nb");
  assert.equal(deviceLanguage("fil"), "tl");
  assert.equal(deviceLanguage(""), null);
  assert.equal(deviceLanguage("../x"), null);
});

const HASH = (n: number) => String(n).padStart(64, "0");
const INDEX = {
  engine: { name: "bergamot-translator.wasm", size: 10, hash: HASH(1) },
  pairs: {
    "es-en": { src: "es", trg: "en", files: { model: { name: "model.esen.bin", size: 5, hash: HASH(2) }, vocab: { name: "vocab.esen.spm", size: 5, hash: HASH(3) } } },
    "en-ja": { src: "en", trg: "ja", files: { model: { name: "model.enja.bin", size: 5, hash: HASH(4) }, srcvocab: { name: "s.spm", size: 5, hash: HASH(5) }, trgvocab: { name: "t.spm", size: 5, hash: HASH(6) } } },
    "xx-yy": { src: "xx", trg: "zz", files: { model: { name: "m", size: 1, hash: HASH(7) } } },
    "de-en": { src: "de", trg: "en", files: { model: { name: "../evil", size: 1, hash: HASH(8) } } },
  },
};

test("index: only well-formed pairs survive", () => {
  const index = need(readModelIndex(INDEX));
  assert.deepEqual(Object.keys(index.pairs).sort(), ["en-ja", "es-en"]);
  assert.equal(readModelIndex({ engine: null, pairs: {} }), null, "no engine, no on-device");
  assert.equal(readModelIndex("nope"), null);
});

// ---- the translator and its worker (fake) ------------------------------------

class FakeWorker implements WorkerLike {
  posted: Array<{ message: Record<string, unknown>; transfer?: unknown[] | undefined }> = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: ErrorEvent) => void) | null = null;
  postMessage(message: unknown, transfer?: unknown[]) { this.posted.push({ message: message as Record<string, unknown>, transfer }); }
  reply(data: unknown) { this.onmessage?.({ data } as MessageEvent); }
}

function translatorWith(settingOn = true) {
  const workers: FakeWorker[] = [];
  const asked: string[] = [];
  const inflated: number[] = [];
  const translator = createOnDeviceTranslator({
    request: async (path) => { asked.push(path); return INDEX; },
    makeWorker: () => { const worker = new FakeWorker(); workers.push(worker); return worker; },
    settingOn: () => settingOn,
    inflate: async (bytes) => { inflated.push(bytes.length); return new Uint8Array([9, 9, 9]); },
  });
  return { translator, workers, asked, inflated };
}

test("translator: off setting means no pair, no index request, no worker", async () => {
  const { translator, workers, asked } = translatorWith(false);
  assert.equal(await translator.canTranslate("es", "en"), false);
  assert.deepEqual(asked, []);
  assert.equal(workers.length, 0);
});

test("translator: pivots through English and sends only prose, with hashed same-origin file URLs", async () => {
  const { translator, workers, asked } = translatorWith();
  assert.equal(await translator.canTranslate("es", "ja"), true);
  assert.equal(await translator.canTranslate("es", "ko"), false);
  const pending = translator.translate("Hola @Wempo, mira ||secreto|| ya", "es", "ja");
  await tick();
  const worker = need(workers[0]);
  const job = need(worker.posted[0]).message;
  assert.equal(job.kind, "translate");
  assert.equal(job.glue, BERGAMOT_GLUE_PATH);
  assert.equal(job.engine, "/translate-models/engine/" + HASH(1) + "/bergamot-translator.wasm");
  assert.equal(job.engineHash, HASH(1), "the worker checks the engine's hash");
  assert.deepEqual(job.texts, ["Hola", ", mira", "ya"]);
  const pairs = job.pairs as Array<{ key: string; files: Record<string, { url: string; hash: string }> }>;
  assert.deepEqual(pairs.map((pair) => pair.key), ["es-en", "en-ja"]);
  assert.equal(need(pairs[0]).files.model?.url, "/translate-models/es-en/" + HASH(2) + "/model.esen.bin");
  assert.equal(need(pairs[0]).files.model?.hash, HASH(2), "and every model file's");
  worker.reply({ kind: "done", id: job.id, out: ["こんにちは", "、見て", "もう"] });
  assert.equal(await pending, "こんにちは @Wempo、見て ||secreto|| もう");
  assert.deepEqual(asked, ["/translate-models/index.json"], "the index is fetched once per page");
});

test("translator: a worker with no zstd stream gets the bytes unpacked by the page", async () => {
  const { translator, workers, inflated } = translatorWith();
  const pending = translator.translate("Hola", "es", "en");
  await tick();
  const worker = need(workers[0]);
  worker.reply({ kind: "inflate", token: 7, bytes: new Uint8Array([1, 2, 3, 4]).buffer });
  await tick();
  assert.deepEqual(inflated, [4]);
  const back = need(worker.posted[1]);
  assert.equal(back.message.kind, "inflated");
  assert.equal(back.message.token, 7);
  assert.deepEqual([...new Uint8Array(back.message.bytes as ArrayBuffer)], [9, 9, 9]);
  const id = need(worker.posted[0]).message.id;
  worker.reply({ kind: "error", id, code: "engine" });
  await assert.rejects(pending, /on-device:engine/);
});

// ---- the post-translate branch -----------------------------------------------

function fakeDevice(can: boolean, answer: string | null | Error = "Hello friends"): OnDeviceTranslator & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    canTranslate: async (from, to) => { calls.push("can:" + from + "-" + to); return can; },
    translate: async (_body, from, to) => {
      calls.push("run:" + from + "-" + to);
      if (answer instanceof Error) throw answer;
      return answer;
    },
  };
}
const serverAnswer = { translation: { body: "server says hi", from: "es", to: "en" } };

test("branch: an on-device pair is translated here and the server is never asked", async () => {
  const asked: string[] = [];
  const onDevice = fakeDevice(true);
  const out = await translatePost(101, "Hola amigos de todo el mundo", "es", "en",
    { request: async (p) => { asked.push(p); return serverAnswer; }, onDevice, locale: "en" });
  assert.deepEqual(out, { body: "Hello friends", from: "es", to: "en", onDevice: true });
  assert.deepEqual(asked, []);
  assert.deepEqual(onDevice.calls, ["can:es-en", "run:es-en"]);
});

test("branch: no on-device pair keeps today's server path", async () => {
  const asked: string[] = [];
  const out = await translatePost(102, "Hola amigos de todo el mundo", "es", "en",
    { request: async (p) => { asked.push(p); return serverAnswer; }, onDevice: fakeDevice(false), locale: "en" });
  assert.deepEqual(out, serverAnswer.translation);
  assert.deepEqual(asked, ["/api/posts/102/translation?from=es&to=en"]);
});

test("branch: a failed on-device run falls back to the server", async () => {
  const asked: string[] = [];
  const out = await translatePost(103, "Hola amigos de todo el mundo", "es", "en",
    { request: async (p) => { asked.push(p); return serverAnswer; }, onDevice: fakeDevice(true, new Error("on-device:engine")), locale: "en" });
  assert.deepEqual(out, serverAnswer.translation);
  assert.equal(asked.length, 1);
});

test("branch: the reader's locale picks the script (zh-Hant)", async () => {
  const onDevice = fakeDevice(true, "大家好");
  await translatePost(104, "Hello everyone out there", "en", "zh", { request: async () => serverAnswer, onDevice, locale: "zh-Hant" });
  assert.deepEqual(onDevice.calls, ["can:en-zh-Hant", "run:en-zh-Hant"]);
});

const doc = makeFakeDocument();
function cardWith(text: string) {
  const article = doc.createElement("article");
  const p = doc.createElement("p");
  p.className = "post-body";
  p.textContent = text;
  article.append(p);
  return { article, nodes: [p] };
}
const renderInto = (target: FakeNode, body: string) => {
  const p = doc.createElement("p");
  p.textContent = body;
  target.append(p);
};
const noteOf = (article: FakeNode) => Array.from(article.children).find((node) => node.className === "post-translation-note");

test("branch: the note says it was translated on this device", () => {
  const { article, nodes } = cardWith("Hola");
  applyTranslation(toDom(doc), toDom(nodes), { body: "Hello", from: "es", to: "en", onDevice: true }, toDom(renderInto));
  assert.equal(need(findByClass(need(noteOf(article)), "post-translation-label")).textContent,
    t("autoTranslate.translatedOnDevice", { language: "Spanish" }));
  const en = JSON.parse(readFileSync(new URL("../public/locales/en.json", import.meta.url), "utf8")) as Record<string, string>;
  assert.match(need(en["autoTranslate.translatedOnDevice"]), /on your device/);
});

test("branch: with auto-translate off, the device translator is never run either", async () => {
  const onDevice = fakeDevice(true);
  const asked: string[] = [];
  const { article, nodes } = cardWith("Hola");
  attachAutoTranslate(toDom(doc), toDom(article), { id: 105, body: "Hola amigos de todo el mundo, ¿qué tal?" }, toDom(nodes), toDom(renderInto),
    { locale: "en", detect: async () => "es", request: async (p) => { asked.push(p); return serverAnswer; }, moduleOn: () => true, enabled: () => false, onDevice });
  await tick();
  assert.deepEqual(onDevice.calls, []);
  assert.deepEqual(asked, []);
  assert.equal(noteOf(article)?.dataset.autoTranslate, "off");
});

test("branch: with it on, a card translated on the device shows the on-device note", async () => {
  const onDevice = fakeDevice(true);
  const { article, nodes } = cardWith("Hola");
  attachAutoTranslate(toDom(doc), toDom(article), { id: 106, body: "Hola amigos de todo el mundo, ¿qué tal?" }, toDom(nodes), toDom(renderInto),
    { locale: "en", detect: async () => "es", request: async () => serverAnswer, moduleOn: () => true, enabled: () => true, onDevice });
  await tick();
  assert.equal(need(findByClass(need(noteOf(article)), "post-translation-label")).textContent,
    t("autoTranslate.translatedOnDevice", { language: "Spanish" }));
});

// ---- the setting -------------------------------------------------------------

test("setting: translation_on_device is a public localization bool, off by default", () => {
  const entry = need(settingByKey("translation_on_device"));
  assert.equal(entry.type, "bool");
  assert.equal(entry.category, "localization");
  assert.equal(entry.default, false);
  assert.equal(entry.public, true);
  assert.equal(PUBLIC_SETTING_DEFAULTS.translation_on_device, false);
  assert.equal(settingByKey("translation_models_url"), null, "no URL setting: files are same-origin");
});

// ---- the registry index (server) ---------------------------------------------

const rec = (src: string, trg: string, version: string, fileType: string, name: string, extra: Record<string, unknown> = {}) => ({
  sourceLanguage: src, targetLanguage: trg, version, fileType, name, filter_expression: "",
  attachment: { hash: sha256(name + version), size: 4, location: "main-workspace/translations-models-v2/" + name + version + ".zst" },
  ...extra,
});
const MODEL_RECORDS = [
  rec("es", "en", "3.0", "model", "model.esen.old.bin"), rec("es", "en", "3.0", "vocab", "vocab.esen.spm"),
  rec("es", "en", "3.1", "model", "model.esen.intgemm.alphas.bin"), rec("es", "en", "3.1", "vocab", "vocab.esen.spm"),
  rec("es", "en", "3.1", "lex", "lex.50.50.esen.s2t.bin"),
  rec("en", "es", "3.0a1", "model", "model.enes.alpha.bin"), rec("en", "es", "3.0a1", "vocab", "vocab.enes.spm"),
  rec("en", "ja", "3.0", "model", "model.enja.bin", { filter_expression: "env.appinfo.OS == 'Android'" }),
  rec("en", "ja", "3.0", "vocab", "vocab.enja.spm", { filter_expression: "env.appinfo.OS == 'Android'" }),
  rec("ja", "en", "3.0", "model", "model.jaen.bin"), rec("ja", "en", "3.0", "srcvocab", "srcvocab.jaen.spm"),
  rec("ja", "en", "3.0", "trgvocab", "trgvocab.jaen.spm"),
  rec("fr", "en", "3.0", "model", "../../etc/passwd"), rec("fr", "en", "3.0", "vocab", "vocab.fren.spm"),
];
const WASM_RECORDS = [
  { name: "bergamot-translator", release: "v0.6.0", version: "3.0", attachment: { hash: ENGINE_SHA256, size: 5, location: "main-workspace/translations-wasm/e.wasm" } },
  { name: "bergamot-translator", release: "v0.7.0", version: "4.0", attachment: { hash: HASH(9), size: 5, location: "main-workspace/translations-wasm/new.wasm" } },
];

test("registry: newest non-alpha version per pair, desktop records only, complete pairs only", () => {
  const pairs = buildModelPairs(MODEL_RECORDS);
  assert.deepEqual(Object.keys(pairs).sort(), ["es-en", "ja-en"]);
  assert.equal(pairs["es-en"]?.version, "3.1");
  assert.equal(pairs["es-en"]?.files.model?.name, "model.esen.intgemm.alphas.bin");
  assert.deepEqual(Object.keys(pairs["ja-en"]?.files ?? {}).sort(), ["model", "srcvocab", "trgvocab"]);
});

test("registry: the engine is pinned by release and hash to the shipped glue", () => {
  const [pinned] = WASM_RECORDS;
  assert.equal(pickEngine(WASM_RECORDS)?.hash, ENGINE_SHA256);
  assert.equal(pickEngine(WASM_RECORDS.slice(1)), null);
  assert.equal(pickEngine([{ ...need(pinned), attachment: { ...need(pinned).attachment, hash: HASH(3) } }]), null);
  const glue = readFileSync(new URL("../public/translate/bergamot-translator.js", import.meta.url));
  assert.equal(sha256(glue), "faff1ef6285b0d26f01787776fd49299dfb756ecb9688aa990c250e66797b47d", "glue is kept byte for byte");
  assert.match(glue.toString("utf8"), /BERGAMOT_VERSION_FULL = "v0\.6\.0\+eea6e5a8"/);
  assert.match(glue.toString("utf8").slice(0, 600), /Mozilla Public\n \* License, v\. 2\.0/, "its MPL header is intact");
});

test("paths: only exact pair + hash + name from the index are served", () => {
  const index: ModelIndex = { engine: pickEngine(WASM_RECORDS), pairs: buildModelPairs(MODEL_RECORDS) };
  const model = need(index.pairs["es-en"]?.files.model);
  assert.ok(fileForPath(index, "/translate-models/es-en/" + model.hash + "/" + model.name));
  assert.ok(fileForPath(index, "/translate-models/engine/" + ENGINE_SHA256 + "/bergamot-translator.wasm"));
  for (const bad of [
    "/translate-models/es-en/" + model.hash + "/other.bin",
    "/translate-models/es-en/" + HASH(1) + "/" + model.name,
    "/translate-models/ja-en/" + model.hash + "/" + model.name,
    "/translate-models/es-en/../" + model.hash + "/" + model.name,
    "/translate-models/es-en/" + model.hash + "/..%2f" + model.name,
    "/translate-models/__proto__/" + model.hash + "/" + model.name,
    "/translate-models/es-en/" + model.hash,
  ]) assert.equal(fileForPath(index, bad), null, bad);
});

// ---- the route (fake R2, stubbed registry) -----------------------------------

function fakeR2() {
  const objects = new Map<string, Uint8Array>();
  const puts: string[] = [];
  const object = (bytes: Uint8Array) => ({
    body: new Response(bytes).body,
    json: async () => JSON.parse(new TextDecoder().decode(bytes)) as unknown,
  });
  return {
    objects, puts,
    get: async (key: string) => (objects.has(key) ? object(need(objects.get(key))) : null),
    put: async (key: string, value: string | ReadableStream, options: { sha256?: string } = {}) => {
      const bytes = typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(await new Response(value).arrayBuffer());
      if (options.sha256 && sha256(bytes) !== options.sha256) throw new Error("put: The SHA-256 checksum you specified did not match");
      puts.push(key);
      objects.set(key, bytes);
      return {};
    },
  };
}

const modelBytes = new TextEncoder().encode("zst!");
const RECORDS_WITH_REAL_HASH = MODEL_RECORDS.map((record) => (record.name === "model.esen.intgemm.alphas.bin"
  ? { ...record, attachment: { ...record.attachment, hash: sha256(modelBytes), size: modelBytes.length } } : record));

async function withRegistry<T>(serve: (url: string) => Response, run: (fetched: string[]) => Promise<T>): Promise<T> {
  const original = globalThis.fetch;
  const fetched: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    const url = input instanceof Request ? input.url : String(input);
    fetched.push(url);
    return serve(url);
  });
  forgetModelIndex();
  try {
    return await run(fetched);
  } finally {
    globalThis.fetch = original;
    forgetModelIndex();
  }
}
const registry = (badBytes = false) => (url: string): Response => {
  if (url === REGISTRY_MODELS_URL) return Response.json({ data: RECORDS_WITH_REAL_HASH });
  if (url === REGISTRY_WASM_URL) return Response.json({ data: WASM_RECORDS });
  if (url.startsWith(ATTACHMENTS_BASE)) return new Response(badBytes ? new TextEncoder().encode("evil") : modelBytes);
  return new Response("no", { status: 404 });
};
const turnOn = (env: ReturnType<typeof makeEnv>, on = true) => env.__sqlite.prepare(
  "INSERT INTO site_settings (key, value, updated_at) VALUES ('setting.translation_on_device', ?, 0) " +
  "ON CONFLICT(key) DO UPDATE SET value = excluded.value",
).run(on ? "true" : "false");
const fakeAi = { run: async () => ({}) };
const esEnModel = () => need(RECORDS_WITH_REAL_HASH.find((record) => record.name === "model.esen.intgemm.alphas.bin"));

test("route: with the setting off, /translate-models/ is a 404 and nothing is fetched", async () => {
  const MEDIA = fakeR2();
  const env = makeEnv({ MEDIA, AI: fakeAi });
  await withRegistry(registry(), async (fetched) => {
    const res = await call(env, "/translate-models/index.json");
    assert.equal(res.status, 404);
    assert.deepEqual(fetched, []);
    assert.deepEqual(MEDIA.puts, []);
  });
});

test("route: index.json lists pairs without CDN locations and is cached in R2 per day", async () => {
  const MEDIA = fakeR2();
  const env = makeEnv({ MEDIA, AI: fakeAi });
  turnOn(env);
  await withRegistry(registry(), async (fetched) => {
    const res = await call(env, "/translate-models/index.json");
    assert.equal(res.status, 200);
    const body = await res.json<{ engine: { hash: string }; pairs: Record<string, unknown> }>();
    assert.equal(body.engine.hash, ENGINE_SHA256);
    assert.deepEqual(Object.keys(body.pairs).sort(), ["es-en", "ja-en"]);
    assert.ok(!JSON.stringify(body).includes("location"), "no CDN locations leave the server");
    assert.equal(fetched.length, 2);
    assert.equal(MEDIA.puts.length, 1);
    assert.match(need(MEDIA.puts[0]), /^translate-models\/index\/[0-9]+\.json$/);
    forgetModelIndex();
    await call(env, "/translate-models/index.json");
    assert.equal(fetched.length, 2, "the next isolate reads R2's copy");
  });
});

test("route: a missing file is fetched once, verified by R2, stored under translate-models/ and served immutable", async () => {
  const MEDIA = fakeR2();
  const env = makeEnv({ MEDIA, AI: fakeAi });
  turnOn(env);
  const model = esEnModel();
  const path = "/translate-models/es-en/" + model.attachment.hash + "/" + model.name;
  await withRegistry(registry(), async (fetched) => {
    const res = await call(env, path);
    assert.equal(res.status, 200);
    assert.deepEqual(new Uint8Array(await res.arrayBuffer()), modelBytes);
    assert.equal(res.headers.get("Cache-Control"), IMMUTABLE_CACHE);
    assert.equal(res.headers.get("Content-Type"), "application/zstd");
    assert.ok(MEDIA.puts.includes("translate-models/files/" + model.attachment.hash));
    assert.ok(MEDIA.puts.every((key) => key.startsWith("translate-models/")));
    assert.equal(fetched.filter((url) => url.startsWith(ATTACHMENTS_BASE)).length, 1);
    await (await call(env, path)).arrayBuffer();
    assert.equal(fetched.filter((url) => url.startsWith(ATTACHMENTS_BASE)).length, 1, "the second reader gets R2's copy");
  });
});

test("route: a download that doesn't match its registry hash is refused and never stored", async () => {
  const MEDIA = fakeR2();
  const env = makeEnv({ MEDIA, AI: fakeAi });
  turnOn(env);
  const model = esEnModel();
  await withRegistry(registry(true), async () => {
    const res = await call(env, "/translate-models/es-en/" + model.attachment.hash + "/" + model.name);
    assert.equal(res.status, 502);
    assert.ok(!MEDIA.objects.has("translate-models/files/" + model.attachment.hash));
  });
});

test("route: unknown files are 404 and only GET is allowed", async () => {
  const MEDIA = fakeR2();
  const env = makeEnv({ MEDIA, AI: fakeAi });
  turnOn(env);
  await withRegistry(registry(), async (fetched) => {
    assert.equal((await call(env, "/translate-models/es-en/" + HASH(5) + "/model.bin")).status, 404);
    assert.equal((await call(env, "/translate-models/index.json", { method: "POST" })).status, 405);
    assert.ok(!fetched.some((url) => url.startsWith(ATTACHMENTS_BASE)));
  });
});

test("route: with no MEDIA binding (the live site), files stream straight from Mozilla, unstored, immutable", async () => {
  const env = makeEnv({ AI: fakeAi });
  turnOn(env);
  const model = esEnModel();
  const path = "/translate-models/es-en/" + model.attachment.hash + "/" + model.name;
  await withRegistry(registry(), async (fetched) => {
    const index = await call(env, "/translate-models/index.json");
    assert.equal(index.status, 200);
    const res = await call(env, path);
    assert.equal(res.status, 200);
    assert.deepEqual(new Uint8Array(await res.arrayBuffer()), modelBytes);
    assert.equal(res.headers.get("Cache-Control"), IMMUTABLE_CACHE);
    assert.equal(res.headers.get("Content-Length"), String(modelBytes.length));
    assert.equal(fetched.filter((url) => url.startsWith(ATTACHMENTS_BASE)).length, 1);
    assert.equal((await call(env, "/translate-models/es-en/" + HASH(5) + "/model.bin")).status, 404, "still only indexed files");
  });
});

test("worker: cached and downloaded files are checked against their sha256 before use", () => {
  const source = readFileSync(new URL("../src/client/on-device-translate-worker.ts", import.meta.url), "utf8");
  assert.match(source, /const bytes = new Uint8Array\(await hit\.arrayBuffer\(\)\);\n {8}if \(\(await sha256Hex\(bytes\)\) === hash\) return bytes;/);
  assert.match(source, /await cache\?\.delete\(url\);/);
  assert.match(source, /if \(\(await sha256Hex\(bytes\)\) !== hash\) throw new Error\("hash"\);\n {4}try \{\n {6}await cache\?\.put/);
});

// ---- the CSP switch ----------------------------------------------------------

test("csp: off (the default), the page's policy is byte for byte today's document policy", async () => {
  const env = makeEnv();
  const res = await call(env, "/");
  assert.equal(res.headers.get(CSP), forumDocumentSecurityHeaders().get(CSP));
  assert.ok(!String(res.headers.get(CSP)).includes("wasm-unsafe-eval"));
  turnOn(env, false);
  assert.equal((await call(env, "/")).headers.get(CSP), forumDocumentSecurityHeaders().get(CSP));
});

test("csp: on, the page and the translation worker may compile WebAssembly, nothing else changes", async () => {
  const assets = makeAssets((request) => (new URL(request.url).pathname.endsWith(".js")
    ? new Response("1", { headers: { "Content-Type": "text/javascript" } })
    : new Response("<!doctype html><html><head></head><body></body></html>", { headers: { "Content-Type": "text/html; charset=utf-8" } })));
  const env = makeEnv({ ASSETS: assets });
  turnOn(env);
  const base = String(forumDocumentSecurityHeaders().get(CSP));
  for (const path of ["/", ON_DEVICE_WORKER_PATH]) {
    const csp = String((await call(env, path)).headers.get(CSP));
    assert.equal(csp.split("'wasm-unsafe-eval'").length, 2, path + " has it once");
    assert.match(csp, /script-src 'self' 'wasm-unsafe-eval' /);
    assert.equal(csp.replace("'wasm-unsafe-eval' ", ""), base, path + ": nothing else changed");
  }
  assert.equal((await call(env, "/js/app.js")).headers.get(CSP), base, "other scripts keep today's policy");
  assert.equal(SERVER_WORKER_PATH, ON_DEVICE_WORKER_PATH);
  const once = withWasmCompile(forumDocumentSecurityHeaders());
  assert.equal(withWasmCompile(once).get(CSP), once.get(CSP), "never added twice");
});
