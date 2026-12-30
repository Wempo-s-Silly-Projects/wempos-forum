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

// The optional ways to find posts: the filter page, the most liked, search in
// every word, posts to read next, the leaderboard's periods and old addresses.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { closeBrowser, Person } from "./browser.js";
import { DAY, asks, idsOf, newMember, now, putPosts, saysNo, textOf } from "./deep-read-kit.js";
import { eventually, postAs, replyAs, unique } from "./kit.js";
import { changeRows } from "./rows.js";

after(closeBrowser);

const dayOf = (age) => new Date((now() - age) * 1000).toISOString().slice(0, 10);

test("the filter: before, after, with and without replies, solved, the order, 30 a page, and words it doesn't know", async () => {
  const { person: me, username, id: myId } = await newMember("drfil");
  await me.run("deep-read-filter", async () => {
    await me.goto("/about");
    const tag = unique("filter");
    const [old, middle, fresh] = await putPosts([
      { by: myId, body: `${tag} from long ago`, board: "help", age: 20 * DAY },
      { by: myId, body: `${tag} from a while ago`, board: "help", age: 10 * DAY },
      { by: myId, body: `${tag} from just now`, board: "help" },
    ]);
    const [answer] = await putPosts([{ by: myId, body: `${tag} an answer`, under: old, board: "help" }]);
    await changeRows(["UPDATE posts SET last_activity_at = ? WHERE id = ?", now() + 5, old]);
    await asks(me, "PUT", `/api/solved?post=${old}`, { replyId: answer });
    const found = async (words) => asks(me, "GET", `/api/list-filter?q=${encodeURIComponent(`by:${username} ${words}`)}`);
    for (const [words, wanted] of [
      ["", [fresh, middle, old]],
      [`before:${dayOf(15 * DAY)}`, [old]],
      [`after:${dayOf(15 * DAY)}`, [fresh, middle]],
      [`after:${dayOf(15 * DAY)} before:${dayOf(5 * DAY)}`, [middle]],
      ["replies:none", [fresh, middle]],
      ["replies:some", [old]],
      ["solved:yes", [old]],
      ["solved:no", [fresh, middle]],
      ["order:active", [old, fresh, middle]],
      ["board:general", []],
    ]) assert.deepEqual(idsOf((await found(words)).rows), wanted, `the filter "${words}"`);
    assert.equal((await found("")).rows[2].replies, 1, "the reply is counted");
    assert.deepEqual((await found("before:2026-02-31 solved:maybe hello")).ignored, ["before:2026-02-31", "solved:maybe", "hello"], "words it doesn't know");

    await me.goto(`/filter?q=${encodeURIComponent(`by:${username} solved:maybe`)}`);
    await me.page.locator("p.muted", { hasText: "solved:maybe" }).waitFor();
    await me.expectClean("the filter page with a word it doesn't know");

    await putPosts(Array.from({ length: 28 }, (_, index) => ({ by: myId, body: `${tag} number ${index}`, board: "help" })));
    const first = await found("");
    const next = await asks(me, "GET", `/api/list-filter?page=1&q=by:${username}`);
    assert.deepEqual([first.rows.length, first.hasMore, idsOf(next.rows), next.hasMore], [30, true, [old], false], "30 a page, then the last one");
  });
});

test("the most liked of a day goes by likes and leaves older posts out; what to read next is never this post", async () => {
  const { person: me, id: myId } = await newMember("drtop");
  await me.run("deep-read-top", async () => {
    await me.goto("/about");
    const tag = unique("liked");
    const [ancient, most, some, none] = await putPosts([
      { by: myId, body: `${tag} last week`, age: 5 * DAY },
      { by: myId, body: `${tag} the favourite` },
      { by: myId, body: `${tag} liked a bit` },
      { by: myId, body: `${tag} nobody saw it` },
    ]);
    const like = (id, count) => ["INSERT INTO reactions (post_id, user_id, value, created_at) " +
      "SELECT ?, id, 'like', ? FROM users WHERE id <> ? AND id NOT IN (SELECT user_id FROM bans) ORDER BY id LIMIT ?", id, now(), myId, count];
    await changeRows(like(ancient, 4), like(most, 4), like(some, 2));
    const mine = async (period) => (await asks(me, "GET", `/api/top-lists?period=${period}`)).rows
      .filter(({ id }) => [ancient, most, some, none].includes(id)).map(({ id, likes }) => [id, likes]);
    assert.deepEqual(await mine("day"), [[most, 4], [some, 2]], "today's, the most liked first");
    assert.deepEqual(await mine("month"), [[most, 4], [ancient, 4], [some, 2]], "this month's, the newest first in a tie");
    await saysNo(me, "GET", "/api/top-lists?period=week", undefined, 400, /that period doesn't exist/);

    const { posts } = await asks(me, "GET", `/api/posts/${none}/suggested`);
    assert.ok(posts.length > 0, "there is something to read next");
    assert.ok(!idsOf(posts).includes(none), "not the post you're reading");
    const isHere = posts.map(({ board }) => board === "general");
    assert.deepEqual(isHere, [...isHere].sort((one, other) => other - one), "the same board first");
  });
});

test("search in every word: newest first, and nothing hidden, unlisted or from inside a spoiler", async () => {
  const { person: me } = await newMember("drful");
  const reader = await Person.open("member_b", "member_b");
  try {
    await me.run("deep-read-full-search", async () => {
      await me.goto("/about");
      await reader.goto("/about");
      const word = unique("quokka").replace(/[^a-z0-9]/gi, "").toLowerCase();
      const first = await postAs(me, `${word} the first one ||${word}secret||`);
      const second = await postAs(me, `${word} the second one`);
      const hidden = await postAs(me, `${word} soon hidden`);
      const unlisted = await postAs(me, `${word} soon off the lists`);
      const reply = await replyAs(me, unlisted, `${word} under the unlisted one`);
      const full = async (query) => idsOf((await asks(reader, "GET", `/api/search/full?sort=new&q=${query}`)).posts);
      await eventually("all five are in the index", async () => (await full(word)).length === 5);
      const quick = async () => {
        const { posts, replies } = await asks(reader, "GET", `/api/search?q=${word}&in=replies`);
        return [idsOf(posts), idsOf(replies ?? [])];
      };
      assert.deepEqual(await quick(), [[unlisted, hidden, second, first], [reply]], "the quick search has them too");
      assert.deepEqual(await full(word), [reply, unlisted, hidden, second, first], "newest first");
      assert.deepEqual(await full(`${word}secret`), [], "words in a spoiler aren't found");
      await changeRows(
        ["UPDATE posts SET visibility = 'hidden' WHERE id = ?", hidden],
        ["INSERT INTO site_settings (key, value, updated_at) VALUES (?, '1', ?)", `unlisted.${unlisted}`, now()],
      );
      assert.deepEqual(await full(word), [second, first], "without the hidden one, the unlisted one and its reply");
      assert.deepEqual(await quick(), [[second, first], []], "the same in the quick search");
    });
  } finally {
    await reader.close();
  }
});

test("the leaderboard of a month leaves out older points", async () => {
  const { person: me, username, id: myId } = await newMember("drboa");
  const { person: other, id: otherId } = await newMember("drbob");
  await other.close();
  await me.run("deep-read-points", async () => {
    await me.goto("/about");
    // Somebody with a block gets a board of their own, never the shared copy.
    await changeRows(["INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?)", myId, otherId, now()]);
    const [root] = await putPosts([{ by: myId, body: `${unique("points")} a busy post`, age: 41 * DAY }]);
    try {
      await putPosts(Array.from({ length: 300 }, (_, index) => ({ by: myId, body: `point ${index}`, under: root, age: 40 * DAY })));
      const mine = async (period) => (await asks(me, "GET", `/api/leaderboard?period=${period}`)).board.leaderboard.find((row) => row.username === username);
      const all = await mine("all");
      assert.deepEqual([all?.threads, all?.replies, all?.score], [1, 300, 302], "all the points");
      assert.equal(await mine("month"), undefined, "nothing this month");
    } finally {
      await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE author_id = ?", myId]);
    }
  });
});

test("an old address leads on with its query, never in a chain, and never to a hidden post", async () => {
  const { person: me, id: myId } = await newMember("drper");
  const admin = await Person.open("admin_c", "admin_c");
  const slug = unique("old").toLowerCase().replace(/[^a-z0-9]/g, "");
  const [from, chained, toPath] = [`/t/${slug}/1`, `/t/${slug}/2`, `/t/${slug}/3`];
  const route = "/api/admin/permalinks";
  try {
    await me.run("deep-read-permalinks", async () => {
      await me.goto("/about");
      await admin.goto("/about");
      const [post] = await putPosts([{ by: myId, body: `${unique("moved")} this moved here` }]);
      await asks(me, "POST", route, { from, postId: post }, 403);
      await asks(admin, "POST", route, { from, postId: post }, 201);
      await asks(admin, "POST", route, { from: toPath, path: "/c/help" }, 201);
      await saysNo(admin, "POST", route, { from, postId: post }, 409, /already has a permalink/);
      await saysNo(admin, "POST", route, { from: chained, path: from }, 400, /another permalink's old path/);
      await saysNo(admin, "POST", route, { from: "/c/help", path: "/tags" }, 400, /already a page here/);
      assert.equal((await textOf(me, `${from}?ref=mail`)).at, `/posts/${post}?ref=mail`, "to the post, with the query");
      assert.equal((await textOf(me, `${toPath}?ref=mail`)).at, "/c/help?ref=mail", "to a page here, with the query");
      await changeRows(["UPDATE posts SET visibility = 'hidden' WHERE id = ?", post]);
      const visitor = await Person.open("drper-visitor");
      try {
        await visitor.goto("/about");
        assert.equal((await textOf(visitor, from)).at, from, "a hidden post's number isn't given away");
      } finally {
        await visitor.close();
      }
    });
  } finally {
    for (const path of [from, toPath]) await asks(admin, "DELETE", `${route}?from=${encodeURIComponent(path)}`);
    await admin.close();
  }
});
