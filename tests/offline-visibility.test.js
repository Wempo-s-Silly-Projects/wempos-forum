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

// POST /api/posts/still-visible: which saved copies a member may keep.
import assert from "node:assert/strict";
import { test } from "node:test";
import { MOST_REPLIES, MOST_THREADS } from "../api/offline-visibility.js";
import * as store from "../public/js/core/offline-store.js";
import { ANN, BANNED, BLOCKED, BOB, forum } from "./helpers/forum.js";

const PATH = "posts/still-visible";
const [ROOT, FINE, HIDDEN, BY_BLOCKED, BY_BANNED, HIDDEN_ROOT, UNDER_HIDDEN, BANNED_ROOT, OTHER_ROOT, ELSEWHERE, GONE] = [10, 11, 12, 13, 14, 20, 21, 30, 40, 41, 99];

async function world() {
  const site = await forum();
  const { post } = site;
  post(ROOT, BOB);
  post(FINE, BOB, { parent: ROOT });
  post(HIDDEN, BOB, { parent: ROOT, visibility: "hidden" });
  post(BY_BLOCKED, BLOCKED, { parent: ROOT });
  post(BY_BANNED, BANNED, { parent: ROOT });
  post(HIDDEN_ROOT, BOB, { visibility: "hidden" });
  post(UNDER_HIDDEN, BOB, { parent: HIDDEN_ROOT });
  post(BANNED_ROOT, BANNED);
  post(OTHER_ROOT, ANN);
  post(ELSEWHERE, BOB, { parent: OTHER_ROOT });
  return site;
}

const ask = async (asker, threads) => {
  const { status, body } = await asker(PATH, "POST", { threads });
  assert.equal(status, 200, JSON.stringify(body));
  return body.threads;
};
const no = (id) => ({ id, visible: false, replies: [] });

test("a member keeps what they may read, and only where it was", async () => {
  const { ann, blocked } = await world();
  assert.deepEqual(await ask(ann, [
    { id: ROOT, replies: [FINE, HIDDEN, BY_BLOCKED, BY_BANNED, ELSEWHERE, GONE] }, { id: HIDDEN_ROOT, replies: [UNDER_HIDDEN] }, { id: BANNED_ROOT, replies: [] }, { id: GONE, replies: [] },
  ]), [{ id: ROOT, visible: true, replies: [FINE] }, no(HIDDEN_ROOT), no(BANNED_ROOT), no(GONE)]);
  // The other side of the block.
  assert.deepEqual(await ask(blocked, [{ id: OTHER_ROOT, replies: [ELSEWHERE] }, { id: ROOT, replies: [FINE] }]), [no(OTHER_ROOT), { id: ROOT, visible: true, replies: [FINE] }]);
});

test("staff get no more than a member, and nothing lands in the staff log", async () => {
  const { admin, owner, run } = await world();
  for (const staff of [admin, owner]) {
    assert.deepEqual(await ask(staff, [{ id: ROOT, replies: [FINE, HIDDEN, BY_BANNED] }, { id: HIDDEN_ROOT, replies: [UNDER_HIDDEN] }]), [{ id: ROOT, visible: true, replies: [FINE] }, no(HIDDEN_ROOT)]);
  }
  assert.equal(run("SELECT COUNT(*) AS n FROM staff_actions")[0].n, 0);
});

test("guests and lists that make no sense are refused", async () => {
  const { guest, ann } = await world();
  assert.equal((await guest(PATH, "POST", { threads: [] })).status, 401);
  assert.equal((await ann(PATH, "POST", { threads: [] }, { "X-CSRF-Token": "" })).status, 403);
  const tooManyThreads = Array.from({ length: MOST_THREADS + 1 }, (_, index) => ({ id: index + 1, replies: [] }));
  const tooManyReplies = [{ id: 1, replies: Array.from({ length: MOST_REPLIES + 1 }, (_, index) => index + 1) }];
  for (const threads of ["x", undefined, [null], [{ id: "nope", replies: [] }], [{ id: 1 }], [{ id: 1, replies: [0] }], tooManyThreads, tooManyReplies]) {
    assert.equal((await ann(PATH, "POST", { threads })).status, 400, JSON.stringify(threads)?.slice(0, 60));
  }
  assert.deepEqual(await ask(ann, []), []);
});

test("the most a browser keeps fits in one request", async () => {
  const { ann } = await world();
  assert.deepEqual([store.MOST_THREADS, store.MOST_REPLIES], [MOST_THREADS, MOST_REPLIES]);
  const threads = Array.from({ length: MOST_THREADS }, (_, thread) => ({ id: 100_000_000 + thread, replies: Array.from({ length: MOST_REPLIES }, (__, one) => 200_000_000 + one) }));
  assert.equal((await ask(ann, [{ id: ROOT, replies: [FINE] }, ...threads.slice(1)])).filter(({ visible }) => visible).length, 1);
});

test("the key for what waits: always the same for one member, another for everybody else, none for a guest", async () => {
  const { ann, bob, guest, env } = await world();
  env.PASSWORD_PEPPER = "a made-up pepper for tests, long enough";
  const keyOf = async (asker) => (await asker("me/line-key")).body;
  const first = await keyOf(ann);
  assert.equal(first.userId, ANN);
  assert.equal(Buffer.from(first.key, "base64").length, 32);
  assert.deepEqual(await keyOf(ann), first);
  assert.notEqual((await keyOf(bob)).key, first.key);
  assert.equal((await guest("me/line-key")).status, 401);
  env.PASSWORD_PEPPER = "";
  assert.equal((await ann("me/line-key")).status, 503);
});
