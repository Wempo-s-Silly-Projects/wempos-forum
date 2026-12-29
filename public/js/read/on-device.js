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

// Translates posts right here in the browser with Firefox's translator, while
// the translation_on_device setting is on. The work happens in a background
// script (public/translate/worker.js); it, the engine and the language models
// come from this site (api/translate-models.js), and the post goes nowhere.
import { api } from "../core/api.js";
import { vendorFile } from "../core/vendor.js";
import { piecesOf } from "../shared/translate-pieces.js";

const FILES = "/api/translate-models/";
// Our own checked copy (api/cdn-copy.js): a background script can't check a hash by itself.
const unpacker = () => "/cdn-copy" + new URL(vendorFile("fzstd.mjs").url).pathname;
const ENGINE_SCRIPT = "/translate/bergamot-translator.js";
// A phone shouldn't work on one post for minutes. The rest stays as written.
const MOST_CHARS = 20_000;

// ---- Languages

const OTHER_CODES = new Map([["no", "nb"], ["nn", "nb"], ["iw", "he"], ["fil", "tl"], ["in", "id"]]);
const TRADITIONAL = /^zh[-_](?:hant|tw|hk|mo)\b/i;

/** Firefox's code for a language tag (pt-BR, zh-Hant, no). */
export function deviceLanguage(tag) {
  const [base] = tag.toLowerCase().split(/[-_]/);
  if (base === "zh") return TRADITIONAL.test(tag) ? "zh-Hant" : "zh-Hans";
  return OTHER_CODES.get(base) ?? base;
}

/** Which models take a text from one language to the other: one, two with English in between, or null. */
export function modelsBetween(from, to, pairs) {
  const ways = [[`${from}-${to}`], [`${from}-en`, `en-${to}`]];
  return ways.find((way) => way.every((key) => Object.hasOwn(pairs, key))) ?? null;
}

let list = null;
function modelList() {
  list ??= api(`${FILES}index`).catch((error) => {
    list = null;
    throw error;
  });
  return list;
}

/** What the background script needs for these two languages, or null when there's no model for them. */
export async function deviceModels(from, to) {
  const { engine, pairs } = await modelList();
  const way = engine && modelsBetween(deviceLanguage(from), deviceLanguage(to), pairs);
  if (!way) return null;
  const fileAt = (group, { name, hash }) => ({ name, hash, url: `${FILES}${group}/${hash}/${name}` });
  return {
    engine: { ...fileAt("engine", engine), script: ENGINE_SCRIPT },
    unpacker: unpacker(),
    models: way.map((key) => {
      const { src, trg, files } = pairs[key];
      return { key, src, trg, files: Object.fromEntries(Object.entries(files).map(([type, file]) => [type, fileAt(key, file)])) };
    }),
  };
}

// ---- The background script. One for the page, so a loaded model is there for the next post.

let worker = null;
let lastId = 0;
const jobs = new Map();

function stop(message) {
  worker?.terminate();
  worker = null;
  for (const { reject } of jobs.values()) reject(new Error(message));
  jobs.clear();
}

function heard({ data }) {
  const job = jobs.get(data.id);
  jobs.delete(data.id);
  if (data.kind === "done") job?.resolve(data.texts);
  else job?.reject(new Error(data.message));
}

function start() {
  const started = new Worker(`${FILES}worker.js`);
  started.addEventListener("message", heard);
  started.addEventListener("error", () => stop("the background script stopped"));
  return started;
}

const run = (work) => new Promise((resolve, reject) => {
  worker ??= start();
  lastId += 1;
  jobs.set(lastId, { resolve, reject });
  worker.postMessage({ ...work, id: lastId });
});

// ---- A whole post

/** The post in the other language, or null when it has nothing to translate. `needs` is what deviceModels() answered. */
export async function translateHere(body, needs) {
  const pieces = piecesOf(body, { onDevice: true });
  let chars = 0;
  const prose = pieces.filter((piece) => piece.prose);
  const tooMuch = prose.findIndex(({ text }) => (chars += text.length) > MOST_CHARS);
  const sent = tooMuch < 0 ? prose : prose.slice(0, tooMuch);
  if (!sent.length) return null;
  const texts = await run({ ...needs, texts: sent.map(({ text }) => text) });
  const translated = new Map(sent.map((piece, index) => [piece, texts[index].trim() || piece.text]));
  return pieces.map((piece) => translated.get(piece) ?? piece.text).join("");
}
