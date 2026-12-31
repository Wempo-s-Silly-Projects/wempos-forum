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

// Formatted text, quotes, links to share, and the live connection.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { stripVTControlCharacters } from "node:util";
import { glance } from "../src/browse.js";
import { Forum } from "../src/forum.js";
import { quoteLine, sharePage } from "../src/pass-on.js";
import { drawText, tint, fitLine, wrap } from "../src/text.js";

const plain = (text, options) => drawText(text, options).map(stripVTControlCharacters);

test("a post looks like it does on the website, as far as a terminal can", () => {
  assert.deepEqual(plain("# hi\n\n**a** *b* ~~c~~ `d`\n- one\n- two\n\n> said"), ["hi", "", "a b c d", "• one", "• two", "", "│ said"]);
  assert.deepEqual(drawText("**a** `d`"), ["\u001b[1ma\u001b[22m \u001b[33md\u001b[39m"]);
  assert.deepEqual(plain("- [ ] milk\n- [x] bread"), ["• ☐ milk", "• ☑ bread"]);
  assert.deepEqual(plain("```js\nconst a = 1; // hm\n```"), ["  js", "    const a = 1; // hm"]);
  assert.match(drawText("```js\nconst a = 1;\n```")[1], /\u001b\[35mconst\u001b\[39m a = \u001b\[33m1/); // eslint-disable-line no-control-regex
});

test("a link's address always shows", () => {
  assert.deepEqual(plain("[your bank](https://evil.example/x)"), ["your bank (https://evil.example/x)"]);
  assert.deepEqual(plain("https://ok.example/"), ["https://ok.example/"]);
  assert.match(plain("[x](https://аpple.com/)")[0], /careful, that's really xn--/);
});

test("spoilers stay covered until you ask", () => {
  for (const text of ["||the dog lives||", "# ||the dog lives||", "> **a** ||the dog lives||", "- ||the dog lives||"]) {
    assert.ok(!plain(text).join("").includes("dog"), text);
    assert.ok(plain(text, { spoilers: true }).join("").includes("the dog lives"), text);
  }
});

test("a spoiler that taking out a footnote or a box uncovers stays covered", () => {
  const sneaky = ["**so ^[||SECRET||] yes**", "the `thing\n[details=ending]\n||SECRET||\n[/details]\nand `that", "`a [^1]\n[^1]: ||SECRET||\nb` [^1]"];
  for (const text of sneaky) assert.ok(!plain(text).join("").includes("SECRET"), text);
});

test("only an ansi block brings colours along, and nothing brings orders", () => {
  const nasty = "\u001b]0;x\u0007\u001b[2J\u009b31m\u202e";
  assert.deepEqual(drawText("```ansi\n\u001b[31mred\u001b[2J\n```")[1], "    \u001b[31mred[2J\u001b[0m");
  for (const text of [nasty, `\`${nasty}\``, `# ${nasty}`, `\`\`\`${nasty}\n${nasty}\n\`\`\``, `[${nasty}](https://a.example)`, `||${nasty}||`]) {
    // eslint-disable-next-line no-control-regex
    assert.doesNotMatch(drawText(text, { spoilers: true }).join("\n").replace(/\u001b\[[\d;]*m/g, ""), /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202e]/);
  }
});

test("a cut line keeps its looks and its width", () => {
  const pieces = wrap("\u001b[1mone two three\u001b[22m four", 8);
  assert.deepEqual(pieces.map(stripVTControlCharacters), ["one two ", "three ", "four"]);
  assert.ok(pieces[1].startsWith("\u001b[1m") && pieces[0].endsWith("\u001b[0m"));
  assert.equal(tint("Ann", "#ff8800"), "\u001b[38;2;255;136;0mAnn\u001b[39m");
  assert.equal(tint("Ann", "red;2J"), "Ann");
});

const POST = { id: 5, body: "one\n\ntwo ||secret|| three", visibility: "public", publicLevel: 0, parent: null, author: { username: "Bob" } };

test("quotes are the website's", () => {
  assert.match(quoteLine(POST), /^> @Bob: one two ▒+ three\n$/);
  assert.equal(quoteLine(POST, "one  two"), "> @Bob: one two\n");
  assert.equal(quoteLine({ ...POST, body: "a".repeat(200) }), `> @Bob: ${"a".repeat(120)}…\n`);
  assert.throws(() => quoteLine(POST, "secret"), /isn't in the post/);
});

test("sharing gives the website's links, and only for what everyone can see", () => {
  const url = "https://forum.test/posts/5";
  assert.equal(sharePage("reddit", POST, url), "https://www.reddit.com/submit?url=https%3A%2F%2Fforum.test%2Fposts%2F5&title=one");
  assert.match(sharePage("mastodon", POST, url, "mastodon.social"), /^https:\/\/mastodon\.social\/share\?text=one\+https/);
  assert.throws(() => sharePage("mastodon", POST, url, "evil.example/x?"), /which mastodon server/);
  assert.throws(() => sharePage("x", { ...POST, publicLevel: 1 }, url), /not everyone/);
});

test("a post says who's talking", () => {
  const by = (id, likeCount = 0) => ({ author: { id, username: `m${id}` }, likeCount });
  assert.equal(glance({ ...by(1), replies: [by(2, 1), by(2)] }), "2 people talking");
  assert.equal(glance({ ...by(1), replies: [by(2, 1), by(3, 4)] }), "3 people talking · top reply by m3, 4 likes");
});

/** A live connection that greets, and never says or answers anything else. */
async function startHub(t) {
  const sockets = [];
  const hub = { asked: [] };
  hub.said = new Promise((resolve) => { hub.hear = resolve; });
  const server = createServer().on("upgrade", (request, socket) => {
    hub.asked.push(request);
    sockets.push(socket);
    const key = createHash("sha1").update(`${request.headers["sec-websocket-key"]}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`);
    const text = Buffer.from('{"t":"hello","unread":2}');
    socket.write(Buffer.concat([Buffer.from([0x81, text.length]), text]));
    socket.on("error", () => {}).once("data", (data) => hub.hear(Buffer.from(data.subarray(6)).map((byte, index) => byte ^ data[2 + (index % 4)]).toString()));
  });
  await new Promise((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  t.after(() => { for (const socket of sockets) socket.destroy(); server.close(); });
  return Object.assign(hub, { site: `http://127.0.0.1:${server.address().port}` });
}

test("the live connection says who's asking and hears what's new", async (t) => {
  const hub = await startHub(t);
  const forum = new Forum(hub.site, { kept: { cookie: "abc" } });
  let live;
  const hello = await new Promise((resolve) => { live = forum.listen(resolve); live.watch(7); });
  assert.equal(hello.unread, 2);
  assert.ok(live.isOn());
  assert.equal(await hub.said, '{"watch":7}');
  const [{ url, headers }] = hub.asked;
  assert.equal(url, "/api/live");
  assert.equal(headers.origin, hub.site);
  assert.match(headers.cookie, /=abc$/);
  live.stop();
});

test("a live connection that went silent is off, so the slow looks take over", async (t) => {
  const hub = await startHub(t);
  const forum = new Forum(hub.site, { silenceMs: 100 });
  let live;
  await new Promise((resolve) => { live = forum.listen(resolve); });
  assert.ok(live.isOn());
  await new Promise((resolve) => { setTimeout(resolve, 300); });
  assert.ok(!live.isOn());
  live.stop();
});

test("a long line stays moved in", () => {
  assert.deepEqual(fitLine("  one two three", 9), ["  one ", "  two ", "  three"]);
  assert.deepEqual(fitLine("short", 9), ["short"]);
});
