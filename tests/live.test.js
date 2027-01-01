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

// The live connection. The visibility rules come first: a reply nobody may
// see is never signalled, a block pair hears nothing about each other, and no
// signal carries text. A missing or broken hub costs only the liveness.
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { HEARTBEAT_MS, MAX_SOCKETS_PER_KEY, SOCKET_MAX_AGE_MS } from "../api/live/hub.js";
import { pokeAfterWrite } from "../api/live/live.js";
import { ADMIN, ANN, BANNED, BLOCKED, BOB, NOW, forum } from "./helpers/forum.js";
import { hubRuntime, liveBinding } from "./helpers/live.js";

const names = (message) => message?.online.map(({ username }) => username);

async function live() {
  const small = await forum();
  const runtime = hubRuntime(small.env);
  small.post(1, BOB, { body: "root" });
  const watching = async (tab, post = 1) => {
    const ws = await tab;
    await runtime.say(ws, { watch: post });
    return ws;
  };
  return { ...small, runtime, watching };
}

const say = (run, table, columns, ...values) =>
  run(`INSERT INTO ${table} (${columns}, created_at) VALUES (${values.map(() => "?").join(", ")}, ?)`, ...values, NOW);

test("a reply is signalled once to everyone who watches its thread, without its text", async () => {
  const { post, runtime, watching } = await live();
  post(2, ANN, { parent: 1 });
  const onRoot = await watching(runtime.member(BOB));
  const onReply = await watching(runtime.join(), 2);
  const elsewhere = await runtime.join();
  post(3, BOB, { parent: 2, body: "very secret words" });
  await runtime.poke();
  await runtime.poke();
  const signal = { t: "reply", id: 3, parent: 2, root: 1, n: 2 };
  assert.deepEqual([onRoot, onReply, elsewhere].map((ws) => ws.of("reply")), [[signal], [signal], []]);
  assert.doesNotMatch(JSON.stringify(onRoot.sent), /secret/);
});

test("nobody hears of a reply the public can't see, staff included", async () => {
  const spoilers = [
    ["the reply is hidden", "UPDATE posts SET visibility = 'hidden' WHERE id = 2"],
    ["the reply is gone", "DELETE FROM posts WHERE id = 2"],
    ["the root is hidden", "UPDATE posts SET visibility = 'hidden' WHERE id = 1"],
    ["its author is banned", `UPDATE posts SET author_id = ${BANNED} WHERE id = 2`],
    ["the root's author is banned", `UPDATE posts SET author_id = ${BANNED} WHERE id = 1`],
  ];
  for (const [why, sql] of spoilers) {
    const { post, run, runtime, watching } = await live();
    const tabs = [await watching(runtime.member(BOB)), await watching(runtime.join()), await watching(runtime.member(ADMIN, { staff: true }))];
    post(2, ANN, { parent: 1 });
    run(sql);
    await runtime.poke();
    assert.deepEqual(tabs.map((ws) => ws.of("reply").length), [0, 0, 0], why);
  }
});

test("a block pair hears nothing about each other, whoever did the blocking", async () => {
  const { post, runtime, watching } = await live();
  const tabs = {
    ann: await watching(runtime.member(ANN)), blo: await watching(runtime.member(BLOCKED)),
    staff: await watching(runtime.member(BLOCKED, { staff: true })), guest: await watching(runtime.join()),
  };
  const heard = () => Object.values(tabs).map((ws) => ws.of("reply").length);
  post(2, ANN, { parent: 1 });
  await runtime.poke();
  assert.deepEqual(heard(), [1, 0, 1, 1]);
  post(3, BLOCKED, { parent: 1 });
  await runtime.poke();
  assert.deepEqual(heard(), [1, 1, 2, 2]);
});

test("a held reply is signalled when it's approved, even after a nap", async () => {
  const { post, run, runtime, watching } = await live();
  post(2, ANN, { parent: 1, visibility: "hidden" });
  run("INSERT INTO post_approvals (post_id, status, created_at) VALUES (2, 'pending', ?)", NOW);
  const ws = await watching(runtime.join());
  post(3, ANN, { parent: 1, visibility: "hidden" });
  await runtime.poke();
  runtime.restart();
  assert.equal(ws.of("reply").length, 0);
  run("UPDATE posts SET visibility = 'public'");
  await runtime.poke();
  assert.deepEqual(ws.of("reply").map(({ id }) => id).sort(), [2, 3]);
});

test("a tab that says late what it watches still gets the reply, unless it's gone by then", async () => {
  const { post, run, runtime, watching } = await live();
  const [ws, blocked, late] = [await runtime.join(), await runtime.member(BLOCKED), await runtime.join()];
  post(2, ANN, { parent: 1 });
  await runtime.poke();
  await watching(ws);
  await watching(blocked);
  assert.deepEqual([ws, blocked].map((tab) => tab.of("reply").length), [1, 0]);
  run("UPDATE posts SET visibility = 'hidden' WHERE id = 2");
  await watching(late);
  assert.equal(late.of("reply").length, 0);
});

test("a tab that says what it watches while the hub is reading gets the reply", async () => {
  const { env, post, runtime, watching } = await live();
  const [early, late] = [await watching(runtime.join()), await runtime.join()];
  post(2, ANN, { parent: 1 });
  const prepare = env.FORUM_DB.prepare.bind(env.FORUM_DB);
  let said = null;
  env.FORUM_DB.prepare = (sql) => {
    if (sql.includes("FROM blocks")) said ??= runtime.say(late, { watch: 1 });
    return prepare(sql);
  };
  await runtime.poke();
  await said;
  assert.deepEqual([early, late].map((ws) => ws.of("reply").length), [1, 1]);
});

test("the unread number goes to its owner only, and counts only what they may see", async () => {
  const { post, run, runtime } = await live();
  const [bob, ann] = [await runtime.member(BOB), await runtime.member(ANN)];
  post(2, ANN, { parent: 1 });
  post(3, ANN, { parent: 1, visibility: "hidden" });
  for (const reply of [2, 3]) say(run, "notifications", "user_id, target_post_id, reply_id", BOB, 1, reply);
  await runtime.poke();
  assert.deepEqual([bob.of("unread"), ann.of("unread")], [[{ t: "unread", count: 1 }], []]);
});

test("staff with an app without the admin tools open get their own number in each", async () => {
  const { post, run, runtime } = await live();
  const [desk, app] = [await runtime.member(ADMIN, { staff: true }), await runtime.member(ADMIN)];
  post(2, ANN, { parent: 1, visibility: "hidden" });
  say(run, "notifications", "user_id, target_post_id, reply_id", ADMIN, 1, 2);
  await runtime.poke();
  assert.deepEqual([desk, app].map((ws) => ws.of("unread").at(-1)?.count), [1, 0]);
});

test("a burst of bells is finished by the next alarms", async () => {
  const { post, run, runtime } = await live();
  post(2, ANN, { parent: 1 });
  const tabs = [];
  for (let id = 100; id < 145; id += 1) {
    run("INSERT INTO users (id, username, username_key, password_salt, password_hash, created_at, role) VALUES (?, ?, ?, 's', 'h', 1, 'member')", id, "m" + id, "m" + id);
    tabs.push(await runtime.member(id));
  }
  for (let id = 100; id < 145; id += 1) say(run, "notifications", "user_id, target_post_id, reply_id", id, 1, 2);
  await runtime.poke();
  assert.equal(tabs.filter((ws) => ws.of("unread").length === 1).length, 20);
  assert.ok(runtime.alarmAt <= Date.now() + 2_000, "the rest is due right away");
  await runtime.hub.alarm();
  await runtime.hub.alarm();
  assert.ok(tabs.every((ws) => ws.of("unread").length === 1));
});

test("old chat tables reach nobody", async () => {
  const { run, runtime } = await live();
  const tabs = [await runtime.member(ANN), await runtime.member(BOB), await runtime.join()];
  const before = tabs.map((ws) => ws.sent.length);
  run("INSERT INTO dm_threads (id, user_a, user_b, created_at) VALUES (1, ?, ?, 1)", ANN, BOB);
  say(run, "dm_messages", "thread_id, user_id, body", 1, ANN, "psst");
  say(run, "chat_messages", "user_id, body", ANN, "psst");
  await runtime.poke();
  assert.deepEqual(tabs.map((ws) => ws.sent.length), before);
});

test("who's online: connected members are on it, invisible and banned ones aren't, and blocks work both ways", async () => {
  const { run, runtime } = await live();
  run("INSERT INTO presence (user_id, last_seen, invisible) VALUES (?, 0, 1)", ADMIN);
  const guest = await runtime.join();
  const ann = await runtime.member(ANN, { blocked: [BLOCKED] });
  for (const id of [ADMIN, BANNED, BOB]) await runtime.member(id);
  const blo = await runtime.member(BLOCKED, { blocked: [ANN] });
  assert.deepEqual(names(blo.of("hello")[0]), ["Blo"], "the roster is a minute old, but you're always on your own");
  runtime.store.delete("roster");
  await runtime.hub.alarm();
  assert.deepEqual([guest, ann, blo].map((ws) => names(ws.of("roster").at(-1))), [["Ann", "Bob", "Blo"], ["Ann", "Bob"], ["Bob", "Blo"]]);
  assert.doesNotMatch(JSON.stringify(guest.sent), /last_seen|Mia|Ban/);
  const before = guest.of("roster").length;
  await runtime.hub.alarm();
  assert.equal(guest.of("roster").length, before, "nothing changed, so it isn't sent again");
});

test("going invisible, and coming back, shows at once while the rest of the roster rests", async () => {
  const { run, runtime } = await live();
  const guest = await runtime.join();
  await runtime.member(ANN, { blocked: [BLOCKED] });
  const bob = await runtime.member(BOB);
  const blo = await runtime.member(BLOCKED, { blocked: [ANN] });
  runtime.store.delete("roster");
  await runtime.hub.alarm();
  const latest = () => [guest, bob, blo].map((ws) => names(ws.of("roster").at(-1)));
  assert.deepEqual(latest(), [["Ann", "Bob", "Blo"], ["Ann", "Bob", "Blo"], ["Bob", "Blo"]]);
  run("INSERT INTO presence (user_id, last_seen, invisible) VALUES (?, 0, 1)", ANN);
  await runtime.poke(`?roster=1&member=${ANN}`);
  assert.deepEqual(latest(), [["Bob", "Blo"], ["Bob", "Blo"], ["Bob", "Blo"]]);
  assert.deepEqual(names((await runtime.join()).of("hello")[0]), ["Bob", "Blo"], "a new visitor doesn't get the old list");
  run("UPDATE presence SET invisible = 0 WHERE user_id = ?", ANN);
  await runtime.poke(`?roster=1&member=${ANN}`);
  assert.deepEqual(latest(), [["Ann", "Bob", "Blo"], ["Ann", "Bob", "Blo"], ["Bob", "Blo"]], "and whoever they blocked still doesn't see them");
});

test("a block made since the list was read counts when it's told again", async () => {
  const { run, runtime } = await live();
  await runtime.member(ANN);
  await runtime.member(BOB);
  runtime.store.delete("roster");
  await runtime.hub.alarm();
  run("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, 1)", ADMIN, ANN);
  const mia = await runtime.member(ADMIN, { staff: false, blocked: [ANN] });
  assert.ok(!names(mia.of("hello")[0]).includes("Ann"));
  run("INSERT INTO presence (user_id, last_seen, invisible) VALUES (?, 0, 1)", BOB);
  await runtime.poke(`?roster=1&member=${BOB}`);
  assert.ok(!names(mia.of("roster").at(-1)).includes("Ann"));
});

test("a roster that couldn't be read is tried again at the next heartbeat", async () => {
  const { env, runtime } = await live();
  const guest = await runtime.join();
  await runtime.member(ANN);
  await runtime.poke("?roster=1");
  runtime.store.set("roster", { ...runtime.store.get("roster"), at: Date.now() - 61_000 });
  const { prepare } = env.FORUM_DB;
  env.FORUM_DB.prepare = (sql) => {
    if (sql.includes("FROM users u")) throw new Error("D1 down");
    return prepare.call(env.FORUM_DB, sql);
  };
  await runtime.hub.alarm();
  assert.equal(runtime.store.get("state").rosterDirty, true);
  env.FORUM_DB.prepare = prepare;
  await runtime.hub.alarm();
  assert.deepEqual(names(guest.of("roster").at(-1)), ["Ann"]);
});

test("the heartbeat finds what a lost poke missed, survives a database hiccup and retires old sockets", async () => {
  const { env, post, runtime, watching } = await live();
  const ws = await watching(runtime.join());
  assert.equal(ws.of("hello")[0].gap, true, "a hub that just started asks tabs to catch up");
  post(2, ANN, { parent: 1 });
  const { batch } = env.FORUM_DB;
  env.FORUM_DB.batch = async () => { throw new Error("D1 down"); };
  await runtime.hub.alarm();
  assert.deepEqual([ws.of("hb").length, ws.of("reply").length], [1, 0]);
  env.FORUM_DB.batch = batch;
  await runtime.hub.alarm();
  assert.equal(ws.of("reply").length, 1);
  assert.ok(runtime.alarmAt >= Date.now() + HEARTBEAT_MS - 1_000);
  ws.attachment.at = Date.now() - 2 * SOCKET_MAX_AGE_MS;
  await runtime.hub.alarm();
  assert.equal(ws.closed, 4000);
});

test("an empty hub keeps nothing and reads nothing", async () => {
  const { env, runtime } = await live();
  await runtime.leave(await runtime.join());
  assert.deepEqual([runtime.alarmAt, runtime.store.size], [null, 0]);
  env.FORUM_DB.prepare = () => assert.fail("an empty hub read the database");
  await runtime.poke("?roster=1");
});

test("too many tabs from one place are refused, junk is ignored and floods are cut off", async () => {
  const { runtime } = await live();
  for (let n = 0; n < MAX_SOCKETS_PER_KEY; n += 1) await runtime.join({ key: "same" });
  const visitor = JSON.stringify({ userId: 0, staff: false, key: "same", blocked: [], unread: null });
  const refused = await runtime.hub.fetch(new Request("https://live.internal/connect", { headers: { "X-Live-Visitor": visitor } }));
  assert.equal(refused.status, 429);
  const ws = await runtime.join();
  for (const junk of ["{", "[]", "null", '{"watch":-1}', '{"watch":"1 OR 1"}', "x".repeat(5000)]) await runtime.say(ws, junk);
  assert.equal(ws.attachment.watch, 0);
  for (let n = 0; n < 60; n += 1) await runtime.say(ws, { watch: n });
  assert.equal(ws.closed, 1008);
});

// --- the Worker's side -------------------------------------------------------

const UPGRADE = { Upgrade: "websocket" };

async function connected() {
  const small = await live();
  const { seen, LIVE_HUB } = liveBinding(small.runtime);
  small.env.LIVE_HUB = LIVE_HUB;
  const open = async (as, headers = {}) => (await as("live", "GET", undefined, { ...UPGRADE, ...headers })).status;
  return { ...small, seen, open };
}

test("connecting tells the hub who it is and nothing else the browser sent", async () => {
  const { run, seen, open, ann, guest } = await connected();
  assert.equal(await open(ann, { "X-Live-Visitor": '{"userId":1,"staff":true}' }), 101);
  assert.deepEqual(seen.visitors[0], { userId: ANN, staff: false, key: "member:" + ANN, blocked: [BLOCKED], unread: 0 });
  assert.deepEqual([...seen.headers[0].keys()].sort(), ["upgrade", "x-live-visitor"], "the session cookie stays in the Worker");
  assert.equal(run("SELECT COUNT(*) AS n FROM presence WHERE user_id = ?", ANN)[0].n, 1);
  assert.equal(await open(guest, { "CF-Connecting-IP": "203.0.113.7" }), 101);
  assert.equal(seen.visitors[1].userId, 0);
  assert.doesNotMatch(JSON.stringify(seen.visitors[1]), /203\.0\.113/);
});

test("guests are counted per network, so one IPv6 line is one place", async () => {
  const { seen, open, guest } = await connected();
  for (const ip of ["2001:db8:1:2::1", "2001:db8:1:2:ffff::9", "2001:db8:1:3::1"]) await open(guest, { "CF-Connecting-IP": ip });
  const [one, two, other] = seen.visitors.map(({ key }) => key);
  assert.equal(one, two);
  assert.notEqual(one, other);
});

test("other sites, plain requests, a full hub, a missing hub and login_required are each refused", async () => {
  const { env, setting, seen, open, ann, guest } = await connected();
  assert.deepEqual([await open(ann, { Origin: "https://evil.example" }), await open(ann, { Origin: "" })], [403, 403]);
  const plain = await guest("live");
  assert.deepEqual([plain.status, plain.headers.get("Upgrade")], [426, "websocket"]);
  assert.deepEqual(seen.visitors, []);
  for (const status of [429, 503]) {
    seen.status = status;
    assert.equal(await open(guest), status);
  }
  setting("setting.login_required", "true");
  seen.visitors.length = 0;
  assert.equal(await open(guest), 403);
  assert.deepEqual(seen.visitors, []);
  delete env.LIVE_HUB;
  assert.equal(await open(ann), 404);
});

test("a write reaches open tabs, reads and refused writes don't wake the hub, and a broken hub never fails a write", async () => {
  const { runtime, seen, open, watching, bob, ann, guest } = await connected();
  const tab = await watching(runtime.member(BOB));
  assert.equal((await ann("posts/1/replies", "POST", { body: "hello there!" })).status, 201);
  assert.deepEqual([tab.of("reply").length, tab.of("unread").map(({ count }) => count)], [1, [1]]);
  seen.calls.length = 0;
  await bob("posts");
  await guest("posts", "POST", { body: "no session" });
  assert.deepEqual(seen.calls, []);
  seen.broken = true;
  assert.equal((await ann("posts/1/replies", "POST", { body: "still works" })).status, 201);
  assert.equal((await ann("posts/1/replies", "POST", { body: "and again" })).status, 201);
  assert.equal(seen.calls.length, 1, "it's left alone for a while");
  assert.equal(await open(guest), 503);
});

test("only finished requests that can change something wake the hub", async () => {
  const asked = [];
  const env = { LIVE_HUB: { getByName: () => ({ fetch: async (url) => { asked.push(new URL(url).pathname); return new Response(null); } }) } };
  const pokesFor = async (path, method = "POST", status = 200) => {
    asked.length = 0;
    const waiting = [];
    pokeAfterWrite(new Request(`https://forum.test${path}`, { method }), new Response(null, { status }), env, { waitUntil: (task) => waiting.push(task) });
    await Promise.all(waiting);
    return asked.length;
  };
  assert.equal(await pokesFor("/api/posts"), 1);
  assert.equal(await pokesFor("/mcp"), 1, "MCP has tools that write");
  assert.equal(await pokesFor("/a2a"), 0, "the A2A agent only reads");
  assert.equal(await pokesFor("/api/vitals"), 0);
  assert.equal(await pokesFor("/api/posts", "GET"), 0);
  assert.equal(await pokesFor("/api/posts", "POST", 403), 0);
});

test("beta has the live connection; the live site polls and needs no new Durable Object class", async () => {
  const { unstable_readConfig: readConfig } = await import("wrangler");
  const settings = (env) => {
    const { durable_objects: { bindings }, migrations } = readConfig({ config: fileURLToPath(new URL("../wrangler.toml", import.meta.url)), env }, { hideWarnings: true });
    return [bindings.map(({ name }) => name), migrations.map(({ tag }) => tag)];
  };
  // "" is the live site. Only a class its Worker already has can be tested before everybody gets it.
  assert.deepEqual(settings(""), [["ANUBIS"], ["v1"]]);
  assert.deepEqual(settings("beta"), [["ANUBIS", "LIVE_HUB", "READY"], ["v1", "v2", "v3"]]);
});
