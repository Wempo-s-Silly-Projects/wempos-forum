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

// Webhooks (api/webhooks.js, api/webhook-calls.js): what goes out, to whom,
// how it's signed, and what happens when it doesn't arrive.
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { MOST_ATTEMPTS, MOST_WEBHOOKS, MOST_RETRIES, OFF_AFTER_FAILURES, retryWebhooks } from "../api/webhook-calls.js";
import { EVENTS } from "../api/public-api/operations.js";
import { SWEEP_REQUESTS } from "../api/fediverse/outbox.js";
import { requestsLeft } from "../api/import/tick.js";
import { pruneKeyUsage } from "../api/core/key-usage.js";
import { problems } from "./helpers/contract.js";
import { ADMIN, ANN, BANNED, BLOCKED, BOB, NOW, OWNER, forum } from "./helpers/forum.js";

const PEPPER = "made-up pepper ".repeat(4);
const HOOK_URL = "https://bot.example/hook";
const EVERYTHING = ["post.created", "reply.created", "mention.created"];

/** The small forum with webhooks on, and a pretend internet that notes what it gets. */
async function hookForum() {
  const small = await forum();
  small.switchOn("webhooks");
  const got = [];
  const net = { status: 200, addresses: ["203.0.113.7"], looked: 0 };
  net.addresses = ["93.184.215.14"];
  small.env.PASSWORD_PEPPER = PEPPER;
  small.env.WEBHOOK_FETCH = async (href, init) => {
    const url = new URL(href);
    if (url.hostname === "cloudflare-dns.com") {
      net.looked += 1;
      const isV4 = url.searchParams.get("type") === "A";
      return Response.json({ Status: 0, Answer: isV4 ? net.addresses.map((data) => ({ type: 1, data })) : [] });
    }
    const body = JSON.parse(init.body);
    assert.deepEqual(problems(EVENTS[body.type].data, body.data), [], `${body.type} is what /openapi.json says`);
    got.push({ href, init, body });
    if (net.status === 0) throw new TypeError("no answer");
    return new Response(net.status === 204 ? null : "thanks", { status: net.status });
  };
  /** Adds one and tests it, which switches it on. */
  const hook = async (ask, events = EVERYTHING, url = HOOK_URL) => {
    const { body } = await ask("webhooks", "POST", { url, events });
    const { status } = net;
    net.status = 200;
    assert.deepEqual((await ask(`webhooks/${body.id}/test`, "POST")).body, { ok: true, status: 200 });
    Object.assign(net, { status, looked: 0 });
    got.length = 0;
    small.run("UPDATE webhooks SET last_sent_at = last_sent_at - 60");
    return body;
  };
  const types = () => got.map(({ body }) => body.type);
  return { ...small, got, net, hook, types };
}

/** Lets the next try of everything that waits come now. */
const hurry = (run) => run("UPDATE webhook_calls SET next_at = 1");

test("a call arrives with ids only, signed the Standard Webhooks way", async () => {
  const { ann, bob, hook, got } = await hookForum();
  const { id, secret } = await hook(ann);
  const { body: { id: postId } } = await bob("posts", "POST", { body: "words nobody else should store", board: "general" });
  assert.equal(got.length, 1);
  const [{ href, init, body }] = got;
  assert.equal(href, HOOK_URL);
  assert.equal(init.redirect, "manual");
  assert.deepEqual(body, {
    type: "post.created", timestamp: body.timestamp,
    data: { id: postId, threadId: postId, parentId: null, board: "general", author: "Bob", path: `/posts/${postId}` },
  });
  assert.ok(!init.body.includes("words nobody"));
  const { "webhook-id": messageId, "webhook-timestamp": at, "webhook-signature": signature } = init.headers;
  assert.equal(messageId, `msg_${id}_post_created_${postId}`);
  assert.ok(Math.abs(Number(at) - Date.now() / 1000) < 60);
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  assert.equal(key.length, 32);
  assert.equal(signature, "v1," + createHmac("sha256", key).update(`${messageId}.${at}.${init.body}`).digest("base64"));
});

test("replies and mentions: only what was picked, mentions only of yourself, never your own", async () => {
  const { ann, bob, hook, got, types, post } = await hookForum();
  post(1, BOB);
  await hook(ann, ["reply.created", "mention.created"]);
  await hook(bob, ["mention.created"]);
  await bob("posts", "POST", { body: "a post nobody picked" });
  assert.deepEqual(types(), []);
  const { body: reply } = await bob("posts/1/replies", "POST", { body: "hey @Ann look" });
  assert.deepEqual(types().sort(), ["mention.created", "reply.created"], "Ann gets both, Bob isn't mentioned");
  assert.deepEqual(got[0].body.data, { id: reply.id, threadId: 1, parentId: 1, board: "general", author: "Bob", path: `/posts/${reply.id}` });
  got.length = 0;
  const { body: nested } = await ann(`posts/${reply.id}/replies`, "POST", { body: "@Bob @Ann hi" });
  assert.deepEqual(got.map(({ body }) => [body.type, body.data.id, body.data.threadId]), [["mention.created", nested.id, 1]], "Ann's own reply isn't news to Ann");
});

test("nobody hears about a post they can't open", async () => {
  const { ann, blocked, hook, got } = await hookForum();
  await hook(ann);
  await blocked("posts", "POST", { body: "from somebody Ann blocked" });
  assert.equal(got.length, 0);
});

test("a post that waits for staff is told once they let it out, and the owner's webhook is a plain member's", async () => {
  const { bob, admin, owner, hook, got, switchOn, setting } = await hookForum();
  await hook(owner);
  switchOn("approve-post-count");
  setting("setting.approve_post_count", 5);
  const held = await bob("posts", "POST", { body: "first post of a new member" });
  assert.equal(held.status, 202);
  assert.equal(got.length, 0, "the owner can open it, but a webhook never says so");
  const { version } = (await admin("admin/post-approvals")).body.pending[0];
  assert.equal((await admin(`admin/post-approvals/${held.body.id}/approve`, "POST", { version })).status, 200);
  assert.deepEqual(got.map(({ body }) => body.data.id), [held.body.id]);
});

test("a try that waits asks again who may know, and sends the same id", async () => {
  const { env, ann, bob, hook, got, net, run } = await hookForum();
  await hook(ann);
  net.status = 500;
  const [first, second] = [await bob("posts", "POST", { body: "one" }), await bob("posts", "POST", { body: "two" })].map(({ body }) => body.id);
  assert.equal(run("SELECT COUNT(*) AS n FROM webhook_calls")[0].n, 2);
  await retryWebhooks(env);
  assert.equal(got.length, 2, "not due yet");
  run("UPDATE posts SET visibility = 'hidden' WHERE id = ?", first);
  net.status = 204;
  hurry(run);
  got.length = 0;
  await retryWebhooks(env);
  assert.deepEqual(got.map(({ body }) => body.data.id), [second], "the hidden one is gone for good");
  assert.match(got[0].init.headers["webhook-id"], new RegExp(`_${second}$`));
  assert.deepEqual(run("SELECT * FROM webhook_calls"), []);
  assert.deepEqual(run("SELECT failures, last_status FROM webhooks"), [{ failures: 0, last_status: 204 }]);
});

test("banned, blocked and kid owners' webhooks go quiet", async () => {
  for (const change of [
    "INSERT INTO bans (user_id, reason, created_at) VALUES (3, 'x', 1)",
    "INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (4, 3, 1)",
    "INSERT INTO kid_accounts (user_id, parent_email, status, created_at, updated_at) VALUES (3, 'x', 'live', 1, 1)",
    "INSERT INTO bans (user_id, reason, created_at) VALUES (4, 'x', 1)",
  ]) {
    const { env, ann, bob, hook, got, net, run } = await hookForum();
    await hook(ann);
    net.status = 500;
    await bob("posts", "POST", { body: "one" });
    got.length = 0;
    run(change);
    hurry(run);
    await retryWebhooks(env);
    assert.equal(got.length, 0, change);
  }
});

test("a call is given up after its last try, and a dead address is switched off", async () => {
  const { env, ann, bob, hook, got, net, run } = await hookForum();
  const { id } = await hook(ann);
  net.status = 0;
  await bob("posts", "POST", { body: "one" });
  for (let i = 0; i < MOST_ATTEMPTS + 2; i += 1) {
    hurry(run);
    await retryWebhooks(env);
  }
  assert.equal(got.length, MOST_ATTEMPTS);
  assert.deepEqual(run("SELECT * FROM webhook_calls"), []);
  run("UPDATE webhooks SET failures = ?", OFF_AFTER_FAILURES - 1);
  await bob("posts", "POST", { body: "two" });
  assert.equal((await ann("webhooks")).body.webhooks[0].isOff, true);
  assert.deepEqual(run("SELECT * FROM webhook_calls"), [], "nothing waits for an address that is off");
  got.length = 0;
  await bob("posts", "POST", { body: "three" });
  assert.equal(got.length, 0);
  net.status = 200;
  run("UPDATE webhooks SET last_sent_at = 1");
  assert.deepEqual((await ann(`webhooks/${id}/test`, "POST")).body, { ok: true, status: 200 });
  assert.equal(got[0].body.type, "ping");
  assert.equal((await ann("webhooks")).body.webhooks[0].isOff, false, "a ping that arrives switches it back on");
});

test("410 means stop, and a redirect is never followed", async () => {
  const { ann, bob, hook, got, net, run } = await hookForum();
  await hook(ann);
  net.status = 302;
  await bob("posts", "POST", { body: "one" });
  assert.deepEqual([got.length, run("SELECT failures FROM webhooks")[0].failures], [1, 1]);
  net.status = 410;
  await bob("posts", "POST", { body: "two" });
  assert.equal(run("SELECT off_at IS NOT NULL AS off FROM webhooks")[0].off, 1);
});

test("reports reach admins with two-step on, and say only which report", async () => {
  const { ann, bob, admin, as, hook, got, run, post } = await hookForum();
  post(1, ANN);
  assert.equal((await ann("webhooks", "POST", { url: HOOK_URL, events: ["report.created"] })).status, 400);
  await hook(admin, ["report.created"]);
  await bob("posts/1/reports", "POST", { reason: "it says my address" });
  await bob("users/3/reports", "POST", { reason: "rude bio" });
  assert.deepEqual(got.map(({ body }) => [body.type, body.data.about, Object.keys(body.data)]), [
    ["report.created", "post", ["id", "about"]], ["report.created", "profile", ["id", "about"]],
  ]);
  got.length = 0;
  run("UPDATE users SET role = 'member' WHERE id = ?", ADMIN);
  await (await as(BLOCKED))("users/4/reports", "POST", { reason: "hm" });
  assert.equal(got.length, 0, "not an admin anymore");
});

test("only addresses on the internet that aren't ours", async () => {
  const { ann, net, setting, env } = await hookForum();
  const answer = async (url) => (await ann("webhooks", "POST", { url, events: ["post.created"] })).status;
  env.SITE_ORIGIN = "https://beta.forum.example";
  for (const url of [
    "http://bot.example/", "https://user:pw@bot.example/", "https://bot.example:8443/", "https://127.0.0.1/", "https://[::1]/", "https://10.0.0.8/",
    "https://forum.test/api/posts", "https://admin.forum.test/", "https://beta.forum.example/", "https://forum.example/", "https://beta.forum.example./", "nope", 7, null,
  ]) assert.equal(await answer(url), 400, String(url));
  net.addresses = ["10.0.0.8"];
  assert.equal(await answer(HOOK_URL), 400, "a name for a private address");
  net.addresses = [];
  assert.equal(await answer(HOOK_URL), 400, "no such name");
  assert.ok(setting);
});

test("on a self-hosted forum an address that starts pointing inside gets nothing", async () => {
  const { env, ann, bob, hook, got, net } = await hookForum();
  env.SELF_HOSTED = "true";
  await hook(ann);
  net.addresses = ["93.184.215.14", "192.168.1.1"];
  await bob("posts", "POST", { body: "one" });
  assert.equal(got.length, 0);
});

test("two each, a limit for everybody, and only your own", async () => {
  const { ann, bob, hook } = await hookForum();
  const { id } = await hook(ann);
  await hook(ann);
  assert.equal((await ann("webhooks", "POST", { url: HOOK_URL, events: EVERYTHING })).status, 409);
  assert.equal((await bob(`webhooks/${id}`, "DELETE")).status, 404);
  assert.equal((await bob(`webhooks/${id}/test`, "POST")).status, 404);
  assert.deepEqual((await bob("webhooks")).body, { webhooks: [], max: 2, events: EVERYTHING });
  const mine = (await ann("webhooks")).body.webhooks;
  assert.ok(!JSON.stringify(mine).includes("whsec") && !("salt" in mine[0]));
  assert.equal((await ann(`webhooks/${id}`, "DELETE")).status, 200);
});

test("a new webhook hears nothing until its address answered a test, and tests have a pause", async () => {
  const { ann, bob, got, net, run } = await hookForum();
  const { body: { id } } = await ann("webhooks", "POST", { url: HOOK_URL, events: EVERYTHING });
  assert.equal((await ann("webhooks")).body.webhooks[0].isOff, true);
  await bob("posts", "POST", { body: "one" });
  assert.equal(got.length, 0);
  net.status = 404;
  assert.deepEqual((await ann(`webhooks/${id}/test`, "POST")).body, { ok: false, status: 404 });
  assert.equal((await ann("webhooks")).body.webhooks[0].isOff, true, "somebody else's site doesn't say yes");
  net.status = 200;
  const tooSoon = await ann(`webhooks/${id}/test`, "POST");
  assert.equal(tooSoon.status, 429);
  assert.equal(got.length, 1);
  run("UPDATE webhooks SET last_sent_at = last_sent_at - 60");
  assert.equal((await ann(`webhooks/${id}/test`, "POST")).body.ok, true);
  got.length = 0;
  await bob("posts", "POST", { body: "two" });
  assert.equal(got.length, 1);
});

test("only webhooks that work take one of the forum's places", async () => {
  const { ann, bob, hook, run } = await hookForum();
  for (let n = 0; n < MOST_WEBHOOKS; n += 1) run("INSERT INTO webhooks (user_id, url, events, salt, created_at) VALUES (?, ?, 'x', 's', 1)", OWNER, HOOK_URL);
  const { body: { id } } = await bob("webhooks", "POST", { url: HOOK_URL, events: EVERYTHING });
  assert.equal((await bob(`webhooks/${id}/test`, "POST")).status, 409, "the forum is full");
  assert.equal((await bob("webhooks")).body.webhooks[0].isOff, true);
  run("UPDATE webhooks SET off_at = 1 WHERE id = 1");
  await hook(ann);
  run("UPDATE webhooks SET last_sent_at = 1");
  assert.equal((await bob(`webhooks/${id}/test`, "POST")).status, 409, "Ann got that place");
  run("INSERT INTO bans (user_id, reason, created_at) VALUES (?, 'x', 1)", OWNER);
  run("UPDATE webhooks SET last_sent_at = 1");
  assert.equal((await bob(`webhooks/${id}/test`, "POST")).status, 200, "a banned member's don't count");
});

test("a slow address doesn't hold up the others: a few at a time, each with its own five seconds", async () => {
  const { env, bob, run } = await hookForum();
  env.SELF_HOSTED = "false"; // a Worker's limits; a server of your own has none
  for (let n = 0; n < MOST_WEBHOOKS; n += 1) run("INSERT INTO webhooks (user_id, url, events, salt, created_at) VALUES (?, ?, ?, 's', 1)", ANN, HOOK_URL, "post.created");
  const send = env.WEBHOOK_FETCH;
  const open = { now: 0, most: 0 };
  env.WEBHOOK_FETCH = async (...sent) => {
    open.now += 1;
    open.most = Math.max(open.most, open.now);
    await new Promise((resolve) => setTimeout(resolve, 2));
    open.now -= 1;
    return send(...sent);
  };
  await bob("posts", "POST", { body: "one" });
  assert.equal(open.most, 4, "a Worker has six connections, and the seventh waits");
});

test("failing costs little: few second tries at once, few kept, none for an address that keeps failing", async () => {
  const { env, ann, bob, hook, got, net, run } = await hookForum();
  await hook(ann);
  net.status = 500;
  for (let n = 0; n < 6; n += 1) await bob("posts", "POST", { body: `post ${n}` });
  assert.equal(run("SELECT COUNT(*) AS n FROM webhook_calls")[0].n, 4, "from the fifth failure on nothing is kept");
  hurry(run);
  got.length = 0;
  await retryWebhooks(env);
  assert.equal(got.length, MOST_RETRIES);
});

test("never more outgoing requests than a run may make", async () => {
  const { env, bob, got, net, run, post } = await hookForum();
  env.SELF_HOSTED = "false";
  post(1, OWNER);
  for (let n = 0; n < MOST_WEBHOOKS; n += 1) run("INSERT INTO webhooks (user_id, url, events, salt, created_at) VALUES (?, ?, ?, 's', 1)", ANN, HOOK_URL, EVERYTHING.join(","));
  await bob("posts/1/replies", "POST", { body: "@Ann hi" });
  assert.equal(got.length, MOST_WEBHOOKS);
  assert.equal(net.looked, 0, "one call is one request");
  assert.equal(run("SELECT COUNT(*) AS n FROM webhook_calls")[0].n, MOST_WEBHOOKS, "the rest goes with the next minute");
});

test("off, or without its tables, nothing happens and nothing breaks", async () => {
  const { env, ann, bob, hook, got, run } = await hookForum();
  await hook(ann);
  run("UPDATE instance_modules SET enabled = 0 WHERE id = 'webhooks'");
  const { forgetOwnerConfig } = await import("../api/core/owner-config.js");
  forgetOwnerConfig();
  assert.equal((await ann("webhooks")).status, 404);
  assert.equal((await bob("posts", "POST", { body: "one" })).status, 201);
  assert.equal(got.length, 0);
  run("UPDATE instance_modules SET enabled = 1 WHERE id = 'webhooks'");
  forgetOwnerConfig();
  run("DROP TABLE webhook_calls");
  run("DROP TABLE webhooks");
  run("DROP TABLE api_key_usage");
  await pruneKeyUsage(env);
  assert.equal((await bob("posts", "POST", { body: "two" })).status, 201);
  await retryWebhooks(env);
});

test("banned members and kid accounts make none", async () => {
  const { as, ann, run } = await hookForum();
  assert.equal((await (await as(BANNED))("webhooks", "POST", { url: HOOK_URL, events: EVERYTHING })).status, 403);
  run("INSERT INTO kid_accounts (user_id, parent_email, status, created_at, updated_at) VALUES (?, 'x', 'live', ?, ?)", ANN, NOW, NOW);
  assert.equal((await ann("webhooks", "POST", { url: HOOK_URL, events: EVERYTHING })).status, 403);
});

// tests/fediverse.test.js counts what a sweep really sends, and "retries" above what goes out again.
test("webhooks, the fediverse and an import fit in one minute's 50 requests", async () => {
  const { env, switchOn } = await forum();
  env.SITE_ORIGIN = "https://forum.test";
  assert.equal(await requestsLeft(env), 45);
  switchOn("webhooks");
  assert.equal(await requestsLeft(env), 45 - MOST_RETRIES);
  switchOn("fediverse");
  assert.equal(await requestsLeft(env) + MOST_RETRIES + SWEEP_REQUESTS, 45);
});
