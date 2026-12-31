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


// What written text does without a browser. The rest is checked in one:
// tests/e2e/text.e2e.js.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_PICTURE_BYTES, addPictures, uploadBody } from "../public/js/core/composer-files.js";
import { jsonForTree, languageOf, lineRanges, terminalSession } from "../public/js/text/code.js";
import { dotToMermaid, mermaidLabel } from "../public/js/text/dot.js";
import { embedFor, loneLink, startSeconds } from "../public/js/text/embeds.js";
import { prismKnows } from "../public/js/text/highlight.js";
import { isLong } from "../public/js/text/index.js";
import { hashtagTarget } from "../public/js/text/inline.js";
import { stepTo } from "../public/js/text/lightbox.js";
import { looksFake } from "../public/js/text/link-warning.js";
import { checklistMarks, nicer, readDate, splitDetails, takeFootnotes, tick } from "../public/js/text/markup.js";
import { MAX_MATH, splitMath } from "../public/js/text/math.js";
import { tokenizeInline } from "../public/js/shared/markdown-core.js";
import { MODEL_VIEWER, fetchFromHere, plyrOptions, youtubeFrameUrl } from "../public/js/text/players.js";
import { CLEAN_IN_PLACE, CLEAN_SVG, CLEAN_TERMINAL, KATEX, mermaidSettings } from "../public/js/text/rich.js";

const HERE = "https://forum.test";

test("math is between dollar signs, prices aren't", () => {
  const kinds = (text) => splitMath(text).map((part) => (typeof part === "string" ? part : [part.tex, part.display]));
  assert.deepEqual(kinds("so $x^2$ is"), ["so ", ["x^2", false], " is"]);
  assert.deepEqual(kinds("$$a+b$$"), [["a+b", true]]);
  assert.deepEqual(kinds("$5 and $6"), ["$5 and $6"]);
  assert.deepEqual(kinds("`$x$`"), ["`$x$`"]);
  assert.deepEqual(kinds("but $5 or $10 and `$a$`"), ["but $5 or $10 and `$a$`"], "a $ inside code doesn't close anything");
  assert.deepEqual(kinds("`$a$` then $b$"), ["`$a$` then ", ["b", false]]);
  assert.deepEqual(kinds("$x `y$` z$"), [["x `y$` z", false]]);
  assert.equal(kinds(`$${"x".repeat(MAX_MATH + 1)}$`).length, 1);
});

test("math never takes the cover off a spoiler", () => {
  const strings = (text) => splitMath(text).map((part) => (typeof part === "string" ? part : part.raw));
  assert.deepEqual(strings("||||secret $x$||"), ["||||secret $x$||"], "the first two marks hold nothing, so they aren't a spoiler");
  assert.deepEqual(strings("||a $x$ b|| and $y$"), ["||a $x$ b||", " and ", "$y$"]);
  assert.deepEqual(strings("**a $x$ b** ||s** t||"), ["**a ", "$x$", " b** ", "||s** t||"]);
  assert.deepEqual(strings("this || that $x$"), ["this || that ", "$x$"], "one lone mark covers nothing");

  const pieces = ["||", "|", "$x$", "$$y$$", "$", "`", "**", "*", "~~", "a", " ", "\\", "[", "](/b)", "\n"];
  let seed = 7;
  const pick = () => pieces[(seed = (seed * 48271) % 2147483647) % pieces.length];
  for (let round = 0; round < 20000; round += 1) {
    const text = Array.from({ length: 12 }, pick).join("");
    const parts = splitMath(text);
    assert.equal(strings(text).join(""), text);
    const covered = (value) => tokenizeInline(value).filter((token) => token.type === "spoiler").map((token) => token.text);
    const shown = parts.flatMap((part) => (typeof part === "string" ? covered(part) : []));
    for (const secret of covered(text)) assert.ok(shown.includes(secret), JSON.stringify(text));
  }
});

test("[details] can sit in each other, and one that never ends is just text", () => {
  const [before, box] = splitDetails('hi\n[details="More"]\na\n[details]\nb\n[/details]\n[/details]');
  assert.equal(before.trim(), "hi");
  assert.equal(box.summary, "More");
  assert.equal(box.parts.filter((part) => typeof part !== "string").length, 1);
  assert.deepEqual(splitDetails("[details]\nx"), ["[details]\nx"]);
});

test("footnote texts leave the body, but not out of a code block", () => {
  const { body, footnotes } = takeFootnotes("see[^1]\n[^1]: the note\n```\n[^2]: code\n```");
  assert.equal(footnotes.get("1"), "the note");
  assert.equal(footnotes.size, 1);
  assert.match(body, /\[\^2\]: code/);
  assert.doesNotMatch(body, /the note/);
});

test("a date is read in its own time zone, also around a clock change", () => {
  const at = (date, attributes) => { const found = readDate(date, attributes); return found && new Date(found.at).toISOString(); };
  assert.equal(at("2026-12-24", ' time=18:00 timezone="Europe/Paris"'), "2026-12-24T17:00:00.000Z");
  assert.equal(at("2026-07-01", " time=18:00 timezone=Europe/Paris"), "2026-07-01T16:00:00.000Z");
  assert.equal(at("2026-03-08", " time=01:59 timezone=America/New_York"), "2026-03-08T06:59:00.000Z");
  assert.equal(at("2026-03-08", " time=03:00 timezone=America/New_York"), "2026-03-08T07:00:00.000Z");
  assert.equal(at("2026-12-24", ""), "2026-12-24T00:00:00.000Z");
  for (const [date, attributes] of [["2026-02-30", ""], ["2026-01-01", " time=25:00"], ["2026-01-01", " time=10:15:75"], ["2026-01-01", " time=5:00"], ["2026-01-01", " timezone=Nope/Zone"]]) {
    assert.equal(readDate(date, attributes), null, date + attributes);
  }
});

test("a tick changes the one box it's for", () => {
  const body = "- [ ] a\n`[ ]` [ ](x)\n- [x] b\n- [X] c";
  assert.deepEqual(checklistMarks(body).map(({ mark }) => mark), ["", "x", "X"]);
  assert.equal(tick(body, 0, true), "- [x] a\n`[ ]` [ ](x)\n- [x] b\n- [X] c");
  assert.equal(tick(body, 1, false), "- [ ] a\n`[ ]` [ ](x)\n- [ ] b\n- [X] c");
  assert.equal(tick(body, 9, true), null);
});

test("nicer signs", () => {
  assert.equal(nicer('(c) wait... "hey" it\'s -- so'), "© wait… “hey” it’s – so");
});

test("code blocks: the language, a terminal session, a JSON tree", () => {
  assert.equal(languageOf("JS"), "js");
  assert.equal(languageOf('js" onclick="x'), "none");
  assert.equal(lineRanges([2, 3, 5]), "2-3,5");
  assert.deepEqual(terminalSession("console", "$ ls\na\nb\n$ pwd\n/"), { code: "ls\na\nb\npwd\n/", output: "2-3,5" });
  assert.equal(terminalSession("console", "no prompt"), null);
  assert.equal(terminalSession("js", "$ ls"), null);
  const long = JSON.stringify(Array.from({ length: 30 }, (_, n) => n), null, 1);
  assert.equal(jsonForTree("json", long).length, 30);
  assert.equal(jsonForTree("json", "[1]"), null);
  assert.equal(jsonForTree("json", `${long},`), null);
});

test("Prism is only asked for languages it has", () => {
  const languages = { javascript: {}, diff: {}, extend() {} };
  assert.equal(prismKnows(languages, "javascript"), true);
  assert.equal(prismKnows(languages, "diff-javascript"), true);
  for (const name of ["diff-cobol", "cobol", "extend", "constructor", "__proto__"]) assert.equal(prismKnows(languages, name), false, name);
});

test("a Graphviz drawing becomes a Mermaid one", () => {
  assert.equal(dotToMermaid('digraph { rankdir=LR; a [shape=box, label="One"]; a -> b [label=go, style=dashed]; subgraph cluster_x { label=In; c } }'), [
    "flowchart LR", '  n0["One"]', '  n1(["b"])', '  subgraph s0["In"]', '    n2(["c"])', "  end", '  n0 -.->|"go"| n1',
  ].join("\n"));
  assert.match(dotToMermaid("graph { a -- b }"), /n0 --- n1/);
  for (const broken of ["", "digraph {", "digraph { a -- b }", "digraph {} x", "digraph { a [label=<b>] }", "nope"]) assert.equal(dotToMermaid(broken), null, broken);
  assert.equal(dotToMermaid(`digraph { ${Array.from({ length: 501 }, (_, n) => `n${n}`).join(";")} }`), null);
});

test("a label can't get out of its quotes", () => {
  assert.equal(mermaidLabel('a"] --> x\n%%{init}%% <img> #quot;'), "a#quot;] --#gt; x #37;#37;{init}#37;#37; #lt;img#gt; #35;quot;");
});

test("only a link that stands alone can be a player, and only YouTube or our own files", () => {
  assert.deepEqual(loneLink("[Clip](/v.mp4)"), { url: "/v.mp4", label: "Clip" });
  assert.equal(loneLink("look https://youtu.be/dQw4w9WgXcQ"), null);
  assert.equal(loneLink("//evil.test/x"), null);
  assert.deepEqual(embedFor("https://youtu.be/dQw4w9WgXcQ?t=1m5s", HERE), { kind: "youtube", id: "dQw4w9WgXcQ", start: 65 });
  assert.deepEqual(embedFor("/a/my%20clip.MP4", HERE), { kind: "video", url: `${HERE}/a/my%20clip.MP4`, name: "my clip.MP4" });
  assert.equal(embedFor("/tune.ogg", HERE).kind, "audio");
  assert.equal(embedFor("/live.m3u8", HERE).kind, "hls");
  assert.equal(embedFor("/duck.glb", HERE).kind, "model");
  for (const address of ["https://other.test/v.mp4", "https://evil.youtube.com/watch?v=dQw4w9WgXcQ", "https://youtu.be/short", "javascript:alert(1)//.mp4", "https://a:b@forum.test/v.mp4", "/page"]) {
    assert.equal(embedFor(address, HERE), null, address);
  }
  assert.deepEqual(["90", "1h2m3s", "25h", "soon", null].map(startSeconds), [90, 3723, 0, 0, 0]);
});

test("players keep to this forum and to YouTube without cookies", () => {
  assert.equal(youtubeFrameUrl({ id: "dQw4w9WgXcQ", start: 65 }, false), "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?autoplay=1&start=65");
  assert.equal(youtubeFrameUrl({ id: "dQw4w9WgXcQ", start: 0 }, true), "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
  const load = fetchFromHere(HERE);
  assert.equal(load({ url: "/part1.ts" }).url, `${HERE}/part1.ts`);
  assert.throws(() => load({ url: "https://other.test/part1.ts" }), /not from here/);
  const { iconUrl, blankVideo, storage } = plyrOptions(false);
  for (const address of [iconUrl, blankVideo, ...Object.values(MODEL_VIEWER)]) assert.match(address, /^\/js\/vendor\//);
  assert.equal(storage.enabled, false);
});

test("the libraries run with their safe settings", () => {
  const settings = mermaidSettings(true);
  assert.deepEqual([settings.securityLevel, settings.htmlLabels, settings.theme], ["strict", false, "dark"]);
  for (const key of ["securityLevel", "htmlLabels", "maxTextSize", "themeCSS", "dompurifyConfig"]) assert.ok(settings.secure.includes(key), key);
  assert.deepEqual([KATEX.trust, KATEX.throwOnError], [false, false]);
  for (const tag of ["foreignObject", "script", "a", "image", "use"]) assert.ok(CLEAN_SVG.FORBID_TAGS.includes(tag), tag);
  assert.deepEqual(CLEAN_TERMINAL.ALLOWED_TAGS, ["span"]);
  assert.ok(CLEAN_IN_PLACE.FORBID_TAGS.includes("iframe"));
});

test("an address that only looks like one you know", () => {
  for (const fake of ["аррӏе.com", "pаypal.com", "ɡoogle.com", "faceboοk.com"]) assert.equal(looksFake(fake), true, fake);
  for (const honest of ["münchen.de", "пример.рф", "中国.cn", "日本のサイト.jp", "한국.kr", "example.com"]) assert.equal(looksFake(honest), false, honest);
});

test("the big picture view stops at both ends and turns around right to left", () => {
  assert.deepEqual(["ArrowLeft", "ArrowRight", "Home", "End"].map((key) => stepTo(1, 4, key)), [0, 2, 0, 3]);
  assert.equal(stepTo(1, 4, "ArrowLeft", true), 2);
  assert.equal(stepTo(3, 4, "ArrowRight"), 3);
  assert.equal(stepTo(0, 1, "ArrowRight"), null);
  assert.equal(stepTo(0, 4, "a"), null);
});

test("long texts, and where a #name goes", () => {
  assert.deepEqual([isLong("x".repeat(900)), isLong("x".repeat(901)), isLong("\n".repeat(13)), isLong("\n".repeat(14))], [false, true, false, true]);
  assert.equal(hashtagTarget({ slug: "general", typed: "general", forceTag: false }).href, "/c/general");
  assert.equal(hashtagTarget({ slug: "general", typed: "general", forceTag: true }).href, "/tag/general");
  assert.equal(hashtagTarget({ slug: "cats", typed: "Cats", forceTag: false }).text, "#Cats");
});

test("pictures for a post: wrong ones stay out, the rest travel as a form", () => {
  const file = (name, type = "image/png", size = 4) => ({ name, type, size });
  const { files, notices } = addPictures([file("1")], [file("2", "text/html"), file("3", "image/png", MAX_PICTURE_BYTES + 1), file("4"), file("5", "IMAGE/JPEG"), file("6")]);
  assert.deepEqual(files.map(({ name }) => name), ["1", "4", "5"]);
  assert.equal(notices.length, 3);
  assert.deepEqual(addPictures([], [file("7"), file("8")], 2).files.map(({ name }) => name), ["7"]);
  assert.deepEqual(uploadBody({ body: "hi" }), { body: "hi" });
  assert.deepEqual(uploadBody({ body: "hi", board: "help" }), { body: "hi", board: "help" });
  const form = uploadBody({ body: "hi", board: "help", files: [new File(["x"], "a.png", { type: "image/png" })], gifs: [7, 8] });
  assert.deepEqual([form.get("body"), form.get("board"), form.get("images").name, form.getAll("gifIds")], ["hi", "help", "a.png", ["7", "8"]]);
});
