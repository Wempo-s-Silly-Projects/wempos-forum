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

// The live connection's hub (api/live/hub.ts): who hears about what. The
// visibility law comes first: a reply nobody may see is never signalled, a
// block pair hears nothing about each other, and no signal carries text.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeEnv } from "./helpers/d1.ts";
import { now, seedBan, seedPost, seedUser } from "./helpers/seed.ts";
import { FakeHubRuntime } from "./helpers/live.ts";
import { HEARTBEAT_MS, MAX_SOCKETS_PER_KEY, SOCKET_MAX_AGE_MS } from "../api/live/hub.ts";

async function world() {
  const env = makeEnv();
  const db = env.__sqlite;
  const ana = await seedUser(db, { username: "ana" });
  const ben = await seedUser(db, { username: "ben" });
  const cat = await seedUser(db, { username: "cat" });
  const root = seedPost(db, { authorId: ana, body: "root" });
  return { env, db, ana, ben, cat, root, live: new FakeHubRuntime(env) };
}
const block = (db: Awaited<ReturnType<typeof world>>["db"], from: number, to: number) =>
  db.prepare("INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)").run(from, to, now());

test("a new reply is signalled to everyone on that post, without its text", async () => {
  const { db, live, ben, cat, root } = await world();
  const watcher = await live.join({ userId: cat, key: "u" + cat });
  const guest = await live.join();
  const elsewhere = await live.join();
  await live.say(watcher, { watch: root });
  await live.say(guest, { watch: root });
  const id = seedPost(db, { authorId: ben, body: "very secret words", parentId: root });
  await live.poke();
  assert.deepEqual(watcher.of("reply"), [{ t: "reply", id, parent: root, root, n: 2 }]);
  assert.equal(guest.of("reply").length, 1);
  assert.equal(elsewhere.of("reply").length, 0);
  assert.doesNotMatch(JSON.stringify(watcher.sent), /secret/);
  await live.poke();
  assert.equal(watcher.of("reply").length, 1, "signalled once");
});

test("a reply to a reply reaches the root's page and the reply's own page", async () => {
  const { db, live, ana, ben, root } = await world();
  const first = seedPost(db, { authorId: ben, body: "one", parentId: root });
  const onRoot = await live.join();
  const onReply = await live.join();
  await live.say(onRoot, { watch: root });
  await live.say(onReply, { watch: first });
  const id = seedPost(db, { authorId: ana, body: "two", parentId: first });
  await live.poke();
  assert.deepEqual(onRoot.of("reply").map((m) => [m.id, m.parent, m.root]), [[id, first, root]]);
  assert.equal(onReply.of("reply").length, 1);
});

for (const [name, spoil] of [
  ["the reply is hidden", (w: Awaited<ReturnType<typeof world>>, id: number) => w.db.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(id)],
  ["the reply was deleted", (w, id) => w.db.prepare("DELETE FROM posts WHERE id = ?").run(id)],
  ["its author is banned", (w) => seedBan(w.db, w.ben)],
  ["the root is hidden", (w) => w.db.prepare("UPDATE posts SET visibility = 'hidden' WHERE id = ?").run(w.root)],
  ["the root's author is banned", (w) => seedBan(w.db, w.ana)],
] as [string, (w: Awaited<ReturnType<typeof world>>, id: number) => unknown][]) {
  test(`nobody is signalled when ${name}`, async () => {
    const w = await world();
    const sockets = [await w.live.join({ userId: w.cat, key: "u" }), await w.live.join(), await w.live.join({ userId: 99, staff: true, key: "s" })];
    for (const ws of sockets) await w.live.say(ws, { watch: w.root });
    spoil(w, seedPost(w.db, { authorId: w.ben, body: "x", parentId: w.root }));
    await w.live.poke();
    for (const ws of sockets) assert.equal(ws.of("reply").length, 0);
  });
}

test("a block in either direction silences the pair; staff and others still hear", async () => {
  for (const flip of [false, true]) {
    const { db, live, ana, ben, cat, root } = await world();
    block(db, flip ? ben : cat, flip ? cat : ben);
    const blocked = await live.join({ userId: cat, key: "c" });
    const other = await live.join({ userId: ana, key: "a" });
    const staff = await live.join({ userId: cat, staff: true, key: "s" });
    for (const ws of [blocked, other, staff]) await live.say(ws, { watch: root });
    seedPost(db, { authorId: ben, body: "x", parentId: root });
    await live.poke();
    assert.equal(blocked.of("reply").length, 0);
    assert.equal(other.of("reply").length, 1);
    assert.equal(staff.of("reply").length, 1);
  }
});

test("a held reply is signalled when it becomes public, even after the hub slept", async () => {
  const { db, live, ben, root } = await world();
  const ws = await live.join();
  await live.say(ws, { watch: root });
  const id = seedPost(db, { authorId: ben, body: "held", parentId: root, visibility: "hidden" });
  await live.poke();
  assert.equal(ws.of("reply").length, 0);
  live.restart();
  db.prepare("UPDATE posts SET visibility = 'public' WHERE id = ?").run(id);
  await live.poke();
  assert.deepEqual(ws.of("reply").map((m) => m.id), [id]);
});

test("a reply that was waiting for approval before anyone connected is signalled once approved", async () => {
  const { db, live, ben, root } = await world();
  const id = seedPost(db, { authorId: ben, body: "held", parentId: root, visibility: "hidden" });
  db.prepare("INSERT INTO post_approvals (post_id, status, created_at) VALUES (?, 'pending', ?)").run(id, now());
  const ws = await live.join();
  await live.say(ws, { watch: root });
  db.prepare("UPDATE posts SET visibility = 'public' WHERE id = ?").run(id);
  await live.poke();
  assert.deepEqual(ws.of("reply").map((m) => m.id), [id]);
});

test("a reply that landed just before the page said what it watches is replayed", async () => {
  const { db, live, ben, cat, root } = await world();
  block(db, cat, ben);
  const ws = await live.join();
  const blocked = await live.join({ userId: cat, key: "c" });
  const id = seedPost(db, { authorId: ben, body: "x", parentId: root });
  await live.poke();
  await live.say(ws, { watch: root });
  await live.say(blocked, { watch: root });
  assert.deepEqual(ws.of("reply").map((m) => m.id), [id]);
  assert.equal(blocked.of("reply").length, 0);
});

test("a reply hidden or deleted right after it landed isn't replayed", async () => {
  for (const spoil of ["UPDATE posts SET visibility = 'hidden' WHERE id = ?", "DELETE FROM posts WHERE id = ?"]) {
    const { db, live, ben, root } = await world();
    const ws = await live.join();
    const id = seedPost(db, { authorId: ben, body: "x", parentId: root });
    await live.poke();
    db.prepare(spoil).run(id);
    await live.say(ws, { watch: root });
    assert.equal(ws.of("reply").length, 0);
  }
});

test("the first connection is told to catch up; one joining a settled hub is not", async () => {
  const { live } = await world();
  const first = await live.join();
  assert.equal(first.of("hello")[0]?.gap, true);
  const state = live.store.get("state") as { since: number };
  live.store.set("state", { ...state, since: Date.now() - 60_000 });
  live.restart();
  const second = await live.join();
  assert.equal(second.of("hello")[0]?.gap, false);
});

test("the unread number goes to its owner only, and leaves out what they may not see", async () => {
  const { db, live, ana, ben, cat, root } = await world();
  const owner = await live.join({ userId: ana, key: "a" });
  const other = await live.join({ userId: cat, key: "c" });
  const reply = seedPost(db, { authorId: ben, body: "x", parentId: root });
  const hidden = seedPost(db, { authorId: ben, body: "y", parentId: root, visibility: "hidden" });
  const bell = db.prepare("INSERT INTO notifications (user_id, target_post_id, reply_id, created_at) VALUES (?, ?, ?, ?)");
  bell.run(ana, root, reply, now());
  bell.run(ana, root, hidden, now());
  await live.poke();
  assert.deepEqual(owner.of("unread"), [{ t: "unread", count: 1 }]);
  assert.equal(other.of("unread").length, 0);
});

test("a burst for more members than one run may count is finished by the next alarm", async () => {
  const { db, live, ben, root } = await world();
  const reply = seedPost(db, { authorId: ben, body: "x", parentId: root });
  const sockets = [];
  for (let i = 0; i < 45; i += 1) {
    const id = await seedUser(db, { username: "m" + i });
    sockets.push(await live.join({ userId: id, key: "u" + id }));
    db.prepare("INSERT INTO notifications (user_id, target_post_id, reply_id, created_at) VALUES (?, ?, ?, ?)").run(id, root, reply, now());
  }
  // Seen as new: the hub looked before they were written.
  const state = live.store.get("state") as { cursors: Record<string, number> };
  live.store.set("state", { ...state, cursors: { ...state.cursors, notifications: 0 } });
  live.restart();
  await live.poke();
  assert.ok((live.alarmAt ?? Infinity) <= Date.now() + 2_000, "the rest is due right away");
  await live.hub.alarm();
  await live.hub.alarm();
  assert.ok(sockets.every((ws) => ws.of("unread").length === 1));
});

test("chat: only the people in a conversation hear about it, and a block pair doesn't", async () => {
  const { db, live, ana, ben, cat } = await world();
  const a = await live.join({ userId: ana, key: "a" });
  const b = await live.join({ userId: ben, key: "b" });
  const c = await live.join({ userId: cat, key: "c" });
  const guest = await live.join();
  const thread = Number(db.prepare("INSERT INTO dm_threads (user_a, user_b, created_at) VALUES (?, ?, ?)").run(ana, ben, now()).lastInsertRowid);
  const dm = () => db.prepare("INSERT INTO dm_messages (thread_id, user_id, body, created_at) VALUES (?, ?, 'psst', ?)").run(thread, ana, now());
  dm();
  await live.poke();
  assert.deepEqual([a, b, c, guest].map((ws) => ws.of("dm").length), [1, 1, 0, 0]);
  assert.doesNotMatch(JSON.stringify(b.sent), /psst/);
  block(db, ben, ana);
  dm();
  await live.poke();
  assert.equal(b.of("dm").length, 1);
  db.prepare("INSERT INTO chat_messages (user_id, body, created_at) VALUES (?, 'hi', ?)").run(ana, now());
  await live.poke();
  assert.deepEqual([b, c, guest].map((ws) => ws.of("lobby").length), [0, 1, 0], "the lobby follows blocks too, and guests can't read it");
});

test("chat: a banned member's messages signal nobody", async () => {
  const { db, live, ana, ben, cat } = await world();
  const b = await live.join({ userId: ben, key: "b" });
  const thread = Number(db.prepare("INSERT INTO dm_threads (user_a, user_b, created_at) VALUES (?, ?, ?)").run(ana, ben, now()).lastInsertRowid);
  const group = Number(db.prepare("INSERT INTO dm_groups (name, creator_id, created_at) VALUES ('g', ?, ?)").run(cat, now()).lastInsertRowid);
  for (const id of [ana, ben]) db.prepare("INSERT INTO dm_group_members (group_id, user_id, joined_at) VALUES (?, ?, ?)").run(group, id, now());
  const post = {
    dm: () => db.prepare("INSERT INTO dm_messages (thread_id, user_id, body, created_at) VALUES (?, ?, 'x', ?)").run(thread, ana, now()),
    group: () => db.prepare("INSERT INTO dm_group_messages (group_id, user_id, body, created_at) VALUES (?, ?, 'x', ?)").run(group, ana, now()),
    lobby: () => db.prepare("INSERT INTO chat_messages (user_id, body, created_at) VALUES (?, 'x', ?)").run(ana, now()),
  };
  const heard = async (kind: keyof typeof post) => {
    const before = b.sent.length;
    post[kind]();
    await live.poke();
    return b.sent.length - before;
  };
  assert.deepEqual([await heard("dm"), await heard("group"), await heard("lobby")], [1, 1, 1]);
  seedBan(db, ana);
  assert.deepEqual([await heard("dm"), await heard("group"), await heard("lobby")], [0, 0, 0]);
});

test("who's online: connected members show up, invisible and banned ones don't, blocks hide both ways", async () => {
  const { db, live, ana, ben, cat, root } = await world();
  assert.ok(root);
  const dan = await seedUser(db, { username: "dan" });
  db.prepare("INSERT INTO presence (user_id, last_seen, invisible) VALUES (?, 0, 1)").run(cat);
  seedBan(db, dan);
  block(db, ana, ben);
  await live.join({ userId: ana, key: "a", blocked: [ben] });
  await live.join({ userId: cat, key: "c" });
  await live.join({ userId: dan, key: "d" });
  const b = await live.join({ userId: ben, key: "b", blocked: [ana] });
  const guest = await live.join();
  live.store.delete("roster");
  live.restart();
  await live.hub.alarm();
  const names = (ws: typeof guest) => (ws.of("roster").at(-1)?.online as { username: string }[]).map((m) => m.username);
  assert.deepEqual(names(guest), ["ana", "ben"]);
  assert.deepEqual(names(b), ["ben"]);
  assert.doesNotMatch(JSON.stringify(guest.sent), /last_seen|cat|dan/);
  const late = await live.join({ userId: ana, key: "a2", blocked: [ben] });
  assert.deepEqual((late.of("hello")[0]?.online as { username: string }[]).map((m) => m.username), ["ana"]);
});

test("someone joining while the roster rests finds themselves on it, unless they're invisible or banned", async () => {
  const { db, live, ana, ben, cat } = await world();
  const dan = await seedUser(db, { username: "dan" });
  db.prepare("INSERT INTO presence (user_id, last_seen, invisible) VALUES (?, 0, 1)").run(cat);
  seedBan(db, dan);
  await live.join({ userId: ben, key: "b" });
  const names = async (id: number) => {
    const ws = await live.join({ userId: id, key: "k" + id });
    return (ws.of("hello")[0]?.online as { username: string }[]).map((member) => member.username);
  };
  assert.deepEqual(await names(ana), ["ana", "ben"]);
  assert.deepEqual(await names(cat), ["ben"]);
  assert.deepEqual(await names(dan), ["ben"]);
  assert.deepEqual(await names(ben), ["ben"]);
});

test("going invisible or visible shows at once, also while the roster rests, and blocks still count", async () => {
  const { db, live, ana, ben, cat } = await world();
  block(db, ana, ben);
  await live.join({ userId: ana, key: "a", blocked: [ben] });
  const guest = await live.join();
  const blocked = await live.join({ userId: ben, key: "b", blocked: [ana] });
  await live.join({ userId: cat, key: "c" });
  const names = (list: unknown) => (list as { username: string }[]).map((member) => member.username);
  const press = async (invisible: number) => {
    db.prepare("INSERT INTO presence (user_id, last_seen, invisible) VALUES (?, ?, ?) " +
      "ON CONFLICT(user_id) DO UPDATE SET last_seen = excluded.last_seen, invisible = excluded.invisible").run(ana, now(), invisible);
    await live.hub.fetch(new Request("https://live.invalid/poke?roster=1&member=" + ana, { method: "POST" }));
  };
  const heard = guest.of("roster").length;
  await press(1);
  assert.equal(guest.of("roster").length, heard + 1, "open tabs hear it");
  assert.ok(!names(guest.of("roster").at(-1)?.online).includes("ana"));
  assert.ok(!names((await live.join()).of("hello")[0]?.online).includes("ana"), "new visitors don't see them either");
  await press(0);
  assert.ok(names(guest.of("roster").at(-1)?.online).includes("ana"));
  assert.ok(!names(blocked.of("roster").at(-1)?.online).includes("ana"), "not to somebody they blocked");
  await press(0);
  assert.equal(guest.of("roster").length, heard + 2, "nothing new, nothing sent");
});

test("the roster isn't sent again while it stays the same", async () => {
  const { live, ana } = await world();
  const ws = await live.join({ userId: ana, key: "a" });
  live.store.delete("roster");
  live.restart();
  await live.hub.alarm();
  const before = ws.of("roster").length;
  await live.hub.alarm();
  await live.hub.alarm();
  assert.equal(ws.of("roster").length, before);
});

test("an empty hub does nothing: no alarm, no stored state, no database reads", async () => {
  const { live, env } = await world();
  const ws = await live.join();
  assert.ok(live.alarmAt);
  await live.leave(ws);
  assert.equal(live.alarmAt, null);
  assert.equal(live.store.size, 0);
  let reads = 0;
  const prepare = env.FORUM_DB.prepare.bind(env.FORUM_DB);
  env.FORUM_DB.prepare = ((sql: string) => { reads += 1; return prepare(sql); });
  await live.poke();
  assert.equal(reads, 0);
});

test("the heartbeat keeps going, finds what a lost poke missed, and retires old sockets", async () => {
  const { db, live, ben, root } = await world();
  const ws = await live.join();
  await live.say(ws, { watch: root });
  seedPost(db, { authorId: ben, body: "x", parentId: root });
  await live.hub.alarm();
  assert.equal(ws.of("hb").length, 1);
  assert.equal(ws.of("reply").length, 1);
  assert.ok((live.alarmAt ?? 0) >= Date.now() + HEARTBEAT_MS - 1_000);
  ws.attachment = { ...(ws.attachment as object), at: Date.now() - 2 * SOCKET_MAX_AGE_MS };
  await live.hub.alarm();
  assert.ok(ws.closed);
});

test("a failing database never stops the heartbeat, and the reply comes once it's back", async () => {
  const { db, env, live, ben, root } = await world();
  const ws = await live.join();
  await live.say(ws, { watch: root });
  seedPost(db, { authorId: ben, body: "x", parentId: root });
  const { batch } = env.FORUM_DB;
  env.FORUM_DB.batch = (async () => { throw new Error("D1 down"); });
  await live.hub.alarm();
  assert.equal(ws.of("hb").length, 1);
  assert.ok(live.alarmAt);
  env.FORUM_DB.batch = batch;
  await live.hub.alarm();
  assert.equal(ws.of("reply").length, 1);
});

test("limits: too many sockets from one place are refused, junk and floods are dropped", async () => {
  const { live } = await world();
  for (let i = 0; i < MAX_SOCKETS_PER_KEY; i += 1) await live.join({ key: "same" });
  const refused = await live.hub.fetch(new Request("https://live.internal/connect", {
    headers: { Upgrade: "websocket", "X-Live-Visitor": JSON.stringify({ userId: 0, staff: false, key: "same", blocked: [], unread: null }) },
  }));
  assert.equal(refused.status, 429);
  const ws = await live.join();
  for (const junk of ["{", "[]", "null", '{"watch":-1}', '{"watch":"1 OR 1"}', "x".repeat(5000)]) await live.say(ws, junk);
  assert.equal((ws.attachment as { watch: number }).watch, 0);
  for (let i = 0; i < 200 && ws.closed === null; i += 1) await live.say(ws, { watch: i });
  assert.ok(ws.closed);
});

test("the connected members' ids are handed to the forum's own presence reads", async () => {
  const { live, ana } = await world();
  await live.join({ userId: ana, key: "a" });
  await live.join({ userId: ana, key: "a" });
  await live.join();
  const answer = await live.hub.fetch(new Request("https://live.internal/members"));
  assert.deepEqual(await answer.json(), { ids: [ana] });
});
