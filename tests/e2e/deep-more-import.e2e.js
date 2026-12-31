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

// How old forums' files are read, in the browser that reads them: comments and
// hide boxes in Discourse posts, phpBB's own codes, tar archives, and the
// letters a Postgres dump writes as numbers.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser } from "./browser.js";
import { answerOf, onAPage } from "./deep-page1-kit.js";

after(closeBrowser);

const FILES = "/js/import-readers";

test("Discourse: a comment and a hide box go, are counted, and take nothing else with them", () => onAPage("more-discourse", async (page) => {
  const read = async (raw, options) => {
    const { text, hiddenParts } = await answerOf(page, `${FILES}/discourse-markup.js`, "convertDiscourseRaw", raw, false, options ?? {});
    return [text, hiddenParts];
  };
  assert.deepEqual(await read("one <!-- secret --> two"), ["one  two", 1]);
  assert.deepEqual(await read("a <!-- b --> c <!-- d --> e"), ["a  c  e", 2]);
  assert.deepEqual(await read("an arrow like <!-- this is only words"), ["an arrow like <!-- this is only words", 0]);
  assert.deepEqual(await read("before\n\n<!-- never closed\nsecret"), ["before", 1]);
  const boxes = (raw, hideBoxes) => read(raw, { hideBoxes });
  assert.deepEqual(await boxes("before\n[hide]\nsecret one\nsecret two\n[/hide]\nafter", 1), ["before\n\nafter", 1]);
  assert.deepEqual(await boxes("[hide=5]on one line[/hide]\nafter\n[hide]\nmore\n[/hide]\nend", 2), ["after\n\nend", 2]);
  assert.deepEqual(await boxes("so [hide]in a line[/hide] it goes", 0), ["so [hide]in a line[/hide] it goes", 0]);
}));

test("phpBB's own codes: what a visitor's page showed decides, whichever way the question is put", () => onAPage("more-phpbb", async (page) => {
  const shows = (template) => page.evaluate(async ([file, tpl]) => {
    const { CustomCodes } = await import(file);
    const codes = new CustomCodes();
    codes.addPhpbb({ bbcode_tag: "box", bbcode_match: "[box]{TEXT}[/box]", bbcode_tpl: tpl });
    return codes.codes.get("BOX");
  }, [`${FILES}/hidden-text.js`, template]);
  const choose = (...whens) => `<xsl:choose>${whens.map(([test, html]) => (test ? `<xsl:when test="${test}">${html}</xsl:when>` : `<xsl:otherwise>${html}</xsl:otherwise>`)).join("")}</xsl:choose>`;
  const [text, door] = ["<div>{TEXT}</div>", "<i>sign in first</i>"];
  assert.equal(await shows(text), "text");
  assert.equal(await shows(choose(["$S_USER_LOGGED_IN", door], [null, text])), "text", "the other way round shows visitors the text");
  assert.equal(await shows(choose(["$S_USER_LOGGED_IN", text], [null, door])), "nothing");
  assert.equal(await shows(choose(["not($S_USER_LOGGED_IN)", text], [null, door])), "text", "the first answer that fits counts");
  assert.equal(await shows(choose(["not($S_USER_LOGGED_IN)", door], [null, text])), "nothing");
  assert.equal(await shows(`<xsl:if test="$S_USER_LOGGED_IN">${text}</xsl:if>`), "nothing");
  assert.equal(await shows(choose(["$SOMETHING_ELSE", text], [null, text])), "nothing", "a question nobody can answer");
}));

test("a tar file with long names, and a Postgres dump's letters, come out as they were", () => onAPage("more-files", async (page) => {
  const long = `uploads/${"long-folder/".repeat(12)}naïve.png`;
  const files = await page.evaluate(async ([file, name]) => {
    const { readTar } = await import(file);
    const pen = new TextEncoder();
    const block = (label, type, size) => {
      const head = new Uint8Array(512);
      const put = (text, at) => head.set(pen.encode(text), at);
      put(label, 0); put("0000644\0", 100); put(`${size.toString(8).padStart(11, "0")}\0`, 124); put("        ", 148); put(type, 156); put("ustar\x0000", 257);
      put(`${head.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, "0")}\0 `, 148);
      return head;
    };
    const padded = (bytes) => { const all = new Uint8Array(Math.ceil(bytes.length / 512) * 512); all.set(bytes); return all; };
    const record = (text) => { const size = pen.encode(text).length + 1; let n = size + 2; while (String(n).length + size !== n) n += 1; return `${n} ${text}`; };
    const pax = pen.encode(record(`mtime=1700000000.5\n`) + record(`path=${name}\n`));
    const parts = [block("PaxHeader", "x", pax.length), padded(pax), block("short.png", "0", 5), padded(pen.encode("hello")),
      block("folder/", "5", 0), block("plain.txt", "0", 2), padded(pen.encode("ok")), new Uint8Array(1024)];
    const found = [];
    for await (const { name: entry, size, body } of readTar((async function* () { yield* parts; })())) {
      let text = "";
      for await (const part of body) text += new TextDecoder().decode(part);
      found.push([entry, size, text]);
    }
    return found;
  }, [`${FILES}/tar.js`, long]);
  assert.deepEqual(files, [[long, 5, "hello"], ["plain.txt", 2, "ok"]]);
  const letters = (field) => answerOf(page, `${FILES}/pg-copy.js`, "unescapeCopy", field);
  for (const [written, meant] of [
    ["plain", "plain"], [String.raw`caf\303\251 \\ end`, String.raw`café \ end`], [String.raw`one\ttwo\nthree`, "one\ttwo\nthree"],
    [String.raw`\x41\x42c`, "ABc"], [String.raw`\303\251\tx`, "é\tx"], [String.raw`\1012`, "A2"], ["ends in \\", "ends in \\"],
  ]) assert.equal(await letters(written), meant, written);
}));

test("text right after a box starts its line clean", () => onAPage("more-markup", async (page) => {
  const text = (bbcode) => page.evaluate(async ([folder, raw]) => {
    const [{ parseBbcode }, { renderTree }] = await Promise.all([import(`${folder}/bbcode.js`), import(`${folder}/markup.js`)]);
    const tree = parseBbcode(raw);
    return renderTree(tree.nodes ?? tree).text;
  }, [FILES, bbcode]);
  assert.match(await text("[quote]said[/quote]    what i think"), /> said\n+what i think$/);
  assert.equal(await text("[b]bold[/b]  two spaces"), "**bold**  two spaces");
}));
