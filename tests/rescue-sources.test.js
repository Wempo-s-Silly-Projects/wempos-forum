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

// Saved pages out of everything people save them in (.warc, .wacz, .zip,
// .tar, .mht, .html). Every archive is made here; hosts and texts are made up.
import assert from "node:assert/strict";
import test from "node:test";
import { crc32, deflateRawSync, deflateSync, gzipSync } from "node:zlib";
import { addressFromPath } from "../public/js/import-readers/pages/address.js";
import { decodePage } from "../public/js/import-readers/pages/charset.js";
import { gunzip, inflateRaw, Lookahead } from "../public/js/import-readers/pages/inflate.js";
import { openSaved, openSavedMedia } from "../public/js/import-readers/pages/sources.js";

const SITE = "http://forum.example/";
const DATE = "2018-03-05T10:41:00Z";
const AT = Date.parse(DATE) / 1000;
const buf = (x) => (typeof x === "string" ? Buffer.from(x) : Buffer.from(x));
const page = (text, head = "") => `<!DOCTYPE html><html><head>${head}</head><body><p>${text}</p></body></html>`;
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), Buffer.from("pixels")]);

/** A file as the browser gives it, in small pieces. */
function file(name, data, piece = 777) {
  const bytes = buf(data);
  return {
    name, size: bytes.length,
    stream() {
      let at = 0;
      return new ReadableStream({
        pull(c) {
          if (at >= bytes.length) return c.close();
          c.enqueue(new Uint8Array(bytes.subarray(at, at + piece)));
          at += piece;
        },
      });
    },
  };
}

async function open(files, options = {}) {
  const skipped = [];
  const pages = [];
  const onSkip = (reason) => skipped.push(reason);
  for await (const p of openSaved([files].flat(), { onSkip, ...options })) pages.push(p);
  return { pages, skipped, texts: pages.map((p) => /<p>(.*?)<\/p>/s.exec(p.html)?.[1]) };
}

function http(body, { status = "200 OK", type = "text/html; charset=utf-8", more = [] } = {}) {
  return Buffer.concat([buf([`HTTP/1.1 ${status}`, `Content-Type: ${type}`, ...more, "", ""].join("\r\n")), buf(body)]);
}

let recordNo = 0;
function record(url, block, { type = "response", version = "1.0", contentType = "application/http; msgtype=response", date = DATE, more = [], length } = {}) {
  const data = buf(block);
  recordNo += 1;
  const head = [
    `WARC/${version}`, `WARC-Type: ${type}`, `WARC-Record-ID: <urn:uuid:${recordNo}>`, `WARC-Target-URI: ${url}`,
    `WARC-Date: ${date}`, `Content-Type: ${contentType}`, ...more, `Content-Length: ${length ?? data.length}`, "", "",
  ];
  return Buffer.concat([buf(head.join("\r\n")), data, buf("\r\n\r\n")]);
}

const saved = (path, text, http_ = {}, rec = {}) => record(SITE + path, http(page(text), http_), rec);
const members = (records) => Buffer.concat(records.map((r) => gzipSync(r)));

function zip(entries) {
  const files = [];
  const list = [];
  let offset = 0;
  for (const e of entries) {
    const name = buf(e.name);
    const packed = e.store ? buf(e.data) : deflateRawSync(buf(e.data));
    const flags = (e.locked ? 1 : 0) | (e.streamed ? 8 : 0);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(flags, 6);
    head.writeUInt16LE(e.store ? 0 : 8, 8);
    if (!e.streamed) head.writeUInt32LE(packed.length, 18);
    head.writeUInt16LE(name.length, 26);
    const after = Buffer.alloc(e.streamed ? 16 : 0);
    files.push(head, name, packed, after);
    const extra = Buffer.alloc(9);
    extra.writeUInt16LE(0x5455, 0);
    extra.writeUInt16LE(5, 2);
    extra.writeUInt8(1, 4);
    extra.writeUInt32LE(e.time ?? AT, 5);
    const row = Buffer.alloc(46);
    row.writeUInt32LE(0x02014b50, 0);
    row.writeUInt16LE(flags, 8);
    row.writeUInt16LE(e.store ? 0 : 8, 10);
    row.writeUInt32LE(crc32(buf(e.data)), 16);
    row.writeUInt32LE(packed.length, 20);
    row.writeUInt32LE(buf(e.data).length, 24);
    row.writeUInt16LE(name.length, 28);
    row.writeUInt16LE(extra.length, 30);
    row.writeUInt32LE(offset, 42);
    list.push(row, name, extra);
    offset += 30 + name.length + packed.length + after.length;
  }
  const rows = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(rows.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...files, rows, end]);
}

function tar(entries) {
  const out = [];
  for (const e of entries) {
    const data = buf(e.data);
    const head = Buffer.alloc(512);
    head.write(e.name, 0);
    head.write(`${data.length.toString(8).padStart(11, "0")} `, 124);
    head.write(`${(e.time ?? AT).toString(8).padStart(11, "0")} `, 136);
    head.write("        ", 148);
    head.write("0", 156);
    head.write("ustar\0" + "00", 257);
    head.write(`${head.reduce((n, x) => n + x, 0).toString(8).padStart(6, "0")}\0 `, 148);
    out.push(head, data, Buffer.alloc((512 - (data.length % 512)) % 512));
  }
  return Buffer.concat([...out, Buffer.alloc(1024)]);
}

test("a .warc and a .warc.gz give the same pages, with address and time", async () => {
  const records = [
    record("", "software: made up", { type: "warcinfo", contentType: "application/warc-fields" }),
    record(`<${SITE}viewtopic.php?t=1>`, "GET / HTTP/1.1\r\n\r\n", { type: "request", contentType: "application/http; msgtype=request" }),
    record(`<${SITE}viewtopic.php?t=1>`, http(page("one"))),
    saved("style.css", "no", { type: "text/css" }),
    saved("old", "moved", { status: "301 Moved" }),
    saved("gone", "gone", { status: "404 Not Found" }),
    saved("viewtopic.php?t=2", "two", {}, { version: "1.1", date: "2018-03-05T10:41:00.123456Z" }),
    record(`${SITE}saved.html`, page("three"), { type: "resource", contentType: "text/html" }),
  ];
  const all = Buffer.concat(records);
  for (const [name, data] of [["a.warc", all], ["a.warc.gz", members(records)], ["whole.warc.gz", gzipSync(all)]]) {
    const { pages, skipped, texts } = await open(file(name, data));
    assert.deepEqual(texts, ["one", "two", "three"], name);
    assert.deepEqual(skipped, []);
    assert.deepEqual(pages[0], { url: `${SITE}viewtopic.php?t=1`, html: page("one"), at: AT, from: name });
    assert.equal(pages[1].at, AT);
  }
});

test("a page that said no comes out with its status", async () => {
  const { pages } = await open(file("a.warc", Buffer.concat([
    saved("a", "no entry", { status: "403 Forbidden" }), saved("b", "sign in", { status: "401 Unauthorized" }), saved("c", "broken", { status: "500 Oops" }),
  ])));
  assert.deepEqual(pages.map((p) => p.status), [403, 401]);
});

test("chunked and packed bodies are undone; brotli is counted", async () => {
  const chunks = (data) => Buffer.concat([...Array.from({ length: Math.ceil(data.length / 20) }, (_, i) => {
    const part = data.subarray(i * 20, i * 20 + 20);
    return Buffer.concat([buf(`${part.length.toString(16)}\r\n`), part, buf("\r\n")]);
  }), buf("0\r\n\r\n")]);
  const chunked = "Transfer-Encoding: chunked";
  const body = buf(page("packed"));
  const { texts, skipped } = await open(file("a.warc.gz", members([
    record(`${SITE}1`, http(chunks(body), { more: [chunked] })),
    record(`${SITE}2`, http(chunks(gzipSync(body)), { more: [chunked, "Content-Encoding: gzip"] })),
    record(`${SITE}3`, http(deflateSync(body), { more: ["Content-Encoding: deflate"] })),
    record(`${SITE}4`, http(deflateRawSync(body), { more: ["Content-Encoding: deflate"] })),
    record(`${SITE}5`, http(body, { more: [chunked, "Content-Encoding: gzip"] })),
    record(`${SITE}6`, http(body, { more: ["Content-Encoding: br"] })),
    record(`${SITE}7`, http(Buffer.from([1, 2, 3]), { more: ["Content-Encoding: br"] })),
    record(`${SITE}8`, http(gzipSync(body).subarray(0, -9), { more: ["Content-Encoding: gzip"] })),
  ])));
  assert.deepEqual(texts.slice(0, 6), Array(6).fill("packed"));
  assert.equal(texts.length, 7);
  assert.deepEqual(skipped, ["br"]);
});

test("a damaged record costs only itself", async () => {
  const noise = Array.from({ length: 3000 }, (_, i) => ((i * 7919) % 1000).toString(36)).join(" ");
  const records = ["one", "two", "three", "four"].map((t) => saved(t, `${t}</p>${noise}`));
  const packed = records.map((r) => gzipSync(r));
  const hurt = Buffer.from(packed[1]);
  hurt[Math.floor(hurt.length / 2)] ^= 0x55;
  const flipped = Buffer.from(packed[1]);
  flipped[flipped.length - 7] ^= 1;
  const cases = {
    "a wrong byte": [[packed[0], hurt, packed[2], packed[3]], ["one", "three", "four"], ["damaged"]],
    "a wrong checksum": [[packed[0], flipped, packed[2], packed[3]], ["one", "three", "four"], ["damaged"]],
    "a member cut in half": [[packed[0], packed[1].subarray(0, 900), packed[2], packed[3]], ["one", "three", "four"], ["damaged"]],
    "a file cut short": [[packed[0], packed[1].subarray(0, 900)], ["one"], ["cut-short"]],
    "a first page that's gone": [[hurt, packed[0]], ["one"], ["damaged"]],
    "no gzip mark at the start": [[Buffer.alloc(9, 7), packed[0]], ["one"], ["damaged"]],
    "padding at the end": [[...packed, Buffer.alloc(700)], ["one", "two", "three", "four"], []],
  };
  for (const [what, [parts, want, reasons]] of Object.entries(cases)) {
    const { texts, skipped } = await open(file("a.warc.gz", Buffer.concat(parts)));
    assert.deepEqual(texts, want, what);
    assert.deepEqual(skipped, reasons, what);
  }
  const plain = await open(file("a.warc", Buffer.concat([
    records[0], saved("x", "too long", {}, { length: 5000 }), records[2], saved("y", "too short", {}, { length: 90 }), records[3], records[1].subarray(0, 800),
  ])));
  assert.deepEqual(plain.texts, ["one", "three", "four"]);
  assert.deepEqual(plain.skipped, ["damaged", "damaged", "cut-short"]);
});

test("a revisit under another address gets the page it points at", async () => {
  const digest = "WARC-Payload-Digest: sha1:AAA";
  const revisit = (path, more = [digest]) => record(SITE + path, http("", {}), { type: "revisit", date: "2019-01-01T00:00:00Z", more });
  const first = file("1.warc.gz", members([saved("t=1", "same", {}, { more: [digest] })]));
  const second = file("2.warc.gz", members([revisit("t=1"), revisit("p=9"), revisit("lost", ["WARC-Payload-Digest: sha1:BBB"])]));
  for (const files of [[first, second], [second, first]]) {
    const { pages, texts, skipped } = await open(files);
    assert.deepEqual(texts, ["same", "same"]);
    assert.deepEqual(pages[1], { ...pages[0], url: `${SITE}p=9`, at: Date.parse("2019-01-01T00:00:00Z") / 1000, from: "2.warc.gz" });
    assert.deepEqual(skipped, ["revisit"]);
  }
});

test("a .wacz", async () => {
  const { texts, pages } = await open(file("site.wacz", zip([
    { name: "archive/data.warc.gz", data: members([saved("a", "one"), saved("b", "two")]), store: true, streamed: true },
    { name: "pages/pages.jsonl", data: "{}" },
    { name: "datapackage.json", data: "{}" },
  ])));
  assert.deepEqual(texts, ["one", "two"]);
  assert.equal(pages[0].from, "site.wacz/archive/data.warc.gz");
});

const FOLDER = [
  { name: "mirror/forum.example/viewtopic.php@f=1&t=2.html", data: page('two</p><a href="viewtopic.php@f=1&amp;t=3.html#p5">x</a><a href="viewtopic.php%3Ff=1&amp;t=4.html">y</a><a href="index.html">z</a>') },
  { name: "mirror/forum.example/index.html", data: page("home") },
  { name: "mirror/forum.example/viewtopic.php@f=1&t=5", data: page("no ending") },
  { name: "mirror/forum.example/style.css", data: "<html>" },
  { name: "mirror/hts-cache/new.zip", data: zip([{ name: "http://forum.example/x", data: page("second copy") }]) },
  { name: "mirror/forum.example/img/a.png", data: PNG },
];

test("a mirrored folder in a .zip, .tar and .tar.gz", async () => {
  for (const [name, data] of [["m.zip", zip(FOLDER)], ["m.tar", tar(FOLDER)], ["m.tar.gz", gzipSync(tar(FOLDER))], ["cut.zip", zip(FOLDER).subarray(0, -60)]]) {
    const { pages, texts, skipped } = await open(file(name, data));
    assert.deepEqual(texts, ["two", "home", "no ending"], name);
    assert.deepEqual(pages.map((p) => p.url), [`${SITE}viewtopic.php?f=1&t=2`, SITE, `${SITE}viewtopic.php?f=1&t=5`]);
    assert.deepEqual(pages.map((p) => p.at), Array(3).fill(name === "cut.zip" ? null : AT));
    assert.deepEqual(skipped, name === "cut.zip" ? ["damaged"] : []);
    assert.match(pages[0].html, /href="viewtopic.php\?f=1&amp;t=3#p5".*href="viewtopic.php\?f=1&amp;t=4".*href="\.\/"/);
  }
});

test("a folder picked in the browser", async () => {
  const files = FOLDER.map((e) => ({ ...file(e.name.split("/").pop(), e.data), webkitRelativePath: e.name }));
  const { pages } = await open(files);
  assert.equal(pages[0].url, `${SITE}viewtopic.php?f=1&t=2`);
});

test("a damaged or locked file in a .zip costs only itself", async () => {
  const data = zip([{ name: "forum.example/a.html", data: page("a".repeat(50)) }, { name: "forum.example/b.html", data: page("b") }, { name: "forum.example/c.html", data: page("c"), locked: true }]);
  data.fill(0xff, 30 + 20 + 5, 30 + 20 + 30);
  const { texts, skipped } = await open(file("m.zip", data));
  assert.deepEqual(texts, ["b"]);
  assert.deepEqual(skipped, ["damaged", "password"]);
});

test("a damaged header in a .tar costs only that file", async () => {
  const data = tar(["a", "b", "c"].map((x) => ({ name: `forum.example/${x}.html`, data: page(x) })));
  data[1024 + 130] ^= 1;
  const { texts, skipped } = await open(file("m.tar", data));
  assert.deepEqual(texts, ["a", "c"]);
  assert.deepEqual(skipped, ["damaged"]);
});

test("addresses out of paths", () => {
  const cases = {
    "www.forum.example/forum/viewtopic.php?f=2&t=10.html": "http://www.forum.example/forum/viewtopic.php?f=2&t=10",
    "https/forum.example/index.php@topic=12.0.html": "https://forum.example/index.php?topic=12.0",
    "x/127.0.0.1+8101/showthread.php@5-a-title": "http://127.0.0.1:8101/showthread.php?5-a-title",
    "127.0.0.1:8101/index.php.html": "http://127.0.0.1:8101/index.php",
    "forum.example/topic-5.html": "http://forum.example/topic-5.html",
    "forum.example/index.php?%2Ftopic%2F5-a%2F.html": "http://forum.example/index.php?/topic/5-a/",
    "forum.example\\a\\index.html": "http://forum.example/a/",
    "forum.example/threads/a-title.5/page-2.html": "http://forum.example/threads/a-title.5/page-2",
    "backup.zip/forum/index.html": "",
    "Some topic.html": "",
  };
  for (const [path, url] of Object.entries(cases)) assert.equal(addressFromPath(path), url, path);
});

test("the notes programs leave in a page", async () => {
  const url = `${SITE}viewtopic.php?f=1&t=7`;
  const cases = [
    [`<!DOCTYPE html>\n<!-- saved from url=(0043)${url} -->\n${page("x")}`, url, null],
    [`<!DOCTYPE html> <html><!--\n Page saved with SingleFile \n url: ${url} \n saved date: Mon Mar 05 2018 11:41:00 GMT+0100 (Central European Standard Time)\n--><body><p>x</p>`, url, AT],
    [`<html>\n<!-- Mirrored from forum.example/viewtopic.php?f=1&t=7 by HTTrack Website Copier/3.x [XR&CO'2014], Mon, 05 Mar 2018 10:41:00 GMT -->\n<body><p>x</p><a href="viewtopic4d21.html?f=1&amp;t=8">y</a>`, url, AT],
    [page("x", `<link rel="canonical" href="${url.replace("&", "&amp;")}">`), url, null],
    [page("x", `<base href="${SITE}forum/">`), `${SITE}forum/`, null],
    [page("x"), "", null],
  ];
  for (const [html, want, at] of cases) {
    const { pages } = await open(file("Some topic.html", html));
    assert.equal(pages[0].url, want);
    assert.equal(pages[0].at, at);
    if (html.includes("HTTrack")) assert.match(pages[0].html, /href="viewtopic\.php\?f=1&amp;t=8"/);
  }
});

test("Wayback Machine pages get their old address, time and links back", async () => {
  const wrapped = (path) => `http://web.archive.org/web/20180305104100${path}`;
  const html = `<html><head><script src="//archive.example/x.js"></script><!-- End Wayback Rewrite JS Include --><title>t</title></head><body><!-- BEGIN WAYBACK TOOLBAR INSERT --><div>donate</div><!-- END WAYBACK TOOLBAR INSERT -->`
    + `<p>x</p><a href="/web/20180305104100/${SITE}viewtopic.php?t=2">a</a><img src="https://web.archive.org/web/20180305104100im_/${SITE}a.png"><a href="${SITE}b">b</a></body></html>`;
  const { pages } = await open([
    file("w.warc", Buffer.concat([
      record(wrapped(`id_/${SITE}t=1`), http(page("raw")), { date: "2026-01-01T00:00:00Z" }),
      record(wrapped(`/${SITE}t=1`), http(html), { date: "2026-01-01T00:00:00Z" }),
    ])),
    file("w.zip", zip([{ name: "web.archive.org/web/20180305104100/http:/forum.example/viewtopic.php@t=1.html", data: page("folder"), time: AT + 9 }])),
  ]);
  assert.deepEqual(pages.map((p) => p.url), [`${SITE}t=1`, `${SITE}t=1`, `${SITE}viewtopic.php?t=1`]);
  assert.deepEqual(pages.map((p) => p.at), [AT, AT, AT]);
  assert.equal(pages[1].html, `<html><head><title>t</title></head><body><p>x</p><a href="${SITE}viewtopic.php?t=2">a</a><img src="${SITE}a.png"><a href="${SITE}b">b</a></body></html>`);
});

test("an .mht with a picture, and its Date", async () => {
  const mht = (encoding, body) => [
    "From: <Saved by Blink>", `Snapshot-Content-Location: ${SITE}t=1`, "Subject: x", "Date: Mon, 5 Mar 2018 10:41:00 -0000", "MIME-Version: 1.0",
    'Content-Type: multipart/related;', '\ttype="text/html";', '\tboundary="--Made-Up--1"', "", "",
    "----Made-Up--1", "Content-Type: text/html; charset=windows-1252", `Content-Transfer-Encoding: ${encoding}`, `Content-Location: ${SITE}t=1`, "", body,
    "----Made-Up--1", "Content-Type: image/png", "Content-Transfer-Encoding: base64", `Content-Location: ${SITE}a.png`, "", PNG.toString("base64"),
    "----Made-Up--1", "Content-Type: text/html", "Content-Location: cid:frame@x", "", page("advert"),
    "----Made-Up--1--", "",
  ].join("\r\n");
  const quoted = page("caf=E9 =3D 5 and a long=\r\n line").replace("<html>", "<html>\r\n");
  const plain = Buffer.from(page("café = 5 and a long line"), "latin1").toString("base64").replace(/(.{76})/g, "$1\r\n");
  for (const data of [mht("quoted-printable", quoted), mht("base64", plain)]) {
    const { pages, texts } = await open(file("page.mhtml", data));
    assert.deepEqual(texts, ["café = 5 and a long line"]);
    assert.equal(pages[0].url, `${SITE}t=1`);
    assert.equal(pages[0].at, AT);
    const media = [];
    for await (const m of openSavedMedia([file("page.mhtml", data)], new Set([`${SITE}a.png`]))) media.push(m);
    assert.deepEqual(media.map((m) => [m.url, m.type, Buffer.compare(m.bytes, PNG)]), [[`${SITE}a.png`, "image/png", 0]]);
  }
});

test("character sets: header, page, BOM, or a guess", () => {
  const latin = (s) => new Uint8Array(Buffer.from(s, "latin1"));
  const utf8 = (s) => new Uint8Array(Buffer.from(s));
  assert.equal(decodePage(latin("é"), "iso-8859-1"), "é");
  assert.equal(decodePage(Uint8Array.of(0x80), "latin1"), "€");
  assert.equal(decodePage(utf8("é")), "é");
  assert.equal(decodePage(latin("é")), "é");
  assert.equal(decodePage(Uint8Array.of(...latin('<meta http-equiv="Content-Type" content="text/html; charset=windows-1251">'), 0xc6)).at(-1), "Ж");
  assert.equal(decodePage(latin("<meta charset=iso-8859-1>é"), "utf-8").at(-1), "é");
  assert.equal(decodePage(latin("<meta charset=made-up>é"), "none")?.at(-1), "é");
  assert.equal(decodePage(Uint8Array.of(0xff, 0xfe, 0xe9, 0)), "é");
  assert.equal(decodePage(utf8("\uFEFFé"), "iso-8859-1"), "é");
  assert.equal(decodePage(utf8("<meta charset=utf-16>é")).at(-1), "é");
});

test("pictures come from any archive, once, checked and not too big", async () => {
  const big = Buffer.concat([PNG, Buffer.alloc(1_800_000)]);
  const image = (path, data) => record(SITE + path, http(data, { type: "image/png" }));
  const files = [
    file("a.warc.gz", members([image("a.png", PNG), image("a.png", PNG), image("big.png", big), image("fake.png", buf(page("no"))), image("other.png", PNG)])),
    file("b.zip", zip([{ name: "forum.example/img/b.png", data: PNG }, { name: "My topic_files/c d.png", data: PNG }])),
  ];
  const wanted = new Set([`${SITE}a.png`, `${SITE}big.png`, `${SITE}fake.png`, "https://forum.example/img/b.png", `${SITE}x/My%20topic_files/c%20d.png`]);
  const got = [];
  const skipped = [];
  for await (const m of openSavedMedia(files, wanted, { onSkip: (r) => skipped.push(r) })) got.push(m.url);
  assert.deepEqual(got, [`${SITE}a.png`, "https://forum.example/img/b.png", `${SITE}x/My%20topic_files/c%20d.png`]);
  assert.deepEqual(skipped, ["too-big"]);
});

test("onBytes counts every byte once, and a file of no use is named", async () => {
  const files = [file("a.warc", saved("a", "one")), file("b.zip", zip(FOLDER)), file("notes.txt", "hello")];
  let bytes = 0;
  const { skipped } = await open(files, { onBytes: (n) => (bytes += n) });
  const size = files.reduce((n, f) => n + f.size, 0);
  assert.ok(bytes <= size && bytes > size - 700, `${bytes} of ${size}`);
  assert.deepEqual(skipped, ["no-pages"]);
});

test("a file that can't be read is an error, not a damaged page", async () => {
  const bad = { name: "a.warc", size: 9, stream: () => new ReadableStream({ pull: (c) => c.error(new Error("disk gone")) }) };
  await assert.rejects(open(bad), /disk gone/);
});

test("a big file never lands in memory", async () => {
  const filler = Buffer.alloc(4 * 1024 * 1024, "words and words ");
  const big = gzipSync(record(`${SITE}film`, http(filler, { type: "video/mp4" })));
  const one = gzipSync(saved("a", "one"));
  const ROUNDS = 40;
  const stream = () => {
    let i = 0;
    return new ReadableStream({ pull: (c) => (i < ROUNDS ? c.enqueue(new Uint8Array(i++ % 2 ? big : one)) : c.close()) });
  };
  let most = 0;
  let pages = 0;
  const base = process.memoryUsage().arrayBuffers;
  for await (const { url } of openSaved([{ name: "big.warc.gz", size: 0, stream }], { onBytes: () => (most = Math.max(most, process.memoryUsage().arrayBuffers - base)) })) pages += url === `${SITE}a` ? 1 : 0;
  assert.equal(pages, ROUNDS / 2);
  // 80 MB went by.
  assert.ok(most < 32 * 1024 * 1024, `${Math.round(most / 1048576)} MB held`);
});

test("inflate reads what zlib packs, at any level and in any pieces", async () => {
  let seed = 1;
  const next = () => (seed = (seed * 48271) % 2147483647);
  const inputs = [Buffer.alloc(0), Buffer.from("a"), Buffer.from("so many words, so many more words ".repeat(99)), Buffer.alloc(300_000, "ab"), Buffer.from(Array.from({ length: 200_000 }, () => next() & 255)), Buffer.from(Array.from({ length: 60_000 }, () => "etaoin shrdlu"[next() % 13]).join("") + "x".repeat(70_000))];
  for (const data of inputs) {
    for (const options of [{ level: 0 }, { level: 1 }, { level: 9 }, { strategy: 2 }, { strategy: 4 }]) {
      for (const piece of [1, 1000, 1 << 20]) {
        if (piece === 1 && data.length > 5000) continue;
        const packed = Buffer.concat([deflateRawSync(data, options), Buffer.from("tail")]);
        const input = new Lookahead(file("x", packed, piece).stream());
        const out = [];
        for await (const p of inflateRaw(input)) out.push(p);
        assert.equal(Buffer.compare(Buffer.concat(out), data), 0);
        assert.equal(Buffer.from(await input.exact(9)).toString(), "tail");
      }
    }
  }
  const joined = [];
  for await (const p of gunzip(new Lookahead(file("x", Buffer.concat([gzipSync("one "), gzipSync("two")])).stream()))) joined.push(p);
  assert.equal(Buffer.concat(joined).toString(), "one two");
});
