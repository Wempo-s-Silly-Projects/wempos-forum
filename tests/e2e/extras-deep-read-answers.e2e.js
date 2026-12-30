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

// The finer rules of the optional post features: which reply can be the
// answer, when a vote is final, who makes a wiki, how long a whisper is, which
// emoji count and how far ahead a post timer goes.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.js";
import { DAY, asks, newMember, now, putPosts, saysNo } from "./deep-read-kit.js";
import { unique } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

test("only a direct, visible reply can be the answer, and a hidden one stops counting; votes: not your own, not elsewhere, not too late", async () => {
  const { person: me, id: myId } = await newMember("drans");
  const { person: other, id: otherId } = await newMember("drano");
  try {
    await me.run("deep-read-answers", async () => {
      await me.goto("/about");
      const tag = unique("answers");
      const [question, elsewhere, plain] = await putPosts([
        { by: myId, body: `${tag} how does this work?`, board: "help" },
        { by: myId, body: `${tag} another question`, board: "help" },
        { by: otherId, body: `${tag} just talking`, board: "general" },
      ]);
      const [reply, stray, hidden] = await putPosts([
        { by: otherId, body: `${tag} like this`, under: question, board: "help" },
        { by: otherId, body: `${tag} under the other one`, under: elsewhere, board: "help" },
        { by: otherId, body: `${tag} a hidden one`, under: question, board: "help", hidden: true },
      ]);
      const [deeper] = await putPosts([{ by: otherId, body: `${tag} and a bit more`, under: reply, board: "help" }]);
      const pick = `/api/solved?post=${question}`;
      for (const [what, id] of [["a reply under a reply", deeper], ["a reply to another post", stray], ["a hidden reply", hidden], ["the post itself", question]]) {
        const { error } = await asks(me, "PUT", pick, { replyId: id }, 400);
        assert.match(error, /only a visible reply to this post can be the answer/, what);
      }
      await saysNo(other, "PUT", pick, { replyId: reply }, 403, /only the post's author or an admin can pick the answer/);
      await asks(me, "PUT", pick, { replyId: reply });
      assert.deepEqual(await asks(other, "GET", pick), { eligible: true, canMark: false, solved: true, answerId: reply }, "somebody else sees the answer, but can't change it");
      const badges = `/api/solved?posts=${question},${elsewhere}`;
      assert.deepEqual((await asks(other, "GET", badges)).solved, [question], "the badge in lists");
      await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id = ?", reply]);
      assert.deepEqual((await asks(other, "GET", badges)).solved, [], "no badge once the answer is hidden");
      const after = await asks(me, "GET", pick);
      assert.deepEqual([after.solved, after.answerId], [false, null], "and the post isn't solved anymore");
      await changeRows(["UPDATE posts SET visibility = 'public' WHERE id = ?", reply]);
      assert.deepEqual((await asks(other, "GET", badges)).solved, [], "an answer that comes back is picked again by hand");

      // Votes.
      const vote = (id) => `/api/post-votes?post=${id}`;
      await saysNo(me, "PUT", vote(question), { direction: "up" }, 403, /can't vote on your own post/);
      await saysNo(me, "PUT", vote(plain), { direction: "up" }, 404, /voting isn't on for that post/);
      await saysNo(me, "PUT", vote(deeper), { direction: "up" }, 404, /voting isn't on for that post/);
      await saysNo(me, "PUT", vote(reply), { direction: "sideways" }, 400, /vote up or down/);
      assert.equal((await asks(me, "PUT", vote(reply), { direction: "up" })).score, 1, "voting up");
      assert.equal((await asks(me, "PUT", vote(reply), { direction: "up" })).score, 1, "twice is still once");
      assert.equal((await asks(me, "PUT", vote(reply), { direction: "down" })).score, -1, "changed in time");
      const seen = await asks(other, "GET", `/api/post-votes?posts=${reply},${plain}`);
      assert.deepEqual([seen.scores, seen.mine, seen.votable, seen.own], [{ [reply]: -1 }, {}, [reply], [reply]], "what the writer of the reply sees");
      await changeRows(["UPDATE post_votes SET created_at = created_at - 660 WHERE post_id = ? AND user_id = ?", reply, myId]);
      await saysNo(me, "PUT", vote(reply), { direction: "up" }, 409, /too late to change that vote/);
      await saysNo(me, "DELETE", vote(reply), {}, 409, /too late to change that vote/);
      assert.deepEqual((await asks(me, "GET", `/api/post-votes?posts=${reply}`)).mine, { [reply]: -1 }, "the old vote stands");
    });
  } finally {
    await other.close();
  }
});

test("staff extras on a post: wikis, whispers up to 2000 characters in order, timers up to a year; members get a no", async () => {
  const { person: me, id: myId } = await newMember("drsta");
  const admin = await Person.open("admin_c", "admin_c");
  try {
    await me.run("deep-read-staff-extras", async () => {
      await me.goto("/about");
      await admin.goto("/about");
      const [post] = await putPosts([{ by: myId, body: `${unique("staffed")} a post` }]);
      const [reply] = await putPosts([{ by: myId, body: `${unique("staffed")} a reply`, under: post }]);

      await saysNo(me, "PUT", `/api/wiki-posts?post=${post}`, {}, 403, /can't change whether this post is a wiki/);
      assert.deepEqual((await asks(me, "GET", `/api/wiki-posts?posts=${post}`)).wiki, [], "no wiki after a no");

      const write = (body, status = 201) => asks(admin, "POST", "/api/whispers", { rootId: post, body }, status);
      await write("the first note");
      await write("w".repeat(2000));
      assert.match((await write("w".repeat(2001), 400)).error, /up to 2000 characters/, "one letter too many");
      assert.match((await write("   ", 400)).error, /needs some text/, "an empty one");
      const { whispers } = await asks(admin, "GET", `/api/whispers?root=${post}`);
      assert.deepEqual(whispers.map(({ body }) => body), ["the first note", "w".repeat(2000)], "oldest first");
      await asks(me, "GET", `/api/whispers?root=${post}`, {}, 403);
      await asks(me, "POST", "/api/whispers", { rootId: post, body: "me too" }, 403);
      await asks(me, "DELETE", `/api/whispers/${whispers[0].id}`, {}, 403);

      const timer = (id, at, status = 200) => asks(admin, "PUT", `/api/admin/post-timers?post=${id}&kind=close`, { at }, status);
      assert.match((await timer(post, now() + 367 * DAY, 400)).error, /within a year/, "too far");
      assert.match((await timer(post, now() + 20, 400)).error, /at least a minute from now/, "too soon");
      assert.match((await timer(reply, now() + DAY, 400)).error, /only a post can have a timer, not a reply/, "on a reply");
      await timer(post, now() + 365 * DAY);
      await asks(me, "PUT", `/api/admin/post-timers?post=${post}&kind=open`, { at: now() + DAY }, 403);
      const { timers } = await asks(me, "GET", `/api/post-timers?post=${post}`);
      assert.deepEqual([timers.length, Object.keys(timers[0]).sort()], [1, ["at", "kind"]], "a reader sees when, not who set it");

      await saysNo(me, "PUT", `/api/post-reactions?post=${post}`, { emoji: "🦷" }, 400, /that reaction isn't available right now/);
      assert.deepEqual((await asks(me, "GET", `/api/post-reactions?posts=${post}`)).reactions, {}, "and nothing was added");
    });
  } finally {
    await admin.close();
  }
});
