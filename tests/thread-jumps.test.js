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

// Jumps in a thread: GET /api/posts/:id/replies with after, around, at, by or
// word. What each viewer gets is held against the posts themselves, worked out
// the slow way here.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ADMIN, ANN, BANNED, BLOCKED, BOB, NOW, OWNER, forum } from "./helpers/forum.js";

const ids = ({ body }) => body.replies.map(({ id }) => id);

/** A thread of 60 direct replies by Bob, ids 100, 110, ... with a minute between them. */
async function longThread() {
  const all = await forum();
  all.post(10, ANN);
  for (let id = 100; id < 700; id += 10) all.post(id, BOB, { parent: 10, body: `reply number ${id}.`, at: NOW - 100_000 + id * 6 });
  return all;
}

test("after and around give a window with both its edges", async () => {
  const { guest } = await longThread();
  const next = await guest("posts/10/replies?after=130&limit=3");
  assert.deepEqual([ids(next), next.body.nextBefore, next.body.nextAfter, next.body.target], [[140, 150, 160], 140, 160, null]);
  const end = await guest("posts/10/replies?after=670&limit=3");
  assert.deepEqual([ids(end), end.body.nextAfter], [[680, 690], null]);
  const around = await guest("posts/10/replies?around=300&limit=8");
  assert.deepEqual([ids(around), around.body.target], [[280, 290, 300, 310, 320, 330, 340, 350], { id: 300, under: null }]);
  const start = await guest("posts/10/replies?around=100&limit=8");
  assert.deepEqual([ids(start)[0], start.body.nextBefore], [100, null]);
  const last = await guest("posts/10/replies?around=690&limit=8");
  assert.deepEqual([ids(last), last.body.nextAfter], [[620, 630, 640, 650, 660, 670, 680, 690], null]);
  assert.equal(ids(await guest("posts/10/replies?around=300")).length, 40);
});

test("a date, a member, a word", async () => {
  const { guest, post } = await longThread();
  post(355, ANN, { parent: 350, body: "nested WÖRD by ann", at: NOW - 50 });
  post(705, ANN, { parent: 10, body: "and || a hidden treat || wörd", at: NOW - 40 });
  const target = async (query) => (await guest(`posts/10/replies?${query}`)).body.target;
  assert.deepEqual(await target(`at=${NOW - 100_000 + 401 * 6}`), { id: 410, under: null });
  assert.deepEqual(await target("at=0"), { id: 100, under: null });
  assert.deepEqual(await target(`at=${NOW + 99}`), { id: 705, under: null }, "after the last one: the last one");
  assert.deepEqual(await target("by=ann"), { id: 355, under: 350 });
  assert.deepEqual(await target("by=@Ann&past=355"), { id: 705, under: null });
  assert.equal(await target("by=ann&past=705"), null);
  assert.deepEqual(await target("by=ann&dir=prev"), { id: 705, under: null });
  assert.deepEqual(await target("by=ann&dir=prev&past=705"), { id: 355, under: 350 });
  assert.deepEqual(await target("word=w%C3%B6rd"), { id: 355, under: 350 });
  assert.deepEqual(await target("word=W%C3%96RD&past=355"), { id: 705, under: null });
  assert.deepEqual(await target("word=NUMBER%20420."), { id: 420, under: null });
  assert.equal(await target("word=treat"), null, "a word in a spoiler isn't found");
  assert.equal(await target("word=%40"), null, "the index's own signs aren't text");
  const under = await guest("posts/350/replies?around=355");
  assert.deepEqual([ids(under), under.body.target], [[355], { id: 355, under: null }]);
  assert.deepEqual(await (await guest("posts/350/replies?word=nested")).body.target, { id: 355, under: null });
});

test("a date leads to the first reply in the thread that's no older, also past ones with an older date", async () => {
  const { guest, post } = await longThread();
  const at = async (when) => (await guest(`posts/10/replies?at=${when}`)).body.target.id;
  post(800, BOB, { parent: 10, body: "brought over from an old forum", at: 5000 });
  post(801, BOB, { parent: 10, body: "new again", at: NOW - 10 });
  post(802, BOB, { parent: 10, body: "older than the one before it", at: NOW - 20 });
  assert.deepEqual([await at(4000), await at(NOW - 30), await at(NOW - 10), await at(NOW)], [100, 801, 801, 802]);
  post(150 + 5, BANNED, { parent: 10, body: "not for anybody", at: NOW + 5 });
  assert.equal(await at(NOW), 802, "one nobody may read changes nothing");
});

test("what isn't there and what may not be seen answer the same", async () => {
  const { guest, ann, bob, run, post } = await longThread();
  post(301, BANNED, { parent: 10, body: "zebra" });
  post(302, BOB, { parent: 10, body: "zebra", visibility: "hidden" });
  post(303, BOB, { parent: 301, body: "zebra under a banned one" });
  post(304, BOB, { parent: 302, body: "zebra under a hidden one" });
  post(305, BLOCKED, { parent: 10, body: "zebra by blo" });
  post(306, BOB, { parent: 305, body: "zebra under blo" });
  const nothing = (await guest("posts/10/replies?by=nobody_here")).body;
  assert.deepEqual(nothing, { replies: [], nextBefore: null, nextAfter: null, target: null });
  assert.deepEqual((await guest("posts/10/replies?by=ban")).body, nothing);
  assert.deepEqual((await guest("posts/10/replies?by=mia")).body, nothing);
  assert.deepEqual((await ann("posts/10/replies?by=blo")).body, nothing);
  assert.deepEqual((await ann("posts/10/replies?word=zebra")).body, nothing);
  assert.equal((await bob("posts/10/replies?word=zebra")).body.target.id, 305);
  for (const gone of [301, 302, 303, 304]) assert.equal((await guest(`posts/10/replies?around=${gone}`)).body.target.id, 305, `${gone}: the next one instead`);
  assert.equal((await ann("posts/10/replies?around=306")).body.target.id, 310);
  run("DELETE FROM bans");
  assert.equal((await guest("posts/10/replies?word=zebra")).body.target.id, 301, "an unban shows at once");
  assert.equal((await guest("posts/11/replies?word=zebra")).status, 404);
});

test("a long run of replies nobody may read is stepped over", async () => {
  const { guest, post } = await longThread();
  for (let id = 1000; id < 3000; id += 1) post(id, BANNED, { parent: 10, body: "spam number" });
  post(3000, BOB, { parent: 10, body: "phew" });
  assert.deepEqual(ids(await guest("posts/10/replies?after=690")), [3000]);
  assert.equal((await guest("posts/10/replies?around=1500")).body.target.id, 3000);
  assert.equal((await guest("posts/10/replies?word=number&past=690")).body.target, null);
});

test("wrong questions are refused", async () => {
  const { guest } = await longThread();
  for (const query of ["after=x", "around=0", "at=yesterday", "word=", `word=${"x".repeat(101)}`, "by=ann&dir=up", "by=ann&past=x", "after=1&word=a", "before=5&at=5", "after=1&limit=0", "after=1&limit=81"]) {
    assert.equal((await guest(`posts/10/replies?${query}`)).status, 400, query);
  }
});

test("everybody's walk through a messy thread is what they may read, in order", async () => {
  const { guest, ann, bob, owner, blocked, post, run } = await forum();
  let seed = 11;
  const pick = (n) => { seed = (seed * 48271) % 2147483647; return seed % n; };
  const authors = [OWNER, ADMIN, ANN, BOB, BANNED, BLOCKED];
  const people = { guest: [guest, []], ann: [ann, [BLOCKED]], bob: [bob, []], owner: [owner, []], blocked: [blocked, [ANN]] };
  const all = new Map();
  post(10, BOB);
  for (let id = 100; id < 1000; id += 1) {
    const direct = [...all.values()].filter(({ parent }) => parent === 10);
    const parent = direct.length && pick(3) === 0 ? direct[pick(direct.length)].id : 10;
    const reply = { id, parent, author: authors[pick(6)], text: ["apple pie", "banana split", "cherry"][pick(3)], open: pick(8) > 0 };
    all.set(id, reply);
    post(id, reply.author, { parent, body: reply.text, visibility: reply.open ? "public" : "hidden" });
  }
  for (const [name, [ask, shut]] of Object.entries(people)) {
    const mayRead = ({ author, open, parent }) => open && author !== BANNED && !shut.includes(author) && (parent === 10 || mayRead(all.get(parent)));
    const readable = [...all.values()].filter(mayRead);
    const direct = readable.filter(({ parent }) => parent === 10).map(({ id }) => id);
    const walked = [];
    for (let after = 1; after !== null;) {
      const { body } = await ask(`posts/10/replies?after=${after}&limit=37`);
      walked.push(...body.replies);
      after = body.nextAfter;
    }
    assert.deepEqual(walked.map(({ id }) => id), direct, `${name} walks forward`);
    for (const { id, subReplyCount } of walked) assert.equal(subReplyCount, readable.filter(({ parent }) => parent === id).length, `${name}: replies under ${id}`);
    const back = [];
    for (let before = null, isFirst = true; isFirst || before !== null; isFirst = false) {
      const { body } = await ask(`posts/10/replies?limit=41${before === null ? "" : `&before=${before}`}`);
      back.unshift(...body.replies.map(({ id }) => id));
      before = body.nextBefore;
    }
    assert.deepEqual(back, direct, `${name} walks back`);
    for (const [query, wanted] of [["word=banana", ({ text }) => text.startsWith("banana")], [`by=bob`, ({ author }) => author === BOB]]) {
      for (const dir of ["next", "prev"]) {
        const hits = [];
        for (let past = null; hits.length < 1000;) {
          const { body } = await ask(`posts/10/replies?${query}&dir=${dir}&limit=1${past === null ? "" : `&past=${past}`}`);
          if (!body.target) break;
          assert.equal(body.replies[0].id, body.target.under ?? body.target.id);
          past = body.target.id;
          hits.push(past);
          if (hits.length === 25) break;
        }
        const right = readable.filter(wanted).map(({ id }) => id);
        assert.deepEqual(hits, (dir === "next" ? right : right.reverse()).slice(0, 25), `${name}: ${query} ${dir}`);
      }
    }
  }
  assert.ok(run("SELECT COUNT(*) AS n FROM thread_index")[0].n > 2);
});
