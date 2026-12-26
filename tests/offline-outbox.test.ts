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

// Offline reply outbox (perf wave 2026-12): a reply written offline is sent
// exactly once, whatever the network does (lost answers, drops mid-flush,
// reconnect storms) and however many tabs flush at once. The fake server
// below dedupes on Idempotency-Key like api/replies.ts does.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { listOutbox, memoryStore, setOfflineBackends, syncOfflineOwner } from "#client/offline-store.js";
import type { OutboxItem } from "#client/offline-store.js";
import {
  defaultLock, flushOutbox, isNetworkFailure, isRetryableFailure, pendingReplies, queueReply,
} from "#client/offline-outbox.js";

beforeEach(async () => {
  setOfflineBackends({ threads: memoryStore(), outbox: memoryStore() });
  await syncOfflineOwner(1);
});

const httpError = (status: number, message = "nope") => Object.assign(new Error(message), { status });
const netError = () => new TypeError("Failed to fetch");
const key = (n: number) => `offline-reply-key-${String(n).padStart(4, "0")}`;

function fakeServer() {
  const posts = new Map<string, { body: string; id: number }>();
  let nextId = 100;
  return {
    posts,
    // Like POST /api/posts/:id/replies: a known key replays the first reply.
    accept(item: OutboxItem) {
      const seen = posts.get(item.key);
      if (seen) return seen;
      const created = { body: item.body, id: nextId++ };
      posts.set(item.key, created);
      return created;
    },
  };
}

test("a queued reply waits, shows for its thread, then goes out once", async () => {
  await queueReply({ threadId: 5, targetId: 5, body: "hello from the tunnel", idempotencyKey: key(1) });
  assert.deepEqual((await pendingReplies(5)).map((item) => [item.body, item.state]), [["hello from the tunnel", "waiting"]]);
  assert.deepEqual(await pendingReplies(6), []);
  const server = fakeServer();
  const result = await flushOutbox(async (item) => server.accept(item));
  assert.deepEqual(result, { sent: 1, failed: 0, kept: 0 });
  assert.equal(server.posts.size, 1);
  assert.deepEqual(await listOutbox(), []);
});

test("answer lost after the server saved it: the retry replays, still one reply", async () => {
  await queueReply({ threadId: 5, targetId: 5, body: "once", idempotencyKey: key(1) });
  const server = fakeServer();
  let calls = 0;
  const send = async (item: OutboxItem) => {
    calls += 1;
    const saved = server.accept(item);
    if (calls === 1) throw netError();
    return saved;
  };
  assert.deepEqual(await flushOutbox(send), { sent: 0, failed: 0, kept: 1 });
  assert.equal((await listOutbox()).length, 1, "kept for the next try");
  assert.deepEqual(await flushOutbox(send), { sent: 1, failed: 0, kept: 0 });
  assert.equal(server.posts.size, 1);
  assert.equal(calls, 2);
});

test("flaky reconnects: drops mid-flush keep order and send each reply exactly once", async () => {
  for (let n = 1; n <= 6; n += 1) await queueReply({ threadId: 5, targetId: 5, body: "reply " + n, idempotencyKey: key(n) }, 1000 + n);
  const server = fakeServer();
  const order: string[] = [];
  let attempt = 0;
  const send = async (item: OutboxItem) => {
    attempt += 1;
    if (attempt % 3 === 0) throw netError(); // every third try the signal drops
    if (attempt % 4 === 0) { server.accept(item); throw netError(); } // or the answer is lost
    order.push(item.body);
    return server.accept(item);
  };
  for (let round = 0; round < 20 && (await listOutbox()).length; round += 1) await flushOutbox(send);
  assert.deepEqual(await listOutbox(), []);
  assert.equal(server.posts.size, 6);
  assert.deepEqual([...server.posts.values()].map((post) => post.body), ["reply 1", "reply 2", "reply 3", "reply 4", "reply 5", "reply 6"]);
});

test("two tabs flushing at once send each reply once (lock), and even without the lock the key dedupes", async () => {
  for (let n = 1; n <= 3; n += 1) await queueReply({ threadId: 5, targetId: 5, body: "r" + n, idempotencyKey: key(n) }, n);
  const server = fakeServer();
  let sends = 0;
  const slowSend = async (item: OutboxItem) => {
    sends += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return server.accept(item);
  };
  const [a, b] = await Promise.all([flushOutbox(slowSend, { lock: defaultLock }), flushOutbox(slowSend, { lock: defaultLock })]);
  assert.equal(a.sent + b.sent, 3);
  assert.equal(sends, 3, "the second tab found an empty outbox");
  assert.equal(server.posts.size, 3);

  for (let n = 4; n <= 6; n += 1) await queueReply({ threadId: 5, targetId: 5, body: "r" + n, idempotencyKey: key(n) }, n);
  const noLock = async <T>(run: () => Promise<T>) => run();
  await Promise.all([flushOutbox(slowSend, { lock: noLock }), flushOutbox(slowSend, { lock: noLock })]);
  assert.equal(server.posts.size, 6, "racing tabs still make one reply per key");
  assert.deepEqual(await listOutbox(), []);
});

test("a clear refusal marks the reply failed (kept visible); 410 counts as delivered; 5xx/429 retry", async () => {
  await queueReply({ threadId: 5, targetId: 5, body: "locked thread", idempotencyKey: key(1) }, 1);
  await queueReply({ threadId: 5, targetId: 5, body: "already in, since deleted", idempotencyKey: key(2) }, 2);
  await queueReply({ threadId: 5, targetId: 5, body: "server sad", idempotencyKey: key(3) }, 3);
  const send = async (item: OutboxItem) => {
    if (item.key === key(1)) throw httpError(403, "this thread is locked");
    if (item.key === key(2)) throw httpError(410);
    throw httpError(503);
  };
  assert.deepEqual(await flushOutbox(send), { sent: 1, failed: 1, kept: 1 });
  const left = await listOutbox();
  assert.deepEqual(left.map((item) => [item.body, item.state, item.error ?? ""]),
    [["locked thread", "failed", "this thread is locked"], ["server sad", "waiting", ""]]);
  assert.deepEqual(await flushOutbox(async () => ({})), { sent: 1, failed: 0, kept: 0 }, "failed ones are never re-sent by themselves");
  assert.ok(isRetryableFailure(httpError(429)) && isRetryableFailure(netError()) && !isRetryableFailure(httpError(400)));
});

test("an account change drops the outbox and stops a flush in progress", async () => {
  await queueReply({ threadId: 5, targetId: 5, body: "mine", idempotencyKey: key(1) }, 1);
  await queueReply({ threadId: 5, targetId: 5, body: "mine too", idempotencyKey: key(2) }, 2);
  const server = fakeServer();
  const send = async (item: OutboxItem) => {
    const saved = server.accept(item);
    await syncOfflineOwner(2); // someone else signs in mid-flush
    return saved;
  };
  await flushOutbox(send);
  assert.equal(server.posts.size, 1, "nothing of account 1 is sent under account 2");
  assert.deepEqual(await listOutbox(), []);
  await syncOfflineOwner(null);
  await assert.rejects(queueReply({ threadId: 5, targetId: 5, body: "guest", idempotencyKey: key(3) }), /signed out/);
});

test("isNetworkFailure: no HTTP answer only, never our own bugs", () => {
  assert.ok(isNetworkFailure(new TypeError("Failed to fetch"), false));
  assert.ok(isNetworkFailure(new TypeError("NetworkError when attempting to fetch resource."), false));
  assert.ok(isNetworkFailure(new TypeError("Load failed"), false));
  assert.ok(isNetworkFailure(new TypeError("whatever"), true), "the browser says offline");
  assert.ok(!isNetworkFailure(new TypeError("x is not a function"), false));
  assert.ok(!isNetworkFailure(httpError(500), true));
  assert.ok(!isNetworkFailure(Object.assign(new TypeError("Failed to fetch"), { name: "AbortError" }), true));
});
