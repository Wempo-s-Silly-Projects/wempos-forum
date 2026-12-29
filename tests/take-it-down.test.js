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

// Take-it-down requests and legal holds, over HTTP.
import { test } from "node:test";
import assert from "node:assert/strict";
import { ANN, BOB, NOW, OWNER, forum, justBefore } from "./helpers/forum.js";
import { clearOldTakeItDownContacts } from "../api/take-it-down.js";

const DAY = 24 * 60 * 60;
const asking = (more = {}) => ({ locations: "https://forum.test/post/10\r\nand the reply", actingFor: "self", goodFaith: true, signature: " Jo  Doe ", contact: "jo@example.test", ...more });

async function setup() {
  const f = await forum();
  const one = (sql, ...binds) => f.run(sql, ...binds)[0];
  const upload = (id, by, postId, hash) => f.run(
    "INSERT INTO attachments (id, post_id, created_by, created_at, mime, version, status, hash) VALUES (?, ?, ?, ?, 'image/png', 'v1', 'approved', ?)", id, postId, by, NOW, hash);
  const ask = async () => (await f.guest("take-it-down", "POST", asking())).body.id;
  return { ...f, one, upload, ask };
}

test("anyone can ask, the owner hears about it and has 48 hours", async () => {
  const f = await setup();
  const { status, body } = await f.guest("take-it-down", "POST", asking({ details: "tab\there" }));
  assert.equal(status, 201);
  const row = f.one("SELECT * FROM ncii_requests WHERE id = ?", body.id);
  assert.equal(row.due_at - row.created_at, 2 * DAY);
  assert.equal(body.dueAt, new Date(row.due_at * 1000).toISOString());
  assert.deepEqual([row.locations, row.details, row.signature], ["https://forum.test/post/10\nand the reply", "tab here", "Jo Doe"]);
  assert.deepEqual(f.run("SELECT user_id, label FROM notifications").map((n) => [n.user_id, n.label]), [[OWNER, "takeitdown:new"]]);
});

test("a request needs all five things, and none too long", async () => {
  const { guest } = await setup();
  const cases = [
    [{ locations: " \n " }, "tid_locations"], [{ actingFor: "friend" }, "tid_acting_for"], [{ goodFaith: "yes" }, "tid_good_faith"],
    [{ signature: "" }, "tid_signature"], [{ contact: 5 }, "tid_contact"],
    [{ locations: "x".repeat(2001) }, "tid_too_long"], [{ details: "x".repeat(2001) }, "tid_too_long"],
    [{ signature: "x".repeat(201) }, "tid_too_long"], [{ contact: "x".repeat(321) }, "tid_too_long"],
  ];
  for (const [more, code] of cases) {
    const { status, body } = await guest("take-it-down", "POST", asking(more));
    assert.deepEqual([status, body.code], [400, code]);
  }
});

test("only the owner gets to the lists and buttons, and wrong methods are 405", async () => {
  const f = await setup();
  const id = await f.ask();
  for (const [path, method] of [["take-it-down", "GET"], [`take-it-down/${id}/remove`, "POST"], [`take-it-down/${id}/decline`, "POST"], ["legal-holds", "GET"], ["legal-holds", "POST"], ["legal-holds/1", "DELETE"]]) {
    const body = method === "POST" ? {} : undefined;
    assert.equal((await f.admin("admin/" + path, method, body)).status, 403, path);
    assert.equal((await f.guest("admin/" + path, method, body)).status, 401, path);
  }
  for (const [path, method] of [["take-it-down", "GET"], ["admin/take-it-down", "POST"], [`admin/take-it-down/${id}/remove`, "GET"], ["admin/legal-holds", "PUT"], ["admin/legal-holds/1", "GET"]]) {
    assert.equal((await f.owner(path, method, method === "GET" ? undefined : {})).status, 405, path);
  }
});

test("removing hides the posts, deletes every copy of their files and blocks them", async () => {
  const f = await setup();
  for (const [id, author, parent] of [[10, ANN, null], [11, BOB, 10], [12, BOB, null], [13, BOB, null]]) f.post(id, author, { parent });
  for (const [id, by, post, hash] of [["a", ANN, 10, "same"], ["b", BOB, 12, "same"], ["c", BOB, 13, "other"], ["d", BOB, 11, "reply"]]) f.upload(id, by, post, hash);
  const id = await f.ask();
  const { body } = await f.owner(`admin/take-it-down/${id}/remove`, "POST", { postIds: [10, "11", 10] });
  assert.deepEqual(body, { removed: true, posts: 2, images: 2, copies: 1 });
  assert.deepEqual(f.run("SELECT id FROM posts WHERE visibility = 'hidden' ORDER BY id").map((row) => row.id), [10, 11]);
  assert.deepEqual(f.run("SELECT target_kind, target_id, holder_id FROM mod_holds ORDER BY target_id").map(Object.values), [["post", 10, -id], ["reply", 11, -id]], "held by the request, not by a person");
  assert.deepEqual(f.run("SELECT hash FROM attachments").map((row) => row.hash), ["other"]);
  for (const table of ["revoked_attachment_hashes", "ncii_hashes"]) assert.deepEqual(f.run(`SELECT hash FROM ${table} ORDER BY hash`).map((row) => row.hash), ["reply", "same"]);
  const [listed] = (await f.owner("admin/take-it-down")).body.requests;
  assert.deepEqual([listed.status, listed.decidedBy, listed.removedPosts, listed.removedCopies, listed.overdue], ["removed", "Olu", 2, 1, false]);
  assert.equal((await f.owner(`admin/take-it-down/${id}/remove`, "POST", {})).status, 404, "decided already");
});

test("removing checks the post numbers before it touches anything", async () => {
  const f = await setup();
  f.post(10, ANN);
  const id = await f.ask();
  const remove = async (postIds) => {
    const { status, body } = await f.owner(`admin/take-it-down/${id}/remove`, "POST", { postIds });
    return [status, body.error];
  };
  assert.deepEqual(await remove("10"), [400, "give the post numbers as a list."]);
  assert.deepEqual(await remove([1.5]), [400, "post numbers have to be whole numbers."]);
  assert.deepEqual(await remove(Array.from({ length: 21 }, (_, i) => i + 1)), [400, "remove up to 20 posts at a time."]);
  assert.deepEqual(await remove([10, 98, 99]), [404, "couldn't find post 98, 99."]);
  assert.equal(f.one("SELECT visibility FROM posts WHERE id = 10").visibility, "public");
});

test("two decisions at once: only the first one counts, the other hears that", async () => {
  const f = await setup();
  const id = await f.ask();
  const late = [];
  justBefore(f.env, "UPDATE ncii_requests", async () => { late.push((await f.owner(`admin/take-it-down/${id}/decline`, "POST", {})).status); });
  assert.equal((await f.owner(`admin/take-it-down/${id}/remove`, "POST", {})).status, 200);
  assert.deepEqual(late, [409]);
  assert.equal(f.one("SELECT status FROM ncii_requests").status, "removed");
  assert.equal((await f.owner(`admin/take-it-down/${id}/decline`, "POST", {})).status, 404);
});

test("the list has open requests first, soonest deadline on top, then the latest decided", async () => {
  const f = await setup();
  const add = (id, status, due, decided = null) => f.run(
    "INSERT INTO ncii_requests (id, status, locations, acting_for, good_faith, signature, contact, created_at, due_at, decided_at) VALUES (?, ?, 'x', 'behalf', 1, 's', 'c', 1, ?, ?)", id, status, due, decided);
  add(1, "removed", 5, NOW - 50);
  add(2, "open", NOW + 500);
  add(3, "declined", 5, NOW - 10);
  add(4, "open", NOW - 5);
  const { requests } = (await f.owner("admin/take-it-down")).body;
  assert.deepEqual(requests.map(({ id, overdue }) => [id, overdue]), [[4, true], [2, false], [3, false], [1, false]]);
});

test("who asked is cleared a year after the decision, never while it's open", async () => {
  const f = await setup();
  const add = (id, decided) => f.run(
    "INSERT INTO ncii_requests (id, status, locations, details, acting_for, good_faith, signature, contact, created_at, due_at, decided_at) VALUES (?, ?, 'x', 'd', 'self', 1, 's', 'c', 1, 1, ?)",
    id, decided ? "declined" : "open", decided);
  add(1, NOW - 366 * DAY);
  add(2, NOW - 364 * DAY);
  add(3, null);
  await clearOldTakeItDownContacts(f.env);
  assert.deepEqual(f.run("SELECT signature, contact, details, locations FROM ncii_requests ORDER BY id").map(Object.values),
    [[null, null, "", "x"], ["s", "c", "d", "x"], ["s", "c", "d", "x"]]);
});

test("a held post or account can't be deleted until the hold is gone", async () => {
  const f = await setup();
  f.post(10, ANN);
  f.post(11, BOB, { parent: 10 });
  const held = await f.owner("admin/legal-holds", "POST", { kind: "post", target: 11 });
  assert.deepEqual([held.status, held.body], [201, { held: true, kind: "post", targetId: 11 }]);
  await f.owner("admin/legal-holds", "POST", { kind: "post", target: 11 });
  const { holds } = (await f.owner("admin/legal-holds")).body;
  assert.deepEqual(holds.map(({ kind, targetId, username, madeBy }) => [kind, targetId, username, madeBy]), [["post", 11, "Bob", "Olu"]]);
  const refused = await f.ann("posts/10", "DELETE");
  assert.deepEqual([refused.status, refused.body.code], [409, "legal_hold"]);
  assert.equal((await f.owner(`admin/legal-holds/${holds[0].id}`, "DELETE")).status, 200);
  assert.equal((await f.owner(`admin/legal-holds/${holds[0].id}`, "DELETE")).status, 404);
  assert.equal((await f.ann("posts/10", "DELETE")).status, 200);
});

test("a held member's upload stays through a removal, but its file is shut out", async () => {
  const f = await setup();
  f.post(10, ANN);
  f.post(12, BOB);
  f.upload("a", ANN, 10, "same");
  f.upload("b", BOB, 12, "same");
  assert.equal((await f.owner("admin/legal-holds", "POST", { kind: "user", target: "@ANN" })).body.targetId, ANN);
  const id = await f.ask();
  assert.equal((await f.owner(`admin/take-it-down/${id}/remove`, "POST", { postIds: [10] })).status, 200);
  assert.deepEqual(f.run("SELECT id FROM attachments").map((row) => row.id), ["a"]);
  assert.equal(f.one("SELECT COUNT(*) AS n FROM revoked_attachment_hashes").n, 1);
});

test("a hold needs something that exists", async () => {
  const { owner } = await setup();
  const answer = async (body) => {
    const reply = await owner("admin/legal-holds", "POST", body);
    return [reply.status, reply.body.code ?? reply.body.error];
  };
  assert.deepEqual(await answer({ kind: "post", target: 99 }), [404, "post_not_found"]);
  assert.deepEqual(await answer({ kind: "user", target: "nobody" }), [404, "member_not_found"]);
  assert.deepEqual(await answer({ kind: "board", target: 1 }), [400, "pick a post or an account to hold."]);
});
