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

// Batch L items 2, 4 (client side) and the vendored libraries (item 1, the
// "Hide strong language" blur, was retired in Dec 2026: its list now lives in
// the server word filter, see tests/strong-language-filter.test.ts): the
// lookalike-host interstitial (punycode + tldts), the
// franc-min language hint (lang attribute, no network), the click-to-load
// link preview card (never an image), the one render.js hook, and the
// verbatim vendor files with their sha256 and REUSE licensing.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import * as constants from "../constants.ts";
import { analyzeHost, createLinkWarning, interceptSuspiciousLink, registrableDomain } from "#client/link-safety.js";
import { LANG_DETECT_MIN_CHARS, applyPostLanguage, detectLanguage } from "#client/lang-detect.js";
import { addPreviewButtons, standaloneLink } from "#client/link-preview.js";
import { asFake, FakeNode, findByClass, makeFakeDocument, toDom } from "./helpers/fake-dom.ts";
import { VENDOR_PINS } from "#client/vendor-cdn.js";
import { mayKeepEnglish } from "./helpers/i18n-expectations.ts";

const PUNYCODE = "../public/js/vendor/punycode/punycode.es6.js";
const { toASCII } = (await import(PUNYCODE)) as typeof import("../src/client/vendor/punycode/punycode.es6.js");

const ROOT = new URL("../", import.meta.url);
const read = (path: string) => readFileSync(new URL(path, ROOT), "utf8");

// ---------------------------------------------------------------- vendor

const VENDOR = Object.freeze({
  "public/js/vendor/tldts/index.esm.min.js": "ee647f675c09111686987c0b318c95c1ae2978ec5dafce7a0b026f95672f28e3",
  "public/js/vendor/punycode/punycode.es6.js": "8969ae1b78644a33574be197d1a7a9c85b031092f1c1a657d865b7b3c1edd77e",
  "public/js/vendor/franc-min/data.js": "8a9e225daa848446d520eefa658cae854bc945a6ae871547603f46f8323f148c",
  "public/js/vendor/franc-min/expressions.js": "228dbf44b56563664e528471f65145fb85a371aea5f8a9d222602cbde8706dc3",
});

test("each vendored library file is the upstream release, byte for byte", () => {
  for (const [path, sha] of Object.entries(VENDOR)) {
    const bytes = readFileSync(new URL(path, ROOT));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), sha, path);
  }
});

test("vendor-cdn.js pins every file of each reader-safety library as MIT", () => {
  // tldts (Rémi Berson), punycode (Mathias Bynens), franc-min (Titus Wormer).
  for (const folder of ["tldts", "punycode", "franc-min"]) {
    const rows = VENDOR_PINS.filter(([path]) => path.startsWith(folder + "/"));
    assert.ok(rows.length > 0, folder);
    for (const [path, , , license] of rows) assert.equal(license, "MIT", path);
  }
});

test("package.json gains no browser library (vendored files only); no runtime CDN in the new modules", () => {
  const pkg = JSON.parse(read("package.json"));
  // bad-words-next is a SERVER dependency now (the word filter's built-in
  // strong-language list), never shipped to the browser.
  for (const name of ["tldts", "punycode", "franc-min"]) {
    assert.equal(pkg.dependencies?.[name], undefined, name);
  }
  for (const file of ["link-safety.js", "lang-detect.js", "link-preview.js", "render.js"]) {
    for (const url of read("public/js/" + file).match(/https?:\/\/[^\s"'`)<>]+/g) ?? []) {
      assert.equal(new URL(url).hostname, "www.gnu.org", file + ": " + url);
    }
  }
});

// ---------------------------------------------------------------- homographs

test("analyzeHost: lookalike, mixed-script and whole-script-confusable hosts are suspicious", () => {
  for (const unicode of [
    "аpple.com", // Cyrillic а + Latin
    "аррӏе.com", // all Cyrillic lookalikes
    "gοogle.com", // Greek omicron
    "pаypal.com",
    "ɑpple.com", // Latin alpha
    "login.miсrosoft.com",
  ]) {
    const ascii = toASCII(unicode);
    const analysis = analyzeHost(ascii);
    assert.equal(analysis.suspicious, true, unicode + " (" + ascii + ")");
    assert.equal(analysis.ascii, ascii, "the real punycode host is reported");
    assert.equal(analysis.unicode, unicode);
  }
});

test("analyzeHost: plain ASCII and honest single-script IDN hosts pass", () => {
  for (const unicode of ["example.com", "wempos-forum.com", "münchen.de", "中国.cn", "日本語のサイト.jp", "한국.kr", "пример.рф", "ελλάδα.gr"]) {
    assert.equal(analyzeHost(toASCII(unicode)).suspicious, false, unicode);
  }
});

test("registrableDomain uses the vendored tldts (public-suffix aware)", async () => {
  assert.equal(await registrableDomain("login.xn--pple-43d.com"), "xn--pple-43d.com");
  assert.equal(await registrableDomain("a.b.example.co.uk"), "example.co.uk");
});

test("interceptSuspiciousLink: blocks a lookalike external link and shows the real host; lets safe links through", async () => {
  const document = makeFakeDocument({ body: new FakeNode("body") });
  const opened: string[] = [];
  const make = (href: string) => {
    const anchor = new FakeNode("a");
    anchor.setAttribute("href", href);
    anchor.href = href;
    return anchor;
  };
  let prevented = 0;
  const event = (target: FakeNode) => toDom({ target, button: 0, preventDefault() { prevented += 1; } });
  const evil = "https://" + toASCII("аpple.com") + "/login";
  assert.equal(interceptSuspiciousLink(event(make(evil)), document, { currentHost: "wempos-forum.com", open: (u) => opened.push(u) }), true);
  assert.equal(prevented, 1);
  const warning = findByClass(asFake(document.body), "link-warning");
  assert.ok(warning, "the interstitial is shown");
  assert.match(warning.textContent, /xn--pple-43d\.com/);
  assert.equal(opened.length, 0, "nothing opens until the reader chooses");
  assert.equal(interceptSuspiciousLink(event(make("https://example.com/")), document, { currentHost: "wempos-forum.com" }), false);
  assert.equal(interceptSuspiciousLink(event(make("/posts/1")), document, { currentHost: "wempos-forum.com" }), false);
  assert.equal(prevented, 1);
});

test("createLinkWarning: Continue opens the original href with noopener; Go back opens nothing", () => {
  const document = makeFakeDocument();
  const href = "https://" + toASCII("gοogle.com") + "/";
  const opened: string[] = [];
  const warning = createLinkWarning(document, href, analyzeHost(new URL(href).hostname), { open: (u) => opened.push(u) });
  findByClass(warning, "link-warning-back").dispatch("click");
  assert.equal(opened.length, 0);
  const again = createLinkWarning(document, href, analyzeHost(new URL(href).hostname), { open: (u) => opened.push(u) });
  findByClass(again, "link-warning-continue").dispatch("click");
  assert.deepEqual(opened, [href]);
  assert.equal(again.getAttribute("role"), "alertdialog");
});

// ---------------------------------------------------------------- strong language (retired)

test("the Hide strong language setting is gone from the client; render.js carries exactly one reader-safety hook", () => {
  const render = read("public/js/render.js");
  assert.equal(render.match(/(?<!function )applyReaderSafety\(/g)?.length, 1);
  assert.throws(() => read("public/js/strong-language.js"), /ENOENT/);
  for (const file of ["public/js/render.js", "public/js/chat-widget-gifs.js", "public/js/routes/feed.js", "public/styles.css", "public/index.html", "public/js/vendor-cdn.js"]) {
    assert.doesNotMatch(read(file), /strong-language|StrongLanguage|bad-words-next/, file);
  }
  assert.equal(VENDOR_PINS.some(([path]) => path.startsWith("bad-words-next/")), false);
});

// ---------------------------------------------------------------- language hint

test("lang-detect mirrors the constant and detects common languages offline", async () => {
  assert.equal(LANG_DETECT_MIN_CHARS, constants.LANG_DETECT_MIN_CHARS);
  assert.equal(await detectLanguage("The quick brown fox jumps over the lazy dog while everyone watches the sunset."), "en");
  assert.equal(await detectLanguage("El rápido zorro marrón salta sobre el perro perezoso mientras todos miran la puesta de sol."), "es");
  assert.equal(await detectLanguage("Мы с друзьями вчера вечером долго обсуждали, какие книги стоит прочитать этим летом, и ничего не решили."), "ru");
  assert.equal(await detectLanguage("Le renard brun rapide saute par-dessus le chien paresseux pendant que tout le monde regarde."), "fr");
  assert.equal(await detectLanguage("too short"), null);
  assert.equal(await detectLanguage("```\nconst x = 1; const y = 2; const z = 3; return x + y + z;\n```"), null, "code is not prose");
});

test("applyPostLanguage sets lang on the body element only when confident", async () => {
  const article = new FakeNode("div");
  await applyPostLanguage(toDom(article), "Der schnelle braune Fuchs springt über den faulen Hund, während alle zuschauen.");
  assert.equal(article.getAttribute("lang"), "de");
  const short = new FakeNode("div");
  await applyPostLanguage(toDom(short), "ok!");
  assert.equal(short.getAttribute("lang"), null);
});

// ---------------------------------------------------------------- link preview card

function linkParagraph(document: unknown, href: string, label = href) {
  const p = new FakeNode("p");
  p.className = "post-body";
  const anchor = new FakeNode("a");
  anchor.setAttribute("href", href);
  anchor.href = href;
  anchor.textContent = label;
  p.append(anchor);
  return p;
}

test("standaloneLink: only a paragraph that is exactly one external https link", () => {
  const document = makeFakeDocument();
  assert.ok(standaloneLink(toDom(linkParagraph(document, "https://example.com/a")), "wempos-forum.com"));
  assert.equal(standaloneLink(toDom(linkParagraph(document, "http://example.com/a")), "wempos-forum.com"), null);
  assert.equal(standaloneLink(toDom(linkParagraph(document, "/posts/3")), "wempos-forum.com"), null);
  assert.equal(standaloneLink(toDom(linkParagraph(document, "https://wempos-forum.com/posts/3")), "wempos-forum.com"), null);
  const mixed = linkParagraph(document, "https://example.com/a");
  mixed.append(document.createTextNode(" and more words"));
  assert.equal(standaloneLink(toDom(mixed), "wempos-forum.com"), null);
});

test("addPreviewButtons: nothing is fetched until the reader clicks; the card has no image", async () => {
  const document = makeFakeDocument();
  const article = new FakeNode("article");
  article.append(linkParagraph(document, "https://example.com/a"));
  const requests: string[] = [];
  const request = async (path: string) => {
    requests.push(path);
    return { ok: true, preview: { url: "https://example.com/a", host: "example.com", title: "T", description: "D", siteName: "S" } };
  };
  assert.equal(addPreviewButtons(document, toDom(article), { request, currentHost: "wempos-forum.com" }), 1);
  assert.equal(requests.length, 0, "explicit network action only");
  await (findByClass(article, "link-preview-show") ?? assert.fail("no preview button")).fire("click");
  assert.deepEqual(requests, ["/api/link-preview?url=" + encodeURIComponent("https://example.com/a")]);
  const card = findByClass(article, "link-preview-card");
  assert.ok(card);
  assert.equal(card.querySelector("img"), null);
  assert.match(card.textContent, /T/);
  const link = card.querySelector("a") ?? assert.fail("no card link");
  assert.equal(link.getAttribute("rel"), "noopener noreferrer nofollow ugc");
});

test("addPreviewButtons: a refused preview shows the translated fallback, not an error", async () => {
  const document = makeFakeDocument();
  const article = new FakeNode("article");
  article.append(linkParagraph(document, "https://example.com/b"));
  addPreviewButtons(document, toDom(article), { request: async () => ({ ok: false }), currentHost: "wempos-forum.com" });
  await (findByClass(article, "link-preview-show") ?? assert.fail("no preview button")).fire("click");
  assert.ok(findByClass(article, "link-preview-unavailable"));
  assert.equal(findByClass(article, "link-preview-card"), null);
});

// ---------------------------------------------------------------- i18n

const SAFETY_KEYS = [
  "safety.linkWarningTitle", "safety.linkWarningBody",
  "safety.linkWarningDomain", "safety.linkWarningBack", "safety.linkWarningContinue",
  "safety.previewShow", "safety.previewUnavailable", "safety.previewLabel",
];

test("every locale carries the safety.* keys as one contiguous block, translated", () => {
  const files = readdirSync(new URL("public/locales/", ROOT)).filter((name) => name.endsWith(".json"));
  const en = JSON.parse(read("public/locales/en.json"));
  for (const file of files) {
    const table = JSON.parse(read("public/locales/" + file));
    const keys = Object.keys(table);
    const safety = keys.filter((key) => key.startsWith("safety."));
    assert.deepEqual([...safety].sort(), [...SAFETY_KEYS].sort(), file);
    const first = keys.indexOf(safety[0] ?? "");
    assert.deepEqual(keys.slice(first, first + safety.length), safety, file + ": contiguous");
    for (const key of SAFETY_KEYS) assert.ok(String(table[key]).trim(), file + " " + key);
    assert.match(table["safety.linkWarningDomain"], /\{domain\}/, file);
    if (file !== "en.json" && !mayKeepEnglish(file)) {
      const same = SAFETY_KEYS.filter((key) => table[key] === en[key]).length;
      assert.ok(same <= 2, file + ": " + same + " strings left in English");
    }
  }
});
