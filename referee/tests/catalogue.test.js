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
