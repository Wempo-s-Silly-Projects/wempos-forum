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

/* global Request */
import assert from "node:assert/strict";
import { test } from "node:test";
import { pretendAi } from "../lib/pretend-ai.js";
import { pretendAnubis } from "../lib/pretend-anubis.js";
import { uuid } from "../lib/outcasts.js";
import { sweepBody, sweepPath } from "../lib/sweeps.js";
import { fieldPlaces, withValueAt } from "../lib/cases.js";
import { LADEN_POSTS } from "../lib/laden.js";
import { NOW } from "../lib/world.js";
import { ladenReads, limitValues, pageRequests, workingRequests, workingShapes } from "../lib/working.js";

test("a path is swept over every id and name in it, the query too", () => {
  const posts = sweepPath("/api/posts/7/replies?limit=5");
  assert.ok(posts.includes("/api/posts/101/replies?limit=5"));
  assert.ok(posts.every((path) => path.endsWith("limit=5")));
  assert.ok(sweepPath("/api/users/alice").includes("/api/users/banned"));
  assert.ok(sweepPath("/api/search?user=alice&q=x").includes("/api/search?user=outlaw&q=x"));
  assert.ok(sweepPath(`/api/gifs/${uuid(1)}`).includes(`/api/gifs/${uuid(5)}`));
  assert.deepEqual(sweepPath("/api/boards"), []);
});

test("a body is swept over its ids and names, and nothing else in it", () => {
  const bodies = sweepBody('{"postId":1,"limit":3,"username":"bob","body":"hi"}').map(JSON.parse);
  assert.ok(bodies.some((body) => body.postId === 104 && body.username === "bob"));
  assert.ok(bodies.some((body) => body.postId === 1 && body.username === "kiddo"));
  assert.ok(bodies.every((body) => body.limit === 3 && body.body === "hi"));
  assert.deepEqual(sweepBody("not json"), []);
});

test("the pretend AI judges by what it is asked", () => {
  const review = (text) => JSON.parse(pretendAi({ messages: [{ role: "system", content: 'answer {"decision":"allow"}' }, { role: "user", content: text }] }).response);
  assert.equal(review("a suspicious offer").decision, "review");
  assert.equal(review("hello").decision, "allow");
  assert.equal(typeof pretendAi({ messages: [{ role: "user", content: "hi" }] }).response, "string");
  assert.throws(() => review("all used up"), { code: 4006 });
  assert.throws(() => review("too busy"), { code: 3040 });
});

test("the pretend robot check gives the verdict it was asked for", async () => {
  const outbound = [];
  const runtime = pretendAnubis(outbound).getByName("any");
  const ask = async (visitor) => (await runtime.fetch(new Request("http://x.test/a/api/check", { headers: visitor ? { "X-Referee-Visitor": visitor } : {} }))).status;
  assert.deepEqual([await ask("passed"), await ask("denied"), await ask()], [200, 403, 401]);
  assert.equal(outbound.length, 3);
});

test("a text field is tried at each limit and one past it, in letters and in emoji", () => {
  const values = limitValues("title", "hi", [40]);
  assert.deepEqual(values.map((text) => [...text].length), [40, 40, 41, 41]);
  assert.equal(new Set(values).size, 4);
  assert.deepEqual(limitValues("title", "hi", [9000]), []);
});

test("numbers are tried around each limit, times counted from now, ids left alone", () => {
  assert.deepEqual(limitValues("hours", 3, [24]), [23, 24, 25]);
  assert.deepEqual(limitValues("closesAt", NOW + 5, [60]), [NOW + 59, NOW + 60, NOW + 61]);
  assert.deepEqual(limitValues("postId", 3, [24]), []);
});

test("passwords are tried with every number of different characters", () => {
  const passwords = limitValues("password", "x", []);
  assert.deepEqual(passwords.map((text) => new Set(text).size), Array.from({ length: 12 }, (_, i) => i + 1));
  assert.ok(passwords.every((text) => text.length === 16));
});

test("a write that works is asked by everyone and about every laden post", () => {
  const shapes = workingShapes([{ world: "modules-on", viewer: "member", method: "POST", path: "/api/posts/1/replies", body: '{"body":"hi"}' }]);
  const asked = workingRequests(shapes, [40], { fieldPlaces, withValueAt });
  for (const id of LADEN_POSTS) assert.ok(asked.some((one) => one.world === "laden" && one.viewer === "kid" && one.path === `/api/posts/${id}/replies`));
  assert.ok(asked.some((one) => one.viewer === "banned" && one.body === '{"body":"hi"}'));
  assert.ok(asked.some((one) => one.viewer === "kid" && /5551234/.test(one.body)));
});

test("a request that needs its own world stays in it", () => {
  const shapes = workingShapes([{ world: "connected", viewer: "relay", method: "POST", path: "/api/relay/x/1", body: '{"n":1}' }]);
  assert.ok(workingRequests(shapes, [5], { fieldPlaces, withValueAt }).every((one) => one.world === "connected"));
});

test("pages are begun in the middle of a tie", () => {
  const asked = pageRequests([{ method: "GET", path: "/api/me/bookmarks?before=1_1" }, { method: "GET", path: "/api/boards" }], [50]);
  assert.ok(asked.some((one) => one.path.endsWith(`before=${NOW - 86400 - 600}_2011`)));
  assert.ok(asked.every((one) => one.world === "busy-modules" && one.path.startsWith("/api/me/bookmarks")));
});

test("the laden world is read about each of its posts", () => {
  const paths = new Set(ladenReads(["/api/posts/1"]).map((one) => one.path));
  assert.ok(LADEN_POSTS.every((id) => paths.has(`/api/posts/${id}`)));
});
