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

// The lists of posts: the end of a page inside one second, your own posts,
// posts nobody answered, one board, ideas by likes, and the first and second
// page of "newest". Everything put in here is old, so nobody else's page moves.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { say } from "./account-kit.js";
import { closeBrowser } from "./browser.js";
import { DAY, asks, cardIds, idsOf, newMember, now, putPosts } from "./deep-read-kit.js";
import { eventually, unique } from "./kit.js";
import { changeRows } from "./rows.js";
import { visiting } from "./visitor-kit.js";

after(closeBrowser);

const OLD = 300 * DAY;
const older = '[data-action="load-more"]';
const falling = (ids) => ids.every((id, index) => index === 0 || id < ids[index - 1]);

test("pages of a feed: many posts of one second each show once, yours are only yours, unanswered means unanswered", async () => {
  const { person: me, id: mine } = await newMember("feeder");
  const { person: other, id: theirs } = await newMember("neighbour");
  await other.close();
  const put = [];
  await me.run("deep-read-feed", async () => {
    const page = me.page;
    try {
      // In one go: a second call can land a second later, and then they aren't all of one second.
      const ids = await putPosts([
        ...Array.from({ length: 45 }, (_, index) => ({ by: mine, body: `${unique("same")} ${index}`, age: OLD, board: "showcase" })),
        { by: theirs, body: `${unique("theirs")}`, age: OLD, board: "showcase" },
        { by: mine, body: "answered", age: OLD + 5, board: "showcase" }, { by: mine, body: "a hidden answer", age: OLD + 6, board: "showcase" },
      ]);
      const posts = ids.slice(0, 45);
      const [foreign, answered, onlyHidden] = ids.slice(45);
      put.push(...posts, foreign, answered, onlyHidden);
      await putPosts([{ by: theirs, under: answered, body: "yes" }, { by: theirs, under: onlyHidden, body: "no", hidden: true }]);
      const [{ rows: [{ at }] }] = await changeRows(["SELECT created_at AS at FROM posts WHERE id = ?", posts[0]]);

      // Every page from just above them on: nothing twice, nothing missing.
      const walk = async (more) => {
        const seen = [];
        let before = `1_${at + 1}_1`;
        while (before && seen.length < 200 && !seen.includes(onlyHidden)) {
          const { posts: found, nextBefore } = await asks(me, "GET", `/api/posts?board=showcase&before=${before}${more}`);
          seen.push(...idsOf(found));
          assert.ok(found.every(({ board }) => board === "showcase"), "one board");
          before = nextBefore;
        }
        return seen.filter((id) => put.includes(id));
      };
      const all = [foreign, ...posts.toReversed()];
      assert.deepEqual(await walk(""), [...all, answered, onlyHidden], "each once, the newest first");
      assert.deepEqual(await walk("&unanswered=1"), [...all, onlyHidden], "a hidden reply is no answer");

      // Newest first by the order they were written, on one board only.
      put.push(...await putPosts([{ by: theirs, body: `${unique("theirs")} on another board`, board: "help" }]));
      const newest = await asks(me, "GET", "/api/posts?board=showcase&sort=new");
      assert.ok(newest.posts.every(({ board }) => board === "showcase"), "newest on one board");
      assert.ok(falling(idsOf(newest.posts)));

      // /mine has my own only, to the end.
      const own = [onlyHidden, answered, ...posts.toReversed()];
      await me.goto("/mine");
      await page.locator("article.post-card").first().waitFor();
      assert.deepEqual(await cardIds(me), own.slice(0, 20));
      for (const count of [40, 47]) {
        await page.locator(older).click();
        await eventually(`${count} of mine`, async () => (await cardIds(me)).length === count);
      }
      assert.deepEqual(await cardIds(me), own, "all of mine, nobody else's");
      await page.locator(".feed-end-text", { hasText: say("feed.endOfFeed") }).waitFor();
      assert.equal(await page.locator(older).count(), 0);

      // "newest" stays newest on the next page.
      await me.goto("/?view=new");
      const chip = page.locator('.feed-view[aria-current="page"]');
      await chip.waitFor();
      assert.deepEqual(await chip.allTextContents(), [say("feed.viewNewest")]);
      await page.locator(older).click();
      await eventually("a second page", async () => (await cardIds(me)).length === 40);
      assert.ok(falling(await cardIds(me)), "from the newest to the oldest across both pages");
      await page.locator(".feed-view", { hasText: say("feed.viewActive") }).click();
      await page.locator('.feed-view[aria-current="page"]', { hasText: say("feed.viewActive") }).waitFor();
      assert.equal(await chip.count(), 1);
      await me.expectClean("newest and active");

      for (const wrong of ["sort=old", "unanswered=yes", "board=nowhere", "before=soon", "mine=1&sort=new", "board=suggestions&sort=new"]) {
        await asks(me, "GET", `/api/posts?${wrong}`, {}, 400);
      }
    } finally {
      await changeRows(["DELETE FROM posts WHERE id IN (SELECT value FROM json_each(?))", JSON.stringify(put)]);
    }
  });
});

test("ideas go by likes and say their place; a board with few posts brings ideas what to write", async () => {
  const { person: me, id: mine } = await newMember("dreamer");
  const { person: other, id: theirs } = await newMember("fan");
  await other.close();
  const put = [];
  await me.run("deep-read-ideas", async () => {
    const page = me.page;
    try {
      const ideas = await putPosts(["loved", "liked", "plain", "disliked"].map((body) => ({ by: mine, body: `${unique("idea")} ${body}`, age: OLD, board: "suggestions" })));
      put.push(...ideas, ...await putPosts(Array.from({ length: 5 }, () => ({ by: mine, body: unique("help"), age: OLD, board: "help" }))));
      const [loved, liked, , disliked] = ideas;
      const react = (id, user, value) => ["INSERT INTO reactions (post_id, user_id, value, created_at) VALUES (?, ?, ?, ?)", id, user, value, now()];
      await changeRows(react(loved, mine, "like"), react(loved, theirs, "like"), react(liked, theirs, "like"), react(disliked, theirs, "dislike"));
      const order = async (before) => {
        const { posts, nextBefore } = await asks(me, "GET", `/api/posts?board=suggestions${before ? `&before=${before}` : ""}`);
        const seen = idsOf(posts);
        return nextBefore ? [...seen, ...await order(nextBefore)] : seen;
      };
      assert.deepEqual((await order(null)).filter((id) => ideas.includes(id)), ideas, "by likes minus dislikes, not by age");
      await me.goto("/suggestions");
      await page.locator(".suggestion-rank").first().waitFor();
      const ranks = await page.locator(".post-list > article").evaluateAll((cards) => cards.map((card) => [Number(card.dataset.postId), card.querySelector(".suggestion-rank").textContent]));
      assert.deepEqual(ranks.map(([, rank]) => rank), ranks.map((_, index) => `#${index + 1}`));
      const place = (id) => ranks.findIndex(([shown]) => shown === id);
      assert.ok(place(loved) >= 0 && place(loved) < place(liked), "the most liked is further up");

      // Four posts on a board: here's what you could write. Five: no need.
      let length = 4;
      const help = await asks(me, "GET", "/api/posts?board=help");
      assert.ok(help.posts.length >= 5, "help has five posts");
      await page.route(/\/api\/posts\?board=help/, (route) => route.fulfill({ json: { posts: help.posts.slice(0, length), nextBefore: null } }));
      const openHelp = async () => {
        await me.goto("/");
        await page.locator('.feed-tab[href="/c/help"]').click();
        await eventually("the help board is open", async () => new URL(page.url()).pathname === "/c/help" && await page.locator(".post-list > article").count() === length);
      };
      await openHelp();
      await page.locator(".quiet-board-ideas-title", { hasText: say("quietBoard.title") }).waitFor();
      assert.equal(await page.locator(".quiet-board-ideas li").count(), 2);
      length = 5;
      await openHelp();
      assert.equal(await page.locator(".quiet-board-ideas").count(), 0, "five are enough");
      await me.expectClean("the ideas");
    } finally {
      await changeRows(["DELETE FROM posts WHERE id IN (SELECT value FROM json_each(?))", JSON.stringify(put)]);
    }
  });
});

visiting("a visitor has no posts of their own", async (visitor) => {
  await visitor.goto("/mine");
  await visitor.page.locator('#main-content a[href^="/signin"]').waitFor();
  assert.equal(await visitor.page.locator("article.post-card").count(), 0);
  const { error } = await asks(visitor, "GET", "/api/posts?mine=1", {}, 401);
  assert.equal(error, "sign in to see your posts.");
  await visitor.expectClean("a visitor's own posts");
});
