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

// What a member does without a signal, against the real Worker: it goes out
// once, in order, nobody else can read it, and a clear no is explained.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { setOwner } from "../public/js/core/offline-store.js";
import { ASK_AGAIN_MS, baseOf, reword, sendOrWait, sendWaiting, throwAway, tidy, tryAgain, waiting, writeDown } from "../public/js/core/outbox.js";
import { lineTo, newDevice } from "./helpers/device.js";
import { ANN, BOB, NOW, forum } from "./helpers/forum.js";
import { png } from "./helpers/png.js";

const like = (target, value = "like") => ({ kind: "set", target, slot: "reaction", path: "/api/posts/{post}/reaction", ...(value ? { method: "PUT", data: { value } } : { method: "DELETE" }) });
const save = (target, isOn = true) => ({ kind: "set", target, slot: "bookmark", path: "/api/posts/{post}/bookmark", method: isOn ? "PUT" : "DELETE" });
const post = (body, more = {}) => ({ kind: "post", body, board: null, gifs: [], ...more });
const reply = (target, body, threadId = target) => ({ kind: "reply", target, threadId, body, gifs: [] });

let f;
let line;
let stores;
beforeEach(async () => {
  stores = newDevice();
  f = await forum();
  f.env.PASSWORD_PEPPER = "a made-up pepper for tests, long enough";
  f.run("UPDATE users SET created_at = ?", NOW - 90 * 86400);
  f.post(1, BOB, { body: "bob's post" });
  f.post(2, ANN, { body: "ann's post" });
  line = lineTo(f.ann);
  await setOwner(ANN);
  await tidy(line.ask);
  line.asked.length = 0;
});
const bodies = (where = "id > 2") => f.run(`SELECT body FROM posts WHERE ${where} ORDER BY id`).map(({ body }) => body);
const flush = (options) => sendWaiting(line.ask, options);
const states = async () => (await waiting()).map(({ kind, state, code }) => [kind, state, ...(code ? [code] : [])]);

test("with a signal it just goes out, and a clear no is thrown", async () => {
  const { answer } = await sendOrWait(line.ask, post("hello"));
  assert.deepEqual(bodies(), ["hello"]);
  assert.ok(answer.id > 2);
  f.run("INSERT INTO thread_locks (post_id, locked_by, locked_at) VALUES (1, 1, 1)");
  await assert.rejects(sendOrWait(line.ask, reply(1, "hi")), { code: "thread_locked" });
  assert.deepEqual(await waiting(), [], "it's still in the box they typed it in");
});

test("a whole train ride: a post with a picture and a poll, a reply to it, a like, a save, an edit and a delete", async () => {
  line.isDown = true;
  const picture = new File([png()], "p.png", { type: "image/png" });
  const { key } = await sendOrWait(line.ask, post("from the train", { poll: { question: "tea?", options: ["yes", "no"] } }), [picture]);
  await sendOrWait(line.ask, reply(key, "and one more thing", key));
  await sendOrWait(line.ask, like(1, "dislike"));
  await sendOrWait(line.ask, like(1));
  await sendOrWait(line.ask, save(1));
  await sendOrWait(line.ask, { kind: "edit", target: 2, body: "ann's better post", base: await baseOf("ann's post") });
  assert.deepEqual(line.asked, []);
  assert.equal((await waiting()).length, 5, "the second like took the place of the first");
  line.isDown = false;
  await flush();
  await flush();
  assert.deepEqual(bodies(), ["from the train", "and one more thing"]);
  const [{ id }] = f.run("SELECT id FROM posts WHERE body = 'from the train'");
  assert.equal(f.run("SELECT parent_id FROM posts WHERE body = 'and one more thing'")[0].parent_id, id);
  assert.equal(f.run("SELECT COUNT(*) AS n FROM attachments WHERE post_id = ?", id)[0].n, 1);
  assert.equal(f.run("SELECT COUNT(*) AS n FROM polls WHERE post_id = ?", id)[0].n, 1);
  assert.deepEqual([f.run("SELECT value FROM reactions")[0].value, f.run("SELECT COUNT(*) AS n FROM bookmarks")[0].n, bodies("id = 2")], ["like", 1, ["ann's better post"]]);
  assert.deepEqual(await waiting(), []);
  assert.equal(stores.pictures.kept.size, 0);
  await sendOrWait(line.ask, { kind: "delete", target: 2 });
  assert.deepEqual(bodies("id = 2"), []);
});

test("answers that get lost double nothing", async () => {
  const things = [post("one", { poll: { question: "tea?", options: ["yes", "no"] } }), reply(1, "two"), { kind: "edit", target: 2, body: "three", base: await baseOf("ann's post") }, like(1), { kind: "delete", target: 2 }];
  for (const thing of things) {
    line.next = ["silent"];
    assert.ok((await sendOrWait(line.ask, thing)).isWaiting);
    line.next = thing.poll ? ["", "silent"] : [];
    await flush();
    await flush();
    assert.deepEqual(await waiting(), [], thing.kind);
  }
  assert.deepEqual(bodies("id <> 1"), ["one", "two"]);
  assert.equal(f.run("SELECT COUNT(*) AS n FROM polls")[0].n, 1);
});

test("other words for something that may be out already: the post gets them, once", async () => {
  line.next = ["silent"];
  const { key } = await sendOrWait(line.ask, post("helo"));
  await reword(key, "hello");
  const [{ outcome, answer }] = await flush();
  assert.equal(outcome, "sent");
  assert.deepEqual(bodies(), ["hello"]);
  assert.deepEqual(bodies(`id = ${answer.id}`), ["hello"]);
  await sendOrWait(line.ask, reply(key, "to the same post", key));
  assert.deepEqual(bodies(), ["hello", "to the same post"], "its number is still known");
});

test("one edit after another keeps the last words, also when the first one's answer was lost", async () => {
  const history = () => f.run("SELECT body FROM post_edits WHERE post_id = 2 ORDER BY id").map(({ body }) => body);
  line.next = ["silent"];
  const { key } = await sendOrWait(line.ask, { kind: "edit", target: 2, body: "second", base: await baseOf("ann's post") });
  line.isDown = true;
  await reword(key, "third");
  await sendOrWait(line.ask, { kind: "edit", target: 2, body: "fourth", base: await baseOf("second") });
  assert.deepEqual((await waiting()).map(({ body }) => body), ["second", "fourth"]);
  line.isDown = false;
  await flush();
  await flush();
  assert.deepEqual([bodies("id = 2"), history(), await waiting()], [["fourth"], ["ann's post", "second"], []]);
});

test("a post changed somewhere else is never written over without asking", async () => {
  line.isDown = true;
  const { key } = await sendOrWait(line.ask, { kind: "edit", target: 2, body: "mine", base: await baseOf("ann's post") });
  await f.ann("posts/2", "PATCH", { body: "from my laptop" });
  line.isDown = false;
  await flush();
  assert.deepEqual([bodies("id = 2"), await states()], [["from my laptop"], [["edit", "failed", "edit_conflict"]]]);
  await tryAgain(key, { isOver: true });
  await flush();
  assert.deepEqual([bodies("id = 2"), await states()], [["mine"], []]);
});

test("locked or gone meanwhile: the words stay, with the reason, and what hangs on them waits", async () => {
  line.isDown = true;
  const first = await sendOrWait(line.ask, reply(1, "to bob"));
  await sendOrWait(line.ask, reply(first.key, "and more", 1));
  await sendOrWait(line.ask, save(2));
  f.run("INSERT INTO thread_locks (post_id, locked_by, locked_at) VALUES (1, 1, 1)");
  line.isDown = false;
  await flush();
  assert.deepEqual(await states(), [["reply", "failed", "thread_locked"], ["reply", "waiting"]]);
  assert.equal(f.run("SELECT COUNT(*) AS n FROM bookmarks")[0].n, 1, "the rest isn't held up");
  f.run("DELETE FROM thread_locks");
  await tryAgain(first.key);
  await flush();
  assert.deepEqual(bodies(), ["to bob", "and more"]);
});

test("thrown away: with what hangs on it, and taken back when it had arrived", async () => {
  line.next = ["silent"];
  const { key } = await sendOrWait(line.ask, post("oops"));
  line.isDown = true;
  await sendOrWait(line.ask, reply(key, "a reply", key));
  assert.equal(await throwAway(key), 2);
  line.isDown = false;
  await flush();
  assert.deepEqual([bodies(), await waiting()], [[], []]);
  await sendOrWait(line.ask, reply(1, "still works"));
  assert.deepEqual(bodies(), ["still works"]);
});

test("nobody else can read it or send it; the same member finds it again", async () => {
  line.isDown = true;
  await sendOrWait(line.ask, post("my secret plan"));
  await setOwner(null);
  assert.deepEqual(await waiting(), []);
  line.isDown = false;
  line.asker = f.bob;
  await setOwner(BOB);
  await tidy(line.ask);
  assert.deepEqual([await waiting(), await flush()], [[], []]);
  const [record] = stores.outbox.kept.values();
  assert.doesNotMatch(new TextDecoder().decode(record.box.data) + JSON.stringify(record), /secret/);
  line.asker = f.ann;
  await setOwner(ANN);
  await tidy(line.ask);
  await flush();
  assert.deepEqual(bodies(), ["my secret plan"]);
});

test("a tab whose cookie belongs to somebody else by now gets no key", async () => {
  stores = newDevice();
  await setOwner(ANN);
  line.asker = f.bob;
  await assert.rejects(writeDown(post("x")));
  await tidy(line.ask);
  await assert.rejects(writeDown(post("x")), /nothing can wait/);
});

test("a signed-out session and a busy forum only make it wait", async () => {
  for (const error of [{ status: 401 }, { status: 403, code: "csrf_stale" }, { status: 503 }, { status: 429 }, { status: 409, code: "post_processing" }, { status: 200, isUnreadable: true }]) {
    const refusing = async () => { throw Object.assign(new Error("no"), error); };
    const { isWaiting, key } = await sendOrWait(refusing, reply(1, "hi"));
    assert.ok(isWaiting, JSON.stringify(error));
    await throwAway(key);
  }
});

test("a full device says so and still sends when it can", async () => {
  stores.outbox.swap = async () => { throw new DOMException("full", "QuotaExceededError"); };
  await sendOrWait(line.ask, post("straight out"));
  assert.deepEqual(bodies(), ["straight out"]);
  line.isDown = true;
  await assert.rejects(sendOrWait(line.ask, post("nowhere to go")), TypeError);
});

test("after two weeks it asks first", async () => {
  line.isDown = true;
  const { key } = await sendOrWait(line.ask, post("old news"));
  line.isDown = false;
  const now = Date.now() + ASK_AGAIN_MS + 1000;
  await flush({ now });
  assert.deepEqual([bodies(), await states()], [[], [["post", "failed", "too_old"]]]);
  await tryAgain(key, { now });
  await flush({ now });
  assert.deepEqual(bodies(), ["old news"]);
});

test("replies kept by the version before this one still go out", async () => {
  const owner = stores.threads.kept.get("meta:owner");
  await stores.before.set("old-key-1234567890", { key: "old-key-1234567890", owner, threadId: 1, targetId: 1, body: "from before", createdAt: Date.now(), state: "waiting" });
  await tidy(line.ask);
  await flush();
  assert.deepEqual([bodies(), stores.before.kept.size], [["from before"], 0]);
});
