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

// What the server itself puts on a page and in a file: the first screen and
// the answers a page starts with, the papers for programs, and the addresses
// that lead somewhere else.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { guest, rpc, sends } from "./deep-app-kit.js";
import { BASE_URL, ADMIN_URL, closeBrowser, Person } from "./browser.js";
import { asks, newMember, now, putPosts, saysNo, textOf } from "./deep-read-kit.js";
import { firstAnswer, firstScreen } from "./deep-server1-kit.js";
import { freshForVisitors, unique } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const MARKDOWN = { accept: "text/markdown" };

test("the first screen: the open settings tab, five replies, ten cards, covered spoilers, the owner's crown, nothing for a banned name", async () => {
  const { person: me, username, id: mine } = await newMember("sfirst");
  const { person: other, username: otherName, id: otherId } = await newMember("sother");
  await other.close();
  await me.run("deep-server1-first-screen", async () => {
    const word = unique("first");
    const [post, theirs, ...more] = await putPosts([
      { by: mine, body: `${word} it ends with ||the butler did it||`, board: "showcase" },
      { by: otherId, body: `${word} somebody else's`, board: "showcase" },
      ...Array.from({ length: 10 }, (_, index) => ({ by: mine, body: `${word} number ${index}`, board: "showcase" })),
    ]);
    assert.equal(more.length, 10);
    await putPosts(Array.from({ length: 7 }, (_, index) => ({ by: otherId, body: `answer ${index}`, under: post, age: 10 - index })));

    const conversation = await firstScreen(me, `/posts/${post}`, [".replies-list > .post-card"]);
    assert.equal(conversation.found[0].length, 5, "five replies to start with");
    assert.ok(conversation.text.includes(word) && !conversation.text.includes("butler"), "a spoiler stays covered");
    assert.ok(["/api/me/cases", "/api/tags"].every((path) => conversation.boot.includes(path)), `the writer's page starts with ${conversation.boot}`);
    const elsewhere = await firstScreen(me, `/posts/${theirs}`, []);
    assert.ok(elsewhere.boot.includes("/api/me/cases") && !elsewhere.boot.includes("/api/tags"), "only who may tag a post gets the tags");

    const board = await firstScreen(me, "/c/showcase?view=new", [".post-list > .post-card"]);
    assert.equal(board.found[0].length, 10, "ten cards to start with");

    const tabs = async (path) => (await firstScreen(me, path, ['[role="tab"]'])).found[0].filter((tab) => tab["aria-selected"] === "true").map(({ id }) => id);
    assert.deepEqual(await tabs("/?settings"), (await firstScreen(me, "/?settings", ['[role="tab"]'])).found[0].slice(0, 1).map(({ id }) => id));
    const all = (await firstScreen(me, "/?settings", ['[role="tab"]'])).found[0].map(({ id }) => id.replace("settings-tab-", ""));
    assert.ok(all[2], JSON.stringify(await firstScreen(me, "/?settings", ["button"])));
    assert.deepEqual(await tabs(`/?settings=${all[2]}`), [`settings-tab-${all[2]}`], "the tab in the address is the open one");

    assert.equal((await firstScreen(me, "/join", [])).isThere, false, "a member has nothing to join");
    assert.ok((await firstScreen(me, `/users/${otherName}`, [])).text.includes(otherName));
    assert.equal((await firstScreen(me, "/users/wempo_owner", [".avatar-crowned"])).found[0].length, 1, "the owner wears a crown");
    assert.equal((await firstScreen(me, `/users/${username}`, [".avatar-crowned"])).found[0].length, 0);
    await changeRows(["INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'test', 1, ?)", otherId, now()]);
    me.allow({ path: new RegExp(`^/users/${otherName}$`), status: 404, maybe: true });
    assert.ok(!(await firstScreen(me, `/users/${otherName}`, [])).text.includes(otherName), "a banned member's page starts empty");
    await me.expectClean("the first screens");
  });
});

test("papers for programs: which pages stay out, how to connect, and where one answer to another leads", async () => {
  const { person: me, id: mine } = await newMember("spaper");
  await me.run("deep-server1-papers", async () => {
    const { text: robots } = await textOf(me, "/robots.txt");
    const groups = robots.split(/^Allow: \/$/m).slice(1);
    assert.equal(groups.length, 2);
    for (const group of groups) for (const path of ["/api/", "/admin", "/login", "/setup", "/notifications", "/bookmarks"]) assert.ok(group.includes(`Disallow: ${path}\n`), `${path} is private`);
    assert.match(robots, /User-agent: GPTBot[^]*Content-Signal: search=no, ai-input=no, ai-train=no\nDisallow: \/\n/);

    const setup = (await textOf(me, "/.well-known/mcp-setup", MARKDOWN)).text;
    assert.match(setup, /"servers": \{\s+"wempos-forum": \{\s+"type": "http",\s+"url": "[^"]+\/mcp"/, "the VS Code block says http");
    const catalog = JSON.parse((await textOf(me, "/.well-known/api-catalog")).text).linkset[0];
    assert.deepEqual([catalog.status[0].href, catalog["service-desc"][0].href, catalog.alternate[0].href], ["/api/version", "/openapi.json", "/feed.xml"].map((path) => BASE_URL + path));
    const home = await firstAnswer(`${BASE_URL}/`);
    assert.match(home.headers.link, /<\/\.well-known\/api-catalog>; rel="api-catalog".*<\/openapi\.json>; rel="service-desc"/);
    assert.match(home.headers.vary, /Accept/);
    assert.ok(!/api-catalog/.test((await firstAnswer(`${BASE_URL}/c/help`)).headers.link ?? ""), "only the front page has them");

    const word = unique("paper");
    const [post] = await putPosts([{ by: mine, body: `${word} one`, board: "help" }]);
    const [reply] = await putPosts([{ by: mine, body: "an answer", under: post, board: "help" }]);
    const changed = now() - 100;
    await changeRows(["UPDATE posts SET edited_at = ? WHERE id = ?", changed, post]);
    await freshForVisitors(me);
    const page = (await textOf(me, `/posts/${post}`, MARKDOWN)).text;
    assert.ok(page.includes(`(edited ${new Date(changed * 1000).toISOString()})`), "it says when it was edited");
    assert.ok(!page.includes("In reply to"));
    assert.ok((await textOf(me, `/posts/${reply}`, MARKDOWN)).text.includes(`- In reply to: ${BASE_URL}/posts/${post}\n`));
    const line = (await textOf(me, "/c/help", MARKDOWN)).text.split("\n").find((row) => row.includes(`/posts/${post})`));
    assert.match(line, / · 1 reply · /);

    const { text: feed } = await textOf(me, "/c/help/feed.xml");
    assert.match(feed, /<channel><title>[^<]+ — help<\/title><link>[^<]+\/c\/help<\/link>/);
    const { tagline: description } = await asks(me, "GET", "/api/branding");
    const everything = (await textOf(me, "/feed.xml")).text;
    assert.ok(everything.includes(`<description>${description.replaceAll("&", "&amp;").replaceAll("'", "&#39;")}</description><atom:link`), `the feed says what the forum is: ${description}`);
    assert.equal((await textOf(me, "/c/nowhere/feed.xml")).status, 404);

    // An assistant that was sent to the captcha page goes back for the text, on this site only.
    const back = (address) => firstAnswer(`${BASE_URL}/.within.website/?redir=${encodeURIComponent(address)}`, { headers: MARKDOWN });
    const sent = await back(`/posts/${post}`);
    if (sent.status !== 200) assert.deepEqual([sent.status, sent.headers.location], [303, `/posts/${post}`]);
    assert.notEqual((await back(`https://elsewhere.example/posts/${post}`)).status, 303, "never for another site");

    // The two assistants' doors.
    const said = async (text, more = {}) => (await rpc(me, "/a2a", "SendMessage", { message: { parts: [{ text }], ...more } })).result.message;
    const answer = await said(`number ${post} please`, { metadata: { skill: "read_post" } });
    assert.equal(answer.role, "ROLE_AGENT");
    assert.ok(JSON.stringify(answer).includes(word), `a bare number is a post: ${JSON.stringify(answer)}`);
    const nothing = await said(unique("nobodywrotethis"));
    assert.ok(nothing.parts[0].text.trim().length > 10 && !nothing.parts[0].text.includes("/posts/"), `no hits is said in words: ${JSON.stringify(nothing)}`);
    const tool = async (name, args) => JSON.parse((await rpc(me, "/mcp", "tools/call", { name, arguments: args })).result.content[0].text);
    const read = await tool("get_post", { id: post });
    const answers = (read.post?.replies ?? read.replies);
    assert.deepEqual(answers.map(({ id, parent_id: parent }) => [Number(id), Number(parent)]), [[reply, post]]);
    assert.deepEqual((await rpc(me, "/mcp", "ping")).result, {});
    const hello = async (protocolVersion) => (await rpc(me, "/mcp", "initialize", { protocolVersion })).result.protocolVersion;
    assert.deepEqual([await hello("2024-11-05"), await hello("1999-01-01")], ["2024-11-05", "2025-06-18"]);
    assert.equal((await sends(me, "/mcp", { jsonrpc: "2.0", method: "notifications/initialized" })).status, 202);
    await me.expectClean("the papers");
  });
});

test("the desk has its own address: it leads there and back with the whole address, and no search engine is let in", async () => {
  const admin = await Person.open("admin_c", "admin_c");
  const { person: me } = await newMember("sdesk");
  await me.close();
  await admin.run("deep-server1-desk-address", async () => {
    const to = async (address, options) => { const { status, headers } = await firstAnswer(address, options); return [status, headers.location]; };
    assert.deepEqual(await to(`${BASE_URL}/admin/reports?status=open`), [302, `${ADMIN_URL}/admin/reports?status=open`]);
    assert.deepEqual(await to(`${ADMIN_URL}/posts/1?from=desk`), [302, `${BASE_URL}/posts/1?from=desk`]);
    assert.deepEqual(await to(`${ADMIN_URL}/`), [302, "/admin"]);
    const robots = await firstAnswer(`${ADMIN_URL}/robots.txt`);
    assert.deepEqual([robots.text, robots.headers["x-robots-tag"]], ["User-agent: *\nDisallow: /\n", "noindex, nofollow"]);
    assert.equal((await firstAnswer(`${ADMIN_URL}/admin`)).headers["x-robots-tag"], "noindex, nofollow");
    assert.equal((await firstAnswer(`${BASE_URL}/`)).headers["x-robots-tag"], undefined);
    await admin.goto("/about");
    await admin.page.goto(`${ADMIN_URL}/admin-handoff/start?next=/admin/reports`, { waitUntil: "domcontentloaded" });
    assert.equal(new URL(admin.page.url()).pathname, "/admin/reports", "signing in on the desk keeps the page you asked for");
  });
});

test("a member who opens the desk's door goes home, not to a sign-in they already did", async () => {
  const { person: me } = await newMember("sdoor");
  await me.run("deep-server1-desk-door", async () => {
    await me.goto("/about");
    const issue = `${BASE_URL}/admin-handoff/issue?state=${"a".repeat(32)}&next=/admin`;
    const { status, headers } = await firstAnswer(issue, { person: me });
    assert.deepEqual([status, headers.location], [302, "/"]);
    assert.equal((await firstAnswer(issue)).headers.location, "/signin", "a visitor is asked to sign in");
  });
});

test("libraries are only passed on from the list, and only read", async () => {
  const me = await guest("scdn");
  await me.run("deep-server1-cdn", async () => {
    const index = (await firstAnswer(`${BASE_URL}/`)).text;
    const [, path] = /https:\/\/cdn\.jsdelivr\.net(\/[^"']+)/.exec(index) ?? [];
    assert.ok(path, "the page uses a library");
    const missing = await firstAnswer(`${BASE_URL}/cdn-copy/npm/left-pad@1.0.0/index.js`);
    assert.equal(missing.status, 404, missing.text.slice(0, 200));
    assert.equal((await firstAnswer(`${BASE_URL}/cdn-copy${path}`, { method: "PUT" })).status, 405);
  });
});

test("the legal pages say what they have to", async () => {
  const me = await guest("slegal");
  await me.run("deep-server1-legal", async () => {
    const legal = async (name) => (await asks(me, "GET", `/api/legal/${name}`));
    const [terms, privacy, copyright, takedown] = [await legal("terms"), await legal("privacy"), await legal("copyright"), await legal("take-it-down")];
    assert.match(terms.updated, /^\d{4}-\d\d-\d\d$/);
    assert.match(terms.body, /at least 13 years old to make an account/);
    assert.match(privacy.body, /`__Host-wempo_session`: keeps you signed in\. it lasts up to 30 days/);
    assert.match(takedown.body, /within \*\*48 hours\*\* of receiving a valid request/);
    assert.notEqual(copyright.body, takedown.body);
    if (copyright.body.includes("not filled in yet")) assert.match(copyright.body, /our agent isn't registered with the US Copyright Office yet/, "it never claims more than is true");
    await me.goto("/copyright");
    await me.page.locator("main").getByText("DMCA").first().waitFor();
    await saysNo(me, "GET", "/api/legal/nothing", undefined, 404, /./);
    await me.expectClean("the legal pages");
  });
});
