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

// The small print of an answer: status, headers, cookies and codes, the way a
// program sees them. Asked from outside a page, so no browser cache helps out.
/* global document */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { Person, closeBrowser } from "./browser.js";
import { asks, newMember, putPosts } from "./deep-read-kit.js";
import { outside as ask } from "./deep-server2-kit.js";
import { withPeople } from "./deep-staff-kit.js";
import { eventually, unique } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const send = (path, body) => ask(path, { method: "POST", headers: { "Content-Type": "application/json" }, body });

// Every way to ask for one version of a document. Another spec may post in
// between, and then the feed really is another one: start over with that.
async function askedEveryWay(path, triesLeft = 8) {
  const first = await ask(path);
  const etag = first.header("ETag");
  const answers = {
    first, etag,
    again: await ask(path, { headers: { "If-None-Match": etag } }),
    reloaded: await ask(path, { headers: { "If-None-Match": etag, "Cache-Control": "no-cache" } }),
    other: await ask(path, { headers: { "If-None-Match": 'W/"something-else"' } }),
    head: await ask(path, { method: "HEAD" }),
  };
  if ((await ask(path)).header("ETag") === etag) return answers;
  assert.ok(triesLeft > 1, `${path} is never the same twice`);
  return askedEveryWay(path, triesLeft - 1);
}

test("documents may be read from anywhere and cost nothing twice; a reload always gets the whole thing", async () => {
  for (const path of ["/feed.xml", "/llms.txt", "/openapi.json"]) {
    const { first, etag, again, reloaded, other, head } = await askedEveryWay(path);
    assert.deepEqual([first.status, first.header("Access-Control-Allow-Origin")], [200, "*"], path);
    assert.match(etag, /^W\/"[0-9a-f]{32}"$/, path);
    assert.deepEqual([again.status, again.text, again.header("ETag")], [304, "", etag], `${path}, the same as before`);
    assert.equal(reloaded.status, 200, `${path}, reloaded`);
    assert.equal(other.status, 200, `${path}, another version`);
    assert.deepEqual([head.status, head.text, head.header("ETag")], [200, "", etag], `${path}, only the head`);
  }
  assert.match(JSON.parse((await ask("/openapi.json")).text).info.title, /^\S.* public read API$/, "whose API it is");
});

test("a wrong address, a wrong method and a wrong body each get their own answer, with a code a program knows", async () => {
  const lost = await ask(`/${unique("nothing")}/here`);
  assert.deepEqual([lost.status, /text\/html/.test(lost.header("Content-Type"))], [404, true]);
  assert.equal((await ask("/signin")).status, 200);
  const missing = await ask("/api/posts/999999999");
  assert.deepEqual([missing.status, JSON.parse(missing.text).code], [404, "post_not_found"]);
  assert.equal(JSON.parse((await ask("/api/nothing-here")).text).code, "api_not_found");
  assert.deepEqual([(await ask("/emoji.css", { method: "POST" })).status, (await ask("/emoji.css")).status], [405, 200]);
  assert.equal((await ask("/emoji.css", { method: "POST" })).header("Allow"), "GET, HEAD");

  for (const door of ["/mcp", "/a2a"]) {
    const { status, text } = await send(door, "{ not json");
    const { id, error } = JSON.parse(text);
    assert.deepEqual([status, id, error.code], [200, null, -32700], `${door}, no JSON`);
    assert.equal(JSON.parse((await send(door, '{"jsonrpc":"1.0","id":1}')).text).error.code, -32600, `${door}, no request`);
  }
  const { migrations } = JSON.parse((await ask("/api/version/schema")).text);
  assert.ok(migrations.length > 100 && migrations[0] < migrations.at(-1), `${migrations[0]} comes before ${migrations.at(-1)}`);
  assert.deepEqual(migrations, [...migrations].sort(), "in order");

  // A page of its own that only the forum itself may put in a frame.
  const sealed = await ask("/polytoria-sandbox");
  assert.deepEqual([sealed.status, sealed.header("X-Frame-Options")], [200, "SAMEORIGIN"]);
  assert.match(sealed.header("Content-Security-Policy"), /sandbox allow-scripts$/);
  assert.equal((await ask("/signin")).header("X-Frame-Options"), "DENY");
});

test("a session cookie is out of reach for scripts, a guest's token is long, and a body has a limit", async () => {
  const { person: me } = await newMember("cookies");
  const visitor = await Person.open("cookies-visitor");
  await withPeople("cookies", [me, visitor], async () => {
    await visitor.goto("/about");
    for (const who of [me, visitor]) {
      const jar = (await who.page.context().cookies()).filter(({ name }) => /session/i.test(name));
      assert.ok(jar.length > 0, `${who.name} has a session`);
      for (const cookie of jar) assert.deepEqual([cookie.httpOnly, cookie.sameSite], [true, "Lax"], cookie.name);
      assert.ok(!(await who.page.evaluate(() => document.cookie)).includes(jar[0].name));
    }
    assert.match((await asks(visitor, "GET", "/api/session")).csrfToken, /^[0-9a-f]{40}$/);
    await asks(me, "PUT", "/api/me/pronouns", { pronouns: "they/them", more: "x".repeat(17 * 1024) }, 413);
    await asks(me, "PUT", "/api/me/pronouns", { pronouns: "they/them", more: "x".repeat(15 * 1024) });
    const wrong = await asks(me, "PATCH", "/api/me/push", {}, 405);
    assert.equal(wrong.code, "method_not_supported");
  });
});

test("the page without scripts: quotes stay quotes, marks from a post are no tags, and a guest gets the board they asked for", async () => {
  const { person: me, id } = await newMember("paper");
  await withPeople("paper", [me], async () => {
    const tag = unique("paper");
    const [help, general] = await putPosts([
      { by: id, body: `${tag} first\n\n> a quote\n\n<b>${tag}</b> & "so"`, board: "help" }, { by: id, body: `${tag} elsewhere`, board: "general" },
    ]);
    const { text } = await ask(`/posts/${help}`, { headers: { "User-Agent": "Mozilla/5.0", Accept: "text/html" } });
    const painted = text.slice(text.indexOf("first-screen"));
    assert.match(painted, /<blockquote[^>]*>[\s\S]{0,200}a quote/);
    assert.ok(painted.includes(`&lt;b&gt;${tag}&lt;/b&gt;`), "the marks are text");
    assert.ok(!text.includes(`<b>${tag}`), "a tag from a post is in the page");

    const listed = async (board) => JSON.parse((await ask(`/api/posts?board=${board}`)).text).posts;
    const [first, second] = [await listed("help"), await listed("general")];
    assert.ok(first.length > 0 && second.length > 0);
    assert.deepEqual([[...new Set(first.map(({ board }) => board))], [...new Set(second.map(({ board }) => board))]], [["help"], ["general"]]);
    assert.ok(general > help);
  });
});

test("what robots ask for is counted", async () => {
  const total = async () => {
    const [{ rows: [row] }] = await changeRows(["SELECT COALESCE(SUM(requests), 0) AS requests, COALESCE(SUM(rows_read), 0) AS read FROM crawler_budget"]);
    return [Number(row.requests), Number(row.read)];
  };
  const [before] = await total();
  // The tally goes to the database once per 25.
  await Promise.all(Array.from({ length: 30 }, () => ask("/robots.txt", { headers: { "User-Agent": "testbot" } })));
  await eventually("the robots' requests are in the day's row", async () => (await total())[0] > before);
});
