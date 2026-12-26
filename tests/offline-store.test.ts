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

// Offline threads storage (perf wave 2026-12): per-account namespacing, the
// wipe on sign-out / account switch / expired session, the 50-thread and
// 14-day caps, and every purge path (server verdicts, blocks, non-public
// rows), so a saved copy never shows a hidden, deleted or blocked post.
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import {
  OFFLINE_MAX_AGE_MS, OFFLINE_MAX_THREADS, STILL_VISIBLE_PATH, accountNamespace, applyVerdict, clearAllOffline,
  listOutbox, listSavedThreads, memoryStore, planPrune, purgeAuthor, putOutboxItem, readSavedThread,
  revalidateSaved, sanitizeThread, saveThread, setOfflineBackends, syncOfflineOwner, withoutAuthor,
} from "#client/offline-store.js";
import type { SavedThread } from "#client/offline-store.js";

let threads = memoryStore();
let outbox = memoryStore();
beforeEach(() => {
  threads = memoryStore();
  outbox = memoryStore();
  setOfflineBackends({ threads, outbox });
});

const DAY = 24 * 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 26);
const reply = (id: number, author: number, visibility = "public") => ({ id, body: "reply " + id, visibility, author: { id: author } });
const thread = (id: number, author = 1, replies = [reply(id * 10 + 1, 2), reply(id * 10 + 2, 3)]) =>
  ({ id, body: "thread " + id, visibility: "public", author: { id: author }, replies });

test("the namespace is a hash, not the member id, and differs per account", async () => {
  const a = await accountNamespace(7);
  assert.match(a, /^[0-9a-f]{32}$/);
  assert.notEqual(a, await accountNamespace(8));
  assert.equal(a, await accountNamespace("7"));
  assert.ok(!a.includes("7") || a !== "7");
});

test("guests save nothing", async () => {
  assert.equal(await syncOfflineOwner(null), null);
  await saveThread(thread(1), NOW);
  assert.equal(threads.map.size, 0);
});

test("a saved copy keeps only public rows; a non-public root isn't kept at all", () => {
  const clean = sanitizeThread(thread(1, 1, [reply(11, 2), reply(12, 2, "hidden"), reply(13, 2)]));
  assert.deepEqual(clean?.replies.map((row) => row.id), [11, 13]);
  assert.equal(sanitizeThread({ ...thread(2), visibility: "hidden" }), null);
  assert.equal(sanitizeThread({ id: "x" }), null);
});

test("saving a thread that turned hidden drops the old copy", async () => {
  await syncOfflineOwner(1);
  await saveThread(thread(5), NOW);
  assert.ok(await readSavedThread(5, NOW));
  await saveThread({ ...thread(5), visibility: "hidden" }, NOW + 1);
  assert.equal(await readSavedThread(5, NOW + 1), null);
});

test("caps: at most 50 threads, nothing older than 14 days", async () => {
  const records: SavedThread[] = Array.from({ length: 60 }, (_, index) => ({
    ns: "n", id: index + 1, savedAt: NOW - index * 60_000, post: thread(index + 1),
  }));
  records.push({ ns: "n", id: 999, savedAt: NOW - OFFLINE_MAX_AGE_MS - 1, post: thread(999) });
  const { keep, drop } = planPrune(records, NOW);
  assert.equal(keep.length, OFFLINE_MAX_THREADS);
  assert.deepEqual(keep.map((row) => row.id), Array.from({ length: 50 }, (_, index) => index + 1));
  assert.equal(drop.length, 11);
  await syncOfflineOwner(1);
  for (let id = 1; id <= 55; id += 1) await saveThread(thread(id), NOW + id);
  assert.equal((await listSavedThreads(NOW + 60)).length, 50);
  assert.equal(await readSavedThread(1, NOW + 60), null, "the oldest went");
  assert.equal((await listSavedThreads(NOW + 56 + 15 * DAY)).length, 0, "expired copies never show");
});

test("another account signing in on the same browser wipes threads AND outbox first", async () => {
  await syncOfflineOwner(1);
  await saveThread(thread(1), NOW);
  const ns1 = await accountNamespace(1);
  await putOutboxItem({ key: "k".repeat(20), ns: ns1, threadId: 1, targetId: 1, body: "hi", createdAt: NOW, state: "waiting" });
  await syncOfflineOwner(1);
  assert.ok(await readSavedThread(1, NOW), "same account keeps its copies");
  await syncOfflineOwner(2);
  assert.equal(await readSavedThread(1, NOW), null);
  assert.equal(outbox.map.size, 0);
  assert.deepEqual(await listOutbox(), []);
});

test("signing out or an expired session (session user null) wipes everything", async () => {
  await syncOfflineOwner(1);
  await saveThread(thread(1), NOW);
  await syncOfflineOwner(null);
  assert.equal(threads.map.size, 0);
  await syncOfflineOwner(1);
  await saveThread(thread(1), NOW);
  await clearAllOffline();
  assert.equal(threads.map.size, 0);
});

test("server verdicts: an invisible root drops the thread, invisible replies drop out", async () => {
  const saved: SavedThread = { ns: "n", id: 1, savedAt: NOW, post: thread(1) };
  assert.equal(applyVerdict(saved, undefined), null, "no answer for a thread = dropped");
  assert.equal(applyVerdict(saved, { id: 1, visible: false, replies: [] }), null);
  assert.deepEqual(applyVerdict(saved, { id: 1, visible: true, replies: [12] })?.post.replies.map((row) => row.id), [12]);
});

test("revalidateSaved asks the endpoint and purges what the server says is gone", async () => {
  await syncOfflineOwner(1);
  await saveThread(thread(1), NOW);
  await saveThread(thread(2), NOW);
  const asked: unknown[] = [];
  await revalidateSaved(async (path, options) => {
    asked.push([path, options]);
    return { threads: [{ id: 1, visible: true, replies: [11] }, { id: 2, visible: false, replies: [] }] };
  }, NOW);
  assert.equal((asked[0] as unknown[])[0], STILL_VISIBLE_PATH);
  const sent = (asked[0] as [string, { body: { threads: { id: number; replies: number[] }[] } }])[1].body.threads;
  assert.deepEqual([...sent].sort((a, b) => a.id - b.id), [{ id: 1, replies: [11, 12] }, { id: 2, replies: [21, 22] }]);
  assert.deepEqual((await readSavedThread(1, NOW))?.post.replies.map((row) => row.id), [11]);
  assert.equal(await readSavedThread(2, NOW), null);
});

test("revalidateSaved: a malformed answer drops every copy; a failed ask keeps them", async () => {
  await syncOfflineOwner(1);
  await saveThread(thread(1), NOW);
  await assert.rejects(revalidateSaved(async () => { throw new TypeError("Failed to fetch"); }, NOW));
  assert.ok(await readSavedThread(1, NOW), "offline: nothing changes");
  await revalidateSaved(async () => ({ nope: true }), NOW);
  assert.equal(await readSavedThread(1, NOW), null, "unverifiable = unsafe = gone");
});

test("blocking a member drops their replies and threads they started, right away", async () => {
  const saved: SavedThread = { ns: "n", id: 1, savedAt: NOW, post: thread(1, 1, [reply(11, 2), reply(12, 3)]) };
  assert.deepEqual(withoutAuthor(saved, 2)?.post.replies.map((row) => row.id), [12]);
  assert.equal(withoutAuthor(saved, 1), null);
  await syncOfflineOwner(9);
  await saveThread(thread(1, 1, [reply(11, 2), reply(12, 3)]), NOW);
  await saveThread(thread(2, 2), NOW);
  await purgeAuthor(2);
  assert.deepEqual((await readSavedThread(1, NOW))?.post.replies.map((row) => row.id), [12]);
  assert.equal(await readSavedThread(2, NOW), null);
});

test("no IndexedDB: every call is a quiet no-op", async () => {
  setOfflineBackends({ threads: null, outbox: null });
  assert.equal(await syncOfflineOwner(1), (await accountNamespace(1)));
  await saveThread(thread(1), NOW);
  assert.deepEqual(await listSavedThreads(NOW), []);
  await purgeAuthor(1);
  await clearAllOffline();
});
