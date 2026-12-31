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

// The bot client (clients/bot): it has every call a key can make, and the
// starter bot really works, against the real Worker.
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { test } from "node:test";
import { OPERATIONS } from "../api/public-api/operations.js";
import { startBot, takeCalls } from "../clients/bot/bot.js";
import { Forum, ForumError, readWebhook } from "../clients/bot/forum.js";
import { clientSource } from "../scripts/build-bot-client.js";
import worker from "../worker.js";
import { ANN, forum } from "./helpers/forum.js";

const FORUM_URL = "https://forum.test";
const ALL = ["whoami", "unread", "read", "post", "reply", "react", "notifications", "saves"];

/** The small forum, Bob's key, and a client that talks to the Worker itself. */
async function withClient(scopes = ALL) {
  const small = await forum();
  small.switchOn("user-api-keys");
  small.switchOn("member-api");
  const { body: { token } } = await small.bob("api-keys", "POST", { name: "bot", scopes });
  const net = { asked: [], waits: [], before: null };
  const client = new Forum({
    url: FORUM_URL + "/somewhere", key: token,
    wait: async (ms) => { net.waits.push(ms); },
    fetch: async (address, init) => {
      net.asked.push({ address, init });
      const planned = net.before?.(address, init);
      if (planned) return planned;
      const tasks = [];
      const reply = await worker.fetch(new Request(address, init), small.env, { waitUntil: (task) => tasks.push(task) });
      await Promise.all(tasks);
      return reply;
    },
  });
  return { ...small, client, net };
}

test("the client has one method for every address a key can reach, and is up to date", () => {
  assert.equal(readFileSync(new URL("../clients/bot/forum.js", import.meta.url), "utf8"), clientSource(), "run node scripts/build-bot-client.js");
  const names = OPERATIONS.filter(({ key }) => key).map(({ name }) => name).sort();
  assert.deepEqual(Object.getOwnPropertyNames(Forum.prototype).filter((name) => name !== "constructor").sort(), names);
});

test("read, post, reply, react and save", async () => {
  const { client, post, ann, switchOn } = await withClient();
  switchOn("discourse-reactions");
  post(1, ANN, { body: "a post about snacks", board: "help" });
  assert.equal((await client.whoAmI()).username, "Bob");
  assert.deepEqual((await client.listPosts({ board: "help" })).posts.map(({ id }) => id), [1]);
  const { id } = await client.createReply(1, { body: "yum" });
  assert.equal((await client.getPost(1)).replies[0].id, id);
  await client.likePost(1, { value: "like" });
  await client.addEmojiReaction({ post: 1 }, { emoji: "🎊" });
  await client.savePost(1);
  assert.equal((await client.listBookmarks()).bookmarks.length, 1);
  await client.deletePost(id);
  assert.equal((await ann("posts/1")).body.replies.length, 0);
});

test("a no is a ForumError with the forum's code", async () => {
  const { client } = await withClient(["read"]);
  await assert.rejects(client.createPost({ body: "hi" }), (error) => error instanceof ForumError && error.status === 403 && error.code === "key_scope_missing");
  await assert.rejects(client.getPost(9), { status: 404 });
});

test("a connection that drops halfway never posts twice", async () => {
  const { client, net, run } = await withClient();
  let drops = 1;
  const send = client.fetch;
  client.fetch = async (...sent) => {
    const reply = await send(...sent);
    drops -= 1;
    if (drops >= 0) throw new TypeError("connection lost");
    return reply;
  };
  const { id } = await client.createPost({ body: "only once please" });
  assert.deepEqual(run("SELECT id FROM posts").map((row) => row.id), [id]);
  assert.deepEqual(net.waits, [1000]);
});

test("it waits when the forum says so, not until tomorrow, and never repeats another write", async () => {
  const { client, net } = await withClient();
  const slowDown = (seconds) => Response.json({ error: "slow down" }, { status: 429, headers: { "Retry-After": String(seconds) } });
  net.before = () => (net.asked.length === 1 ? slowDown(7) : null);
  await client.whoAmI();
  assert.deepEqual(net.waits, [7000]);
  net.before = () => slowDown(40_000);
  await assert.rejects(client.whoAmI(), { status: 429, retryAfter: 40_000 });
  assert.equal(net.waits.length, 1);
  net.asked.length = 0;
  net.before = () => Response.json({ error: "oops" }, { status: 500 });
  await assert.rejects(client.savePost(1), { status: 500 });
  assert.equal(net.asked.length, 1);
});

test("the key only goes to the forum, and isn't lying around", async () => {
  const { client, net } = await withClient();
  await client.whoAmI();
  assert.equal(new URL(net.asked[0].address).origin, FORUM_URL);
  assert.equal(net.asked[0].init.redirect, "error");
  assert.ok(!JSON.stringify(client).includes("wk_") && !Object.values(client).some((value) => String(value).includes("wk_")));
});

test("the starter bot answers its @name once, and nobody else", async () => {
  const { client, ann, post, run } = await withClient();
  post(1, ANN, { body: "no names here" });
  const bot = await startBot(client);
  await ann("posts/1/replies", "POST", { body: "hey @Bob, you there?" });
  await ann("posts/1/replies", "POST", { body: "what about @Bobby" });
  const bobSaid = () => run("SELECT body FROM posts WHERE author_id = ?", bot.me.id).map(({ body }) => body);
  await bot.look();
  assert.deepEqual(bobSaid(), ["hi @Ann! i'm a bot, and somebody still has to teach me things :3"]);
  await bot.look();
  assert.equal(bobSaid().length, 1);
  assert.equal((await client.countUnread()).unread, 0);
});

test("a post that's gone doesn't stop the bot, and a forum that trips gets another try", async () => {
  const { client, ann, post, run, net } = await withClient();
  post(1, ANN);
  const bot = await startBot(client);
  const { body: gone } = await ann("posts/1/replies", "POST", { body: "@Bob one" });
  await ann("posts/1/replies", "POST", { body: "@Bob two" });
  net.before = (address) => (address.includes("/api/posts/") ? Response.json({ error: "oops" }, { status: 500 }) : null);
  await assert.rejects(bot.look(), { status: 500 });
  net.before = (address) => (address.endsWith(`/api/posts/${gone.id}`) ? Response.json({ error: "not there" }, { status: 404 }) : null);
  await bot.look();
  assert.equal(run("SELECT COUNT(*) AS n FROM posts WHERE author_id = ?", bot.me.id)[0].n, 1);
});

const secret = `whsec_${randomBytes(32).toString("base64")}`;
const signed = (body, { id = "msg_1", at = Math.floor(Date.now() / 1000), key = secret } = {}) => ({
  "webhook-id": id, "webhook-timestamp": String(at),
  "webhook-signature": "v1," + createHmac("sha256", Buffer.from(key.slice(6), "base64")).update(`${id}.${at}.${body}`).digest("base64"),
});

test("webhook calls: only real and recent ones count", async () => {
  const body = JSON.stringify({ type: "ping", timestamp: "2026-01-01T00:00:00.000Z", data: {} });
  const read = (headers, text = body) => readWebhook(secret, (name) => headers[name], text);
  assert.equal((await read(signed(body))).type, "ping");
  await assert.rejects(read(signed(body), body.replace("ping", "pong")));
  await assert.rejects(read(signed(body, { at: 1 })));
  await assert.rejects(read(signed(body, { key: `whsec_${randomBytes(32).toString("base64")}` })));
  await assert.rejects(read({}));
  await assert.rejects(read({ ...signed(body), "webhook-signature": "v1,!!!" }));
});

test("the bot's own door: a mention gets an answer, a made-up call gets a 401", async () => {
  const { client, ann, post, run } = await withClient();
  post(1, ANN);
  const bot = await startBot(client, () => "beep");
  const { body: { id } } = await ann("posts/1/replies", "POST", { body: "@Bob hi" });
  const server = takeCalls(bot, secret).listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const call = (body, headers) => fetch(`http://127.0.0.1:${server.address().port}/`, { method: "POST", body, headers });
    const body = JSON.stringify({ type: "mention.created", timestamp: "2026-01-01T00:00:00.000Z", data: { id } });
    assert.equal((await call(body, { ...signed(body), "webhook-signature": "v1,AAAA" })).status, 401);
    assert.equal((await call("x".repeat(20_000), {})).status, 413);
    assert.equal((await call(body, signed(body))).status, 204);
    const replies = () => run("SELECT body FROM posts WHERE author_id = ?", bot.me.id);
    for (let tries = 0; tries < 50 && !replies().length; tries += 1) await new Promise((done) => { setTimeout(done, 20); });
    assert.deepEqual(replies().map((row) => row.body), ["beep"]);
  } finally {
    server.close();
  }
});
