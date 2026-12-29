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

// Posts in the reader's language: what goes to the model, who may ask, and the limits.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { PAUSE_KEY } from "../api/ai/quota.js";
import { CHARS_PER_DAY, USED_KEY_PREFIX } from "../api/post-translations.js";
import { modelLanguage } from "../public/js/shared/translate-languages.js";
import { piecesOf } from "../public/js/shared/translate-pieces.js";
import { ANN, NOW, forum } from "./helpers/forum.js";

let f;
let calls;
beforeEach(async () => {
  f = await forum();
  calls = [];
  f.env.AI = {
    run: async (model, input, options) => {
      calls.push({ model, input, options });
      if (input.text?.includes("BOOM")) throw new Error("no");
      if (input.messages) return { choices: [{ message: { content: `g ${input.messages[1].content}` }, finish_reason: "stop" }] };
      return { translated_text: ` ${input.text.toUpperCase()} ` };
    },
  };
  f.post(100, ANN, { body: "hola a todos" });
});

const ask = (id, query = "from=es&to=en", asker = f.guest) => asker(`posts/${id}/translation?${query}`);
const used = () => f.run("SELECT value FROM site_settings WHERE key LIKE ?", `${USED_KEY_PREFIX}%`).map(({ value }) => Number(value));

test("languages: tags become the model's codes, unknown ones nothing", () => {
  assert.deepEqual(["pt-BR", "zh_Hant", "nb", "FIL", "iw", "xx", "", null, "constructor"].map(modelLanguage), ["pt", "zh", "no", "tl", "he", null, null, null, null]);
});

test("only prose goes to the model, and the pieces are the post again", () => {
  const body = "# Hola `code` @ann :smile:\r\n> - [x] ver [aquí](https://x.test/a) ya\n```\nconst uno = 1;\n```\n||secreto|| fin\nhttps://y.test $a+b$ 123\n\n  dos  ";
  const pieces = piecesOf(body);
  assert.equal(pieces.map(({ text }) => text).join(""), body);
  assert.deepEqual(pieces.filter(({ prose }) => prose).map(({ text }) => text), ["Hola", "ver", "aquí", "ya", "dos"]);
  assert.deepEqual(piecesOf("~~~\nnever closed").filter(({ prose }) => prose), []);
});

test("a translation is made once, and again after an edit", async () => {
  assert.deepEqual((await ask(100)).body, { translation: { body: "HOLA A TODOS", from: "es", to: "en" } });
  assert.equal((await ask(100)).body.translation.body, "HOLA A TODOS");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].options.gateway.collectLog, false);
  assert.ok(!JSON.stringify(calls[0].options).includes("hola"), "no text in the cache key");
  f.run("UPDATE posts SET body = 'adiós' WHERE id = 100");
  assert.equal((await ask(100)).body.translation.body, "ADIÓS");
  assert.deepEqual(used(), ["hola a todos".length + "adiós".length]);
  f.setting("setting.translation_use_gemma", true);
  assert.equal((await ask(100)).body.translation.body, "g adiós");
});

test("nobody gets a translation of a post they can't see, not even a stored one", async () => {
  await ask(100);
  f.run("UPDATE posts SET visibility = 'hidden' WHERE id = 100");
  for (const asker of [f.guest, f.bob]) assert.equal((await ask(100, undefined, asker)).status, 404);
  assert.equal((await ask(999)).status, 404);
  assert.equal(calls.length, 1);
});

test("nothing to do, or nothing it can do", async () => {
  assert.deepEqual((await ask(100, "from=es&to=es-MX")).body, { translation: null });
  for (const query of ["", "from=es", "from=es&to=xx"]) assert.equal((await ask(100, query)).status, 400, query);
  assert.equal((await f.ann("posts/100/translation?from=es&to=en", "POST", {})).status, 405);
  assert.equal(calls.length, 0);
  delete f.env.AI;
  assert.notEqual((await ask(100)).status, 200);
});

test("a piece that fails stays as it was; when all fail there's no translation", async () => {
  f.post(101, ANN, { body: "BOOM uno\ndos" });
  assert.equal((await ask(101)).body.translation.body, "BOOM uno\nDOS");
  f.post(102, ANN, { body: "BOOM" });
  assert.deepEqual((await ask(102)).body, { translation: null });
  assert.equal(f.run("SELECT 1 FROM post_translations WHERE post_id = 102").length, 0);
});

test("a long post is translated up to the limit and the rest stays", async () => {
  f.post(101, ANN, { body: Array.from({ length: 45 }, (_, line) => `linea ${line}`).join("\n") });
  const { body } = (await ask(101)).body.translation;
  assert.equal(calls.length, 40);
  assert.match(body, /LINEA 39\nlinea 40/);
});

test("the day's characters run out for everybody, and a resting AI doesn't use any", async () => {
  f.setting(PAUSE_KEY, NOW + 5000);
  assert.deepEqual((await ask(100)).body, { translation: null, resting: true });
  assert.deepEqual(used(), []);
  f = await forum();
  f.env.AI = { run: () => assert.fail("nothing left to use") };
  f.post(100, ANN, { body: "hola a todos" });
  f.setting(USED_KEY_PREFIX + Math.floor(Date.now() / 86400000), CHARS_PER_DAY - 3);
  assert.deepEqual((await ask(100)).body, { translation: null, capped: true });
});
