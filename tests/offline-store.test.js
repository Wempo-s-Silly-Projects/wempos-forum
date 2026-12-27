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

// What a member can read without a line, and the replies that wait: only their
// own, never a hidden post, and nothing is sent twice.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  KEPT_MS, MOST_REPLIES, MOST_THREADS, currentOwner, forgetAuthor, forgetOffline, ownerName, recheckThreads, saveThread, savedThread, savedThreads, setOwner, useStores,
} from "../public/js/core/offline-store.js";
import { discardReply, isNetworkFailure, queueReply, sendWaiting, waitingReplies } from "../public/js/core/outbox.js";

function memory() {
  const kept = new Map();
  return {
    kept,
    get: async (key) => structuredClone(kept.get(key)),
    all: async () => [...kept.values()].map((value) => structuredClone(value)),
    set: async (key, value) => { kept.set(key, structuredClone(value)); },
    remove: async (key) => { kept.delete(key); },
    clear: async () => kept.clear(),
  };
}
const broken = () => Object.fromEntries(["get", "all", "set", "remove", "clear"].map((name) => [name, async () => { throw new Error("blocked"); }]));

const NOW = 1_800_000_000_000;
const post = (id, replies = [], more = {}) => ({ id, body: `post ${id}`, visibility: "public", author: { id: 7 }, replies, ...more });
const reply = (id, author = 7, visibility = "public") => ({ id, body: `reply ${id}`, visibility, author: { id: author } });
const replyIds = async (id) => (await savedThread(id, NOW))?.post.replies.map((one) => one.id);

let stores;
beforeEach(async () => {
  stores = { threads: memory(), outbox: memory() };
  useStores(stores);
  await setOwner(1);
});

test("an opened post is kept for its member, without the hidden parts", async () => {
  await saveThread(post(5, [reply(6), reply(7, 7, "hidden")]), NOW);
  assert.deepEqual(await replyIds(5), [6]);
  assert.equal((await savedThread(5, NOW)).post.body, "post 5");

  await saveThread(post(5, [], { visibility: "hidden" }), NOW + 1);
  assert.equal(await savedThread(5, NOW + 1), null, "hidden since: the old copy goes too");
});

test("no member's number is written down", async () => {
  await saveThread(post(5), NOW);
  assert.match(await ownerName(1), /^[0-9a-f]{32}$/);
  for (const key of stores.threads.kept.keys()) assert.match(key, /^(?:meta:owner|t:[0-9a-f]{32}:5)$/);
});

test("the newest ones stay, for two weeks", async () => {
  for (let id = 1; id <= MOST_THREADS + 3; id += 1) await saveThread(post(id), NOW + id);
  const ids = (await savedThreads(NOW + 100)).map((thread) => thread.id);
  assert.equal(ids.length, MOST_THREADS);
  assert.equal(ids[0], MOST_THREADS + 3);
  assert.ok(!ids.includes(3));
  assert.equal(stores.threads.kept.size, MOST_THREADS + 1, "and the owner");
  assert.deepEqual(await savedThreads(NOW + 100 + KEPT_MS), []);
  assert.deepEqual(await savedThreads(NOW - KEPT_MS), [], "a clock that jumped");

  await saveThread(post(99, Array.from({ length: MOST_REPLIES + 5 }, (_, index) => reply(1000 + index))), NOW + 200);
  assert.equal((await savedThread(99, NOW + 200)).post.replies.length, MOST_REPLIES);
});

test("somebody else, a guest or signing out: everything goes", async () => {
  const fill = async () => {
    await saveThread(post(5), NOW);
    await queueReply({ threadId: 5, targetId: 5, body: "hi", key: "k1" }, NOW);
  };
  const isEmpty = () => [...stores.threads.kept.keys()].filter((key) => key !== "meta:owner").length + stores.outbox.kept.size === 0;
  await fill();
  await setOwner(1);
  assert.ok(!isEmpty(), "the same member keeps them");
  await setOwner(2);
  assert.ok(isEmpty());
  await fill();
  await setOwner(null);
  assert.ok(isEmpty());
  await saveThread(post(5), NOW);
  assert.ok(isEmpty(), "a guest saves nothing");
  await setOwner(2);
  await fill();
  await forgetOffline();
  assert.ok(isEmpty());
  assert.equal(currentOwner(), null);
});

test("the offline page, where nobody is signed in, reads what the last member saved", async () => {
  await saveThread(post(5), NOW);
  useStores(stores);
  assert.equal(currentOwner(), null);
  assert.equal((await savedThread(5, NOW)).id, 5);
});

test("blocking somebody drops their posts and replies", async () => {
  await saveThread(post(5, [reply(6, 8), reply(7)]), NOW);
  await saveThread(post(9, [], { author: { id: 8 } }), NOW);
  await forgetAuthor(8);
  assert.deepEqual(await replyIds(5), [7]);
  assert.equal(await savedThread(9, NOW), null);
});

test("the forum says what may stay", async () => {
  await saveThread(post(5, [reply(6), reply(7)]), NOW);
  await saveThread(post(8), NOW);
  await saveThread(post(9), NOW);
  let asked = null;
  await recheckThreads(async (threads) => {
    asked = threads.toSorted((a, b) => a.id - b.id);
    return { threads: [{ id: 5, visible: true, replies: [7] }, { id: 8, visible: false, replies: [] }] };
  }, NOW);
  assert.deepEqual(asked, [{ id: 5, replies: [6, 7] }, { id: 8, replies: [] }, { id: 9, replies: [] }]);
  assert.deepEqual(await replyIds(5), [7]);
  assert.deepEqual((await savedThreads(NOW)).map(({ id }) => id), [5], "one it doesn't mention goes too");

  await assert.rejects(recheckThreads(async () => { throw new TypeError("Failed to fetch"); }, NOW));
  assert.deepEqual(await replyIds(5), [7], "no answer changes nothing");
  await recheckThreads(async () => "what?", NOW);
  assert.deepEqual(await savedThreads(NOW), [], "an answer that makes no sense drops everything");
  await recheckThreads(() => assert.fail("nothing saved, nothing asked"), NOW);
});

test("without a database nothing is kept and nothing breaks", async () => {
  useStores({ threads: broken(), outbox: broken() });
  await setOwner(1);
  await saveThread(post(5), NOW);
  assert.deepEqual(await savedThreads(NOW), []);
  assert.deepEqual(await waitingReplies(5), []);
  await assert.rejects(queueReply({ threadId: 5, targetId: 5, body: "hi", key: "k1" }));
  await forgetOffline();
});

// ---- Replies that wait

const queue = (number, threadId = 5) => queueReply({ threadId, targetId: threadId, body: `reply ${number}`, key: `k${number}` }, NOW + number);
const refusal = (status, message = "no") => Object.assign(new Error(message), { status });
const bodies = (items) => items.map(({ body }) => body);

/** Like the real one: a key it knows gets the reply it already made. */
function server() {
  const made = new Map();
  return { made, take: async ({ key, body }) => { made.set(key, body); } };
}

test("a reply waits in its own thread, then goes out once", async () => {
  await queue(1);
  await queue(2, 6);
  assert.deepEqual(bodies(await waitingReplies(5)), ["reply 1"]);
  const forum = server();
  assert.deepEqual(bodies(await sendWaiting(forum.take)), ["reply 1", "reply 2"]);
  assert.deepEqual(await sendWaiting(() => assert.fail("nothing waits")), []);
  assert.equal(forum.made.size, 2);
});

test("a line that comes and goes: in order, and each one once", async () => {
  for (let number = 1; number <= 6; number += 1) await queue(number);
  const forum = server();
  let tries = 0;
  const shaky = async (item) => {
    tries += 1;
    if (tries % 3 === 0) throw new TypeError("Failed to fetch");
    await forum.take(item);
    if (tries % 4 === 0) throw new TypeError("Failed to fetch"); // it arrived, the answer didn't
  };
  for (let round = 0; round < 20; round += 1) await sendWaiting(shaky);
  assert.deepEqual([...forum.made.values()], [1, 2, 3, 4, 5, 6].map((number) => `reply ${number}`));
  assert.deepEqual(await waitingReplies(5), []);
});

test("a clear no is kept to show, trouble waits, and deleted since counts as sent", async () => {
  for (const number of [1, 2, 3]) await queue(number);
  const answers = { k1: 403, k2: 410, k3: 503 };
  const sent = await sendWaiting(async ({ key }) => { throw refusal(answers[key], "this thread is locked"); });
  assert.deepEqual(bodies(sent), ["reply 2"]);
  assert.deepEqual((await waitingReplies(5)).map(({ key, state, error }) => [key, state, error]), [["k1", "failed", "this thread is locked"], ["k3", "waiting", undefined]]);

  const again = [];
  await sendWaiting(async ({ key }) => { again.push(key); });
  assert.deepEqual(again, ["k3"], "a refused one is never sent by itself");
  await discardReply("k1");
  assert.deepEqual(await waitingReplies(5), []);
});

test("somebody else signs in halfway: nothing more goes out", async () => {
  await queue(1);
  await queue(2);
  const forum = server();
  await sendWaiting(async (item) => {
    await forum.take(item);
    await setOwner(2);
  });
  assert.equal(forum.made.size, 1);
  assert.equal(stores.outbox.kept.size, 0);
  await setOwner(null);
  await assert.rejects(queue(3), /signed in/);
});

test("only a missing answer is a missing line, never a bug of ours", () => {
  for (const words of ["Failed to fetch", "NetworkError when attempting to fetch resource.", "Load failed"]) assert.ok(isNetworkFailure(new TypeError(words), false), words);
  assert.ok(isNetworkFailure(new TypeError("whatever"), true), "the browser says there's no line");
  assert.ok(!isNetworkFailure(new TypeError("x is not a function"), false));
  assert.ok(!isNetworkFailure(refusal(500), true));
  assert.ok(!isNetworkFailure(new DOMException("stopped", "AbortError"), true));
});
