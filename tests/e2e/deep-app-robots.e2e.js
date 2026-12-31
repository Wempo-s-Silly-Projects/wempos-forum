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

// What programs read: the assistants' doors /mcp and /a2a, the documents that
// describe them, and the head and first screen of a page as the server sends
// it. Nothing hidden may show up in any of them.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { BASE_URL, Person, closeBrowser } from "./browser.js";
import { guest, headOf, rpc, sends } from "./deep-app-kit.js";
import { DAY, asks, idsOf, newMember, now, putPosts, textOf } from "./deep-read-kit.js";
import { postAs, unique } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const READ_TOOLS = ["search_posts", "recent_posts", "list_board", "get_post"];
const isoTime = (seconds) => new Date(seconds * 1000).toISOString();

test("/mcp: a guest gets four reading tools, open posts only, spoilers covered, and every limit is kept", async () => {
  const { person: me, username, id } = await newMember("machine");
  await me.run("deep-app-mcp", async () => {
    const tag = unique("mcp");
    const at = now() - 50;
    const [open, long, idea, hidden] = await putPosts([
      { by: id, body: `${tag} the end is ||the gardener|| here`, age: 50 },
      { by: id, body: `${tag} ${"long story ".repeat(60)}`, age: 40, board: "help" },
      { by: id, body: `${tag} an idea`, age: 30, board: "suggestions" },
      { by: id, body: `${tag} nobody sees this`, age: 20, hidden: true },
    ]);
    const [reply] = await putPosts([{ by: id, under: open, body: "a reply with ||a secret||", age: 10 }, { by: id, under: open, body: "a hidden reply", hidden: true }]);
    await me.goto("/tags");
    const tool = async (name, args) => {
      const { result } = await rpc(me, "/mcp", "tools/call", { name, arguments: args });
      return { isError: result.isError, text: result.content[0].text, data: result.isError ? null : JSON.parse(result.content[0].text) };
    };

    const hello = async (protocolVersion) => (await rpc(me, "/mcp", "initialize", { protocolVersion })).result;
    for (const known of ["2025-11-25", "2024-11-05"]) assert.equal((await hello(known)).protocolVersion, known, "speaks the client's version");
    const { protocolVersion, serverInfo } = await hello("1999-01-01");
    assert.deepEqual([protocolVersion, serverInfo.name], ["2025-06-18", "wempos-forum"]);
    const { tools } = (await rpc(me, "/mcp", "tools/list")).result;
    assert.deepEqual(tools.map(({ name }) => name), READ_TOOLS, "no writing tools without the bot's token");
    for (const [name, args] of [["create_post", { board: "general", body: tag }], ["delete_own_post", { post_id: open }], ["list_mentions", {}]]) {
      assert.deepEqual((await rpc(me, "/mcp", "tools/call", { name, arguments: args })).error, { code: -32001, message: "Unauthorized" }, name);
    }
    assert.equal((await rpc(me, "/mcp", "tools/call", { name: "constructor" })).error.code, -32602);
    assert.equal((await rpc(me, "/mcp", "resources/list")).error.code, -32601);

    const found = (await tool("search_posts", { query: tag })).data;
    assert.deepEqual(idsOf(found), [idea, long, open], "newest first, without the hidden one");
    const [, cut, short] = found;
    assert.ok(cut.truncated === true && cut.body.length <= 510 && cut.body.startsWith(tag), JSON.stringify(cut));
    assert.deepEqual([short.url, short.board, short.author, short.created_at, "truncated" in short], [`${BASE_URL}/posts/${open}`, "general", username, isoTime(at), false]);
    assert.ok(!short.body.includes("gardener") && short.body.startsWith(`${tag} the end is `) && short.body.endsWith(" here"), short.body);
    assert.deepEqual(idsOf((await tool("search_posts", { query: tag, limit: 1 })).data), [idea]);
    const help = (await tool("list_board", { board: "help", limit: 25 })).data;
    assert.ok(idsOf(help).includes(long) && help.every(({ board }) => board === "help"), "one board only");
    assert.ok((await tool("recent_posts", {})).data.length <= 10);

    const whole = (await tool("get_post", { id: open })).data;
    assert.deepEqual(whole.replies.map(({ id: one, parent_id: under }) => [one, under]), [[reply, open]]);
    assert.doesNotMatch(JSON.stringify(whole), /gardener|a secret|hidden reply/);
    assert.equal((await tool("get_post", { id: long })).data.body.length > 600, true, "the whole text of one post");
    for (const id of [hidden, 999_999_999]) assert.deepEqual(await tool("get_post", { id }), { isError: true, text: "couldn't find that post.", data: null });
    for (const [name, args, words] of [
      ["recent_posts", { limit: 0 }, /limit must be an integer from 1 to 25\./], ["recent_posts", { limit: 26 }, /from 1 to 25\./],
      ["search_posts", { query: " " }, /1-100 characters/], ["search_posts", { query: "x".repeat(101) }, /1-100 characters/],
      ["list_board", { board: "secrets" }, /board must be one of: /], ["get_post", { id: "1" }, /id must be an integer/],
    ]) {
      const { isError, text } = await tool(name, args);
      assert.ok(isError, name);
      assert.match(text, words);
    }

    const ping = (number) => ({ jsonrpc: "2.0", id: number, method: "ping" });
    const many = (count) => Array.from({ length: count }, (_, index) => ping(index));
    assert.deepEqual((await sends(me, "/mcp", many(20))).data.map(({ id }) => id), many(20).map(({ id }) => id));
    for (const wrong of [many(21), []]) assert.equal((await sends(me, "/mcp", wrong)).data.error?.message, "Batch must hold 1-20 messages.");
    assert.deepEqual(await sends(me, "/mcp", { jsonrpc: "2.0", method: "notifications/initialized" }), { status: 202, data: null });
    me.allow({ method: "GET", path: /^\/mcp$/, status: 405, maybe: true });
    assert.equal((await sends(me, "/mcp", null, "GET")).status, 405);
    await me.expectClean("/mcp");
  });
});

test("/a2a: words become a post, a board, the newest or a search, and a no says why", async () => {
  const { person: me, username, id } = await newMember("agent");
  await me.run("deep-app-a2a", async () => {
    const tag = unique("agent");
    const [open, hidden] = await putPosts([{ by: id, body: `${tag} who did it: ||the cook||`, board: "showcase" }, { by: id, body: `${tag} not for you`, hidden: true }]);
    await putPosts([{ by: id, under: open, body: "nice one" }]);
    await me.goto("/tags");
    const ask = async (text, extra = {}) => {
      const { message } = (await rpc(me, "/a2a", "SendMessage", { message: { parts: [{ text }], ...extra } })).result;
      return { message, words: message.parts[0].text, data: message.parts[1].data };
    };
    for (const words of [`post ${open}`, `${BASE_URL}/posts/${open}`]) {
      const { message, words: answer, data } = await ask(words, { contextId: "talk-1" });
      assert.deepEqual([data.skill, message.contextId, message.role], ["read_post", "talk-1", "ROLE_AGENT"], words);
      assert.ok(answer.startsWith(`# post #${open} by ${username}\n`) && answer.includes("## replies") && answer.includes("nice one"), answer);
      assert.doesNotMatch(JSON.stringify(message), /the cook/);
    }
    assert.equal("contextId" in (await ask("recent")).message, false);
    assert.equal((await ask("Newest")).data.skill, "recent_posts");
    const board = (await ask("Showcase")).data;
    assert.equal(board.skill, "list_board");
    assert.ok(idsOf(board.result).includes(open) && board.result.every((post) => post.board === "showcase"));
    const search = await ask(tag);
    assert.deepEqual([search.data.skill, idsOf(search.data.result)], ["search_posts", [open]]);
    assert.ok(search.words.startsWith(`- [#${open}](${BASE_URL}/posts/${open}) by ${username} in showcase: ${tag}`), search.words);
    assert.match((await ask(unique("nothing"))).words, /^nothing public matched\./);
    assert.equal((await ask(`post ${hidden}`)).words, "couldn't do that: couldn't find that post.");
    assert.equal((await ask("x".repeat(101))).words, "couldn't do that: query must be a string of 1-100 characters.");
    assert.equal((await ask("which one", { metadata: { skill: "read_post" } })).words, 'couldn\'t do that: send a post number, like "post 123".');
    const older = (await rpc(me, "/a2a", "message/send", { message: { parts: [{ kind: "text", text: `post ${open}` }], contextId: "old" } })).result;
    assert.deepEqual([older.kind, older.role, older.contextId, older.parts.map(({ kind }) => kind)], ["message", "agent", "old", ["text", "data"]]);
    assert.deepEqual([(await rpc(me, "/a2a", "GetTask")).error.code, (await rpc(me, "/a2a", "SendMessage", { message: { parts: [] } })).error.code, (await rpc(me, "/a2a", "nope")).error.code], [-32001, -32602, -32601]);
    await me.expectClean("/a2a");
  });
});

test("the documents for programs name the reading tools, public posts and no doors that need the bot", async () => {
  const me = await guest();
  await me.run("deep-app-documents", async () => {
    const document = async (path) => {
      const { status, text } = await textOf(me, path);
      assert.equal(status, 200, path);
      return text;
    };
    const read = async (path) => JSON.parse(await document(path));
    assert.deepEqual((await read("/.well-known/mcp/server-card.json")).tools.map(({ name }) => name), READ_TOOLS);
    const card = await read("/.well-known/agent-card.json");
    assert.deepEqual([card.supportedInterfaces[0].url, card.skills.map(({ id }) => id)], [`${BASE_URL}/a2a`, ["search_posts", "read_post", "list_board", "recent_posts"]]);
    const api = await read("/openapi.json");
    assert.deepEqual(Object.keys(api.webhooks).sort(), ["mention.created", "ping", "post.created", "reply.created", "report.created"]);
    assert.ok(api.paths["/api/posts"].get.responses[200] && !api.paths["/api/posts/{id}/report"]?.get, "every address with what it answers");
    assert.ok(Object.keys(api.paths).every((path) => !path.startsWith("/api/admin")), "nothing of the staff's");
    const llms = await document("/llms.txt");
    for (const address of ["/openapi.json", "/a2a", "/.well-known/api-catalog"]) assert.ok(llms.includes(BASE_URL + address), address);
    const skills = await read("/.well-known/agent-skills/index.json");
    const [skill] = skills.skills;
    const text = await document(new URL(skill.url, BASE_URL).pathname);
    const hash = await me.page.evaluate(async (words) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(words)))]
      .map((byte) => byte.toString(16).padStart(2, "0")).join(""), text);
    assert.ok(skill.digest.endsWith(hash), "the digest belongs to the text");

    // The sealed page a code block runs in: no network at all.
    const policy = await me.page.evaluate(async () => {
      const answer = await fetch("/polytoria-sandbox");
      await answer.arrayBuffer(); // see statusAt in kit.js
      return answer.headers.get("content-security-policy");
    });
    for (const rule of ["default-src 'none'", "connect-src 'none'", "form-action 'none'", "sandbox allow-scripts"]) assert.ok(policy.split("; ").includes(rule), `${rule} in ${policy}`);
    await me.expectClean("the documents");
  });
});

test("a page's head tells about open posts and nothing about others, also to staff and across a block", async () => {
  const { person: me, username, id } = await newMember("header");
  const { person: other, username: otherName } = await newMember("header");
  await me.run("deep-app-head", async () => {
    const tag = unique("head");
    const edited = now() - DAY;
    const closing = `</script><script>globalThis.broken = 1</script>`;
    const [open, short, hidden] = await putPosts([
      { by: id, body: `${tag} title\n\na text that is long enough to describe itself ${closing} and ||who won||`, age: 3 * DAY },
      { by: id, body: `${tag} hi`, board: "help" },
      { by: id, body: `${tag} the hidden plan is long enough to describe itself too`, hidden: true },
    ]);
    await putPosts([...Array.from({ length: 6 }, (_, index) => ({ by: id, under: open, body: `reply ${index}` })), { by: id, under: open, body: "hidden reply", hidden: true }]);
    await changeRows(["UPDATE posts SET edited_at = ? WHERE id = ?", edited, open]);

    await me.goto("/tags");
    const head = await headOf(me, `/posts/${open}`);
    assert.deepEqual([head.status, head.robots, head.canonical, head.ogTitle], [200, null, `${BASE_URL}/posts/${open}`, head.title]);
    assert.ok(head.title.startsWith(`${tag} title — `), head.title);
    assert.match(head.description, /a text that is long enough to describe itself/);
    const about = head.data.find((block) => block["@type"] === "DiscussionForumPosting");
    assert.deepEqual([about.headline, about.author.name, about.author.url, about.dateModified, about.interactionStatistic.userInteractionCount],
      [`${tag} title`, username, `${BASE_URL}/users/${username}`, isoTime(edited), 6]);
    assert.doesNotMatch(JSON.stringify([head.title, head.description, head.data]), /who won/);
    // The post's own "</script>" can't end a data block early.
    assert.equal(head.text.includes(closing), false, "the page holds the post's own markup");
    assert.equal(JSON.parse(head.boot[`/api/posts/${open}`].b).id, open);
    assert.equal(head.replies, 5, "the first screen holds five replies");
    const little = await headOf(me, `/posts/${short}`);
    assert.ok(little.description.startsWith(`${tag} hi — a discussion in help`), little.description);
    assert.equal("dateModified" in little.data.find((block) => block["@type"] === "DiscussionForumPosting"), false);

    // A page nobody may see brings its "no" along, and nothing that follows from it.
    const asked = async (post) => {
      const { boot } = await headOf(me, `/posts/${post}`);
      return Object.keys(boot).filter((path) => path.startsWith("/api/posts/")).map((path) => [path, boot[path].s]);
    };
    const strangers = await asked(99999999);
    assert.deepEqual(strangers.filter(([path]) => !path.startsWith("/api/posts/99999999")), []);
    assert.ok(strangers.length > 0 && strangers.every(([, status]) => status === 404), JSON.stringify(strangers));

    const owner = await Person.open("head-owner", "owner");
    await owner.run("deep-app-head-staff", async () => {
      await owner.goto("/tags");
      for (const [who, path] of [[owner, `/posts/${hidden}`], [me, `/posts/${hidden}`], [me, "/posts/999999999"], [me, "/no/such/page"], [me, `/users/${unique("nobody")}`]]) {
        const { title, description, robots, canonical, data } = await headOf(who, path);
        assert.equal(robots, "noindex", `${who.name} ${path}`);
        assert.equal(canonical, null, path);
        assert.doesNotMatch(JSON.stringify([title, description, data]), new RegExp(tag), path);
      }
    });
    assert.equal((await headOf(me, "/no/such/page")).status, 404, "a page that isn't there says so");
    assert.equal((await headOf(me, "/no/such/page")).title.startsWith("Not found — "), true);
    assert.equal((await headOf(me, "/tags")).status, 200);

    const face = () => headOf(me, `/users/${otherName}`);
    assert.deepEqual([(await face()).robots, (await face()).title.startsWith(`${otherName} — `)], [null, true]);
    await other.run("deep-app-head-block", async () => {
      await asks(other, "POST", `/api/users/${id}/block`);
    });
    const blocked = await face();
    assert.deepEqual([blocked.robots, blocked.title.includes(otherName)], ["noindex", false], "across a block a profile is like none");
    await me.expectClean("the heads");
  });
});

test("the first screen comes in the reader's best language, right to left where that's how it's read", async () => {
  const me = await guest();
  await me.run("deep-app-first-language", async () => {
    const opened = async (languages) => {
      const { language, direction, firstScreen } = await headOf(me, "/signin", { "Accept-Language": languages });
      return { language, direction, text: firstScreen };
    };
    const german = await opened("fr;q=0.3, de-AT;q=0.9, en;q=0.5");
    assert.deepEqual([german.language, german.direction], ["de", "ltr"], "the best one first, not the first one");
    assert.ok(german.text.length > 20 && !german.text.includes(say("auth.password")), german.text);
    assert.deepEqual([(await opened("xx, iw")).language, (await opened("xx, iw")).direction], ["he", "rtl"], "an old code still works");
    assert.equal((await opened("zh-TW")).language, "zh-Hant");
    assert.equal((await opened("no")).language, "nb");
    assert.equal((await opened("xx, es;q=0")).language, "en", "q=0 means never");
    await me.expectClean("the languages");
  });
});

test("the showcase gallery: newest first, approved pictures of open posts, nobody across a block", async () => {
  const { person: me, id } = await newMember("gallery");
  const { person: other, id: otherId } = await newMember("gallery");
  await me.run("deep-app-gallery", async () => {
    const tag = unique("tile");
    const show = (body, more = {}) => ({ by: id, body: `${tag} ${body}`, board: "showcase", ...more });
    const [first, waiting, second, hidden, elsewhere] = await putPosts([show("one"), show("waiting"), show("two"), show("hidden", { hidden: true }), show("general", { board: "general" })]);
    // A page full of waiting pictures doesn't push out the approved ones.
    const crowd = await putPosts(Array.from({ length: 24 }, () => show("waiting too")));
    const picture = (post, status) => {
      const name = crypto.randomUUID();
      return [["INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status) VALUES (?, ?, ?, ?, 'image/png', 'v1', ?)", name, post, id, now(), status],
        // Without bytes it isn't in the staff's queue, where other specs look.
        ...(status === "approved" ? [["INSERT INTO attachment_chunks (attachment_id, kind, seq, data) VALUES (?, ?, 0, x'89504e47')", name, status]] : [])];
    };
    await changeRows(...[first, second, hidden, elsewhere].flatMap((post) => picture(post, "approved")), ...[waiting, ...crowd].flatMap((post) => picture(post, "pending")));
    const tiles = async (person) => (await asks(person, "GET", "/api/traditions/showcase")).items.filter(({ body }) => body.startsWith(tag));
    await me.goto("/tags");
    assert.deepEqual(idsOf(await tiles(me)), [second, first]);
    assert.equal((await tiles(me))[0].image.mime, "image/png");
    await other.run("deep-app-gallery-block", async () => {
      assert.deepEqual(idsOf(await tiles(other)), [second, first]);
      await asks(me, "POST", `/api/users/${otherId}/block`);
      assert.deepEqual(await tiles(other), [], "blocked, so nothing of mine");
    });
    await changeRows(["DELETE FROM attachments WHERE created_by = ?", id]);
    await me.expectClean("the gallery");
  });
});

test("a link's preview is for members, and never for private, odd or signed-in addresses", async () => {
  const { person: me, id } = await newMember("previewer");
  await me.run("deep-app-preview", async () => {
    await postAs(me, unique("warm"));
    const preview = (address, status = 200) => asks(me, "GET", `/api/link-preview?url=${encodeURIComponent(address)}`, {}, status);
    const page = `https://${unique("site").replace("_", "-")}.example/page`;
    const put = (url, ok, age) => ["INSERT OR REPLACE INTO link_previews (url, ok, title, description, site_name, fetched_at) VALUES (?, ?, 'a title', 'some words', 'a site', ?)", url, ok, now() - age];
    const secret = page.replace("https://", "https://user:pass@");
    const HOUR = 3600;
    await changeRows(put(page, 1, 23 * HOUR), put(secret, 1, 0), put(page.replace("https", "http"), 1, 0), put(page.replace(".example/", ".example:8443/"), 1, 0));
    assert.deepEqual(await preview(`${page}#part`), { ok: true, preview: { url: page, host: new URL(page).hostname, title: "a title", description: "some words", siteName: "a site" } });
    for (const odd of [secret, page.replace("https", "http"), page.replace(".example/", ".example:8443/"), "https://127.0.0.1/", "https://[::1]/", "javascript:alert(1)", "words", ""]) {
      assert.deepEqual(await preview(odd), { ok: false }, odd);
    }
    // Kept for a day, a failure for an hour.
    await changeRows(put(page, 1, 25 * HOUR));
    assert.deepEqual(await preview(page), { ok: false }, "too old, and the site isn't there");
    await changeRows(put(page, 0, 2 * HOUR));
    const before = now();
    assert.deepEqual(await preview(page), { ok: false });
    const [{ rows }] = await changeRows(["SELECT fetched_at FROM link_previews WHERE url = ?", page]);
    assert.ok(Number(rows[0].fetched_at) >= before - 1, "a failure is tried again after an hour");
    await changeRows(["INSERT INTO bans (user_id, reason, created_by, created_at) VALUES (?, 'test', 1, ?)", id, now()]);
    await preview(page, 403);
    const visitor = await guest("preview-guest");
    await visitor.run("deep-app-preview-guest", async () => {
      await asks(visitor, "GET", "/api/link-preview?url=https%3A%2F%2Fexample.com", {}, 401);
    });
  });
});
